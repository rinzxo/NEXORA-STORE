import path from "node:path";
import Jimp from "jimp";
import jsQR from "jsqr";
import { createWorker, PSM } from "tesseract.js";
import { extractMerchantPanFromQrisPayload } from "../lib/qris";
import {
  normalizeComparableText,
  normalizeMerchantPan,
  normalizePan,
} from "../lib/utils";
import type {
  OcrDiagnostics,
  OcrExtractionHints,
  OcrFieldSource,
  OcrResult,
  OcrService,
} from "./store";

const OCR_LANGUAGES = "eng+ind";
const OCR_LANG_PATH = path.resolve(__dirname, "..", "..");
const MIN_OCR_SHORT_EDGE_PX = 1100;
const TARGET_LONG_EDGE_PX = 2800;
const MAX_OCR_WIDTH_PX = 3200;
const MAX_OCR_HEIGHT_PX = 5200;

type OcrConfidence = OcrFieldSource["confidence"];

type ParsedField<T extends string | number> = {
  value: T;
  source: string;
  confidence: OcrConfidence;
};

type ParsedOcrCandidate = OcrResult & {
  score: number;
  confidence: number;
  variant: string;
  psm: string;
  fieldSources: OcrDiagnostics["fieldSources"];
};

type ProofOcrBuffer = {
  name: string;
  buffer: Buffer;
};

const PASS_MODES = [
  { label: "auto", psm: PSM.AUTO },
  { label: "sparse", psm: PSM.SPARSE_TEXT },
] as const;

function dataUrlToBuffer(dataUrl: string) {
  const [, base64 = ""] = dataUrl.split(",");
  return Buffer.from(base64, "base64");
}

function resizeToFit(source: Jimp, maxWidth: number, maxHeight: number) {
  const { width, height } = source.bitmap;
  const fitScale = Math.min(maxWidth / Math.max(width, 1), maxHeight / Math.max(height, 1), 1);
  if (fitScale >= 1) {
    return source.clone();
  }

  return source.clone().resize(Math.round(width * fitScale), Math.round(height * fitScale), Jimp.RESIZE_BICUBIC);
}

function scaleImageForOcr(source: Jimp, targetLongEdge = TARGET_LONG_EDGE_PX) {
  const { width, height } = source.bitmap;
  const longEdge = Math.max(width, height);
  const shortEdge = Math.min(width, height);
  const desiredScale = Math.max(
    1,
    targetLongEdge / Math.max(longEdge, 1),
    MIN_OCR_SHORT_EDGE_PX / Math.max(shortEdge, 1),
  );
  const scaled = source.clone().resize(
    Math.round(width * desiredScale),
    Math.round(height * desiredScale),
    Jimp.RESIZE_BICUBIC,
  );

  return resizeToFit(scaled, MAX_OCR_WIDTH_PX, MAX_OCR_HEIGHT_PX);
}

function sharpenForOcr(source: Jimp) {
  return source.clone().convolute([
    [0, -1, 0],
    [-1, 5, -1],
    [0, -1, 0],
  ]);
}

async function buildProofOcrBuffers(imageDataUrl: string): Promise<ProofOcrBuffer[]> {
  const image = await Jimp.read(dataUrlToBuffer(imageDataUrl));
  const ocrBase = scaleImageForOcr(image);
  const variants = [
    { name: "base-2800", image: ocrBase.clone() },
    { name: "base-3600", image: scaleImageForOcr(image, 3600) },
    { name: "sharp-contrast", image: sharpenForOcr(ocrBase).greyscale().contrast(0.35) },
    { name: "gray-normalized", image: sharpenForOcr(ocrBase).greyscale().contrast(0.6).normalize() },
    { name: "high-contrast", image: sharpenForOcr(ocrBase).greyscale().contrast(0.85).normalize() },
    { name: "posterized", image: sharpenForOcr(ocrBase).greyscale().contrast(0.75).posterize(3) },
    { name: "bright-low-dpi", image: sharpenForOcr(ocrBase).greyscale().normalize().brightness(0.08).contrast(0.7) },
    { name: "threshold", image: sharpenForOcr(ocrBase).greyscale().normalize().threshold({ max: 170 }) },
    { name: "inverted", image: sharpenForOcr(ocrBase).greyscale().contrast(0.9).invert() },
  ];

  return Promise.all(
    variants.map(async (variant) => ({
      name: variant.name,
      buffer: await variant.image.getBufferAsync(Jimp.MIME_PNG),
    })),
  );
}

function tryDecodeQr(image: Jimp) {
  const qr = jsQR(new Uint8ClampedArray(image.bitmap.data), image.bitmap.width, image.bitmap.height, {
    inversionAttempts: "attemptBoth",
  });

  return qr?.data ?? null;
}

async function decodeQrPayload(imageDataUrl: string) {
  const image = await Jimp.read(dataUrlToBuffer(imageDataUrl));
  const attempts = [
    () => image.clone(),
    () => image.clone().greyscale().contrast(0.4),
    () => image.clone().greyscale().contrast(0.8),
    () => image.clone().greyscale().contrast(0.8).invert(),
    () => image.clone().scale(2),
    () => image.clone().greyscale().contrast(0.8).scale(2),
  ];

  for (const buildAttempt of attempts) {
    const decoded = tryDecodeQr(buildAttempt());
    if (decoded) {
      return decoded;
    }
  }

  return null;
}

function toNormalizedLines(text: string) {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function normalizeOcrText(text: string) {
  return text
    .replace(/[|]/g, "I")
    .replace(/[•·]/g, ".")
    .replace(/[“”]/g, "\"")
    .replace(/[‘’]/g, "'")
    .replace(/(?:\bR[Pp]\b|\bR0\b|\bRO\b|\bR\s*[Pp]\b)/g, "RP")
    .replace(/\bIDR\s*[:;.]?\s*/gi, "IDR ")
    .replace(/\bN0MINAL\b|\bNOMlNAL\b/gi, "NOMINAL")
    .replace(/\bTOTAI\b|\bT0TAL\b/gi, "TOTAL")
    .replace(/\bJUMIAH\b/gi, "JUMLAH")
    .replace(/\bBAVAR\b/gi, "BAYAR")
    .replace(/\bMERCH4NT\b/gi, "MERCHANT")
    .replace(/\bPENERlMA\b/gi, "PENERIMA")
    .replace(/\bW1B\b|\bWlB\b/gi, "WIB");
}

function normalizeNumericOcrToken(value: string) {
  return value
    .toUpperCase()
    .replace(/[OQ]/g, "0")
    .replace(/[IL|]/g, "1")
    .replace(/S/g, "5")
    .replace(/B/g, "8");
}

function cleanExtractedValue(value: string) {
  return value
    .replace(/^[\s:;|.\-]+/, "")
    .replace(/[\s:;|.\-]+$/, "")
    .trim();
}

function getLineValue(line: string, labelPattern: RegExp) {
  const match = line.match(labelPattern);
  if (!match?.[1]) {
    return null;
  }

  const value = cleanExtractedValue(match[1]);
  return value.length > 0 ? value : null;
}

function findLabeledValue(lines: string[], labelPatterns: RegExp[]) {
  for (const pattern of labelPatterns) {
    for (const line of lines) {
      const value = getLineValue(line, pattern);
      if (value) {
        return value;
      }
    }
  }

  return null;
}

function extractNumericToken(value: string, minDigits = 6, maxDigits = 32) {
  const matches = normalizeNumericOcrToken(value).match(new RegExp(`\\d{${minDigits},${maxDigits}}`, "g")) ?? [];
  return matches.sort((left, right) => right.length - left.length)[0] ?? null;
}

function normalizeDateText(value: string) {
  const monthMap: Array<[RegExp, string]> = [
    [/\bJANUARI\b|\bJAN\b/gi, "JAN"],
    [/\bFEBRUARI\b|\bFEB\b/gi, "FEB"],
    [/\bMARET\b|\bMAR\b/gi, "MAR"],
    [/\bAPRIL\b|\bAPR\b/gi, "APR"],
    [/\bMEI\b|\bMAY\b/gi, "MAY"],
    [/\bJUNI\b|\bJUN\b/gi, "JUN"],
    [/\bJULI\b|\bJUL\b/gi, "JUL"],
    [/\bAGUSTUS\b|\bAGS\b|\bAGUST\b|\bAUG\b/gi, "AUG"],
    [/\bSEPTEMBER\b|\bSEPT\b|\bSEP\b/gi, "SEP"],
    [/\bOKTOBER\b|\bOKT\b|\bOCT\b/gi, "OCT"],
    [/\bNOVEMBER\b|\bNOV\b/gi, "NOV"],
    [/\bDESEMBER\b|\bDES\b|\bDEC\b/gi, "DEC"],
  ];

  let normalized = value
    .toUpperCase()
    .replace(/,/g, " ")
    .replace(/\bWIB\b|\bWITA\b|\bWIT\b|\bUTC\+?\d*\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  for (const [pattern, replacement] of monthMap) {
    normalized = normalized.replace(pattern, replacement);
  }

  return normalized;
}

function extractIndonesianTimezoneOffsetMinutes(value: string) {
  const upper = value.toUpperCase();
  if (/\bWIT\b/.test(upper)) return 9 * 60;
  if (/\bWITA\b/.test(upper)) return 8 * 60;
  if (/\bWIB\b/.test(upper)) return 7 * 60;
  return null;
}

function parseMonthToken(token: string) {
  const normalized = token.toUpperCase();
  const monthIndexByToken: Record<string, number> = {
    JAN: 0,
    FEB: 1,
    MAR: 2,
    APR: 3,
    MAY: 4,
    JUN: 5,
    JUL: 6,
    AUG: 7,
    SEP: 8,
    SEPT: 8,
    OCT: 9,
    NOV: 10,
    DEC: 11,
  };

  if (normalized in monthIndexByToken) {
    return monthIndexByToken[normalized];
  }

  const numericMonth = Number(normalized);
  return Number.isFinite(numericMonth) && numericMonth >= 1 && numericMonth <= 12 ? numericMonth - 1 : null;
}

function parseClockParts(value: string) {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]M)?$/i);
  if (!match) {
    return null;
  }

  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3] ?? "0");
  const meridiem = (match[4] ?? "").toUpperCase();

  if (meridiem === "PM" && hours < 12) hours += 12;
  if (meridiem === "AM" && hours === 12) hours = 0;

  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes) ||
    !Number.isFinite(seconds) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59 ||
    seconds < 0 ||
    seconds > 59
  ) {
    return null;
  }

  return { hours, minutes, seconds };
}

function buildIsoFromLocalParts(
  year: number,
  monthIndex: number,
  day: number,
  timeValue: string,
  timezoneOffsetMinutes: number | null,
) {
  const clock = parseClockParts(timeValue);
  if (!clock) {
    return null;
  }

  if (timezoneOffsetMinutes != null) {
    const utcMillis = Date.UTC(year, monthIndex, day, clock.hours, clock.minutes, clock.seconds) -
      timezoneOffsetMinutes * 60_000;
    return new Date(utcMillis).toISOString();
  }

  const localDate = new Date(year, monthIndex, day, clock.hours, clock.minutes, clock.seconds);
  return Number.isNaN(localDate.getTime()) ? null : localDate.toISOString();
}

function parseTimestampCandidate(value: string) {
  const timezoneOffsetMinutes = extractIndonesianTimezoneOffsetMinutes(value);
  const normalized = normalizeDateText(value);
  const direct = new Date(normalized);
  if (!Number.isNaN(direct.getTime()) && timezoneOffsetMinutes == null) {
    return direct.toISOString();
  }

  const dmyWithTime = normalized.match(
    /\b(\d{1,2})[\/\- ](\d{1,2}|[A-Z]{3})[\/\- ](\d{4})(?:[ T](\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?))?\b/,
  );
  if (dmyWithTime) {
    const [, day, month, year, time = "00:00"] = dmyWithTime;
    const monthIndex = parseMonthToken(month);
    if (monthIndex != null) {
      return buildIsoFromLocalParts(Number(year), monthIndex, Number(day), time, timezoneOffsetMinutes);
    }
  }

  return !Number.isNaN(direct.getTime()) ? direct.toISOString() : null;
}

function toFieldSource<T extends string | number>(field: ParsedField<T> | null): OcrFieldSource | undefined {
  if (!field) {
    return undefined;
  }

  return {
    value: field.value,
    source: field.source,
    confidence: field.confidence,
  };
}

function parseAmountNumbers(value: string) {
  const normalized = normalizeNumericOcrToken(value);
  const amountLike = [
    ...(normalized.match(/(?:RP|IDR)\s*-?\s*\d[\d.,]*(?:,\d{2})?/gi) ?? []),
    ...(normalized.match(/-?\s*\d[\d.,]*(?:,\d{2})?\s*(?:RP|IDR)\b/gi) ?? []),
  ];
  return amountLike
    .map((item) => {
      let clean = item.toUpperCase().replace(/(?:RP|IDR)/g, "").replace(/^[\s+-]+/, "").trim();
      if (/,(\d{2})$/.test(clean)) {
        clean = clean.slice(0, -3);
      }
      const digitsOnly = clean.replace(/\D/g, "");
      return digitsOnly.length > 0 ? Number(digitsOnly) : null;
    })
    .filter((entry): entry is number => entry != null && Number.isFinite(entry) && entry >= 1);
}

function parseBareAmountNumbers(value: string) {
  const normalized = normalizeNumericOcrToken(value);
  return (normalized.match(/\d[\d.,]*/g) ?? [])
    .map((item) => {
      let clean = item;
      if (/,(\d{2})$/.test(clean)) {
        clean = clean.slice(0, -3);
      }
      const digitsOnly = clean.replace(/\D/g, "");
      return digitsOnly.length > 0 ? Number(digitsOnly) : null;
    })
    .filter((entry): entry is number => entry != null && Number.isFinite(entry) && entry >= 1);
}

function isNonAmountLine(line: string) {
  return /\b(?:RRN|PAN|MPAN|CPAN|CUSTOMER\s+PAN|MERCHANT\s+PAN|TERMINAL|ID\s+TRANSAKSI|TRANSACTION\s+ID|REFERENSI|REFERENCE|TANGGAL|WAKTU|JAM|TIME|DATE|ACQUIRER|TRACE|STAN)\b/i.test(line);
}

function parseDetectedAmount(text: string, hints?: OcrExtractionHints): ParsedField<number> | null {
  const lines = toNormalizedLines(normalizeOcrText(text));
  const expectedAmount = Number(hints?.expectedAmount ?? NaN);
  const amountLabelPattern =
    /\b(?:TOTAL|TOTAL\s+BAYAR|JUMLAH|NOMINAL|TAGIHAN|TOTAL\s+TRANSAKSI|PAYMENT\s+AMOUNT|JUMLAH\s+PEMBAYARAN|TOTAL\s+BELANJA|TOTAL\s+TRANSFER|TOTAL\s+DIBAYAR|JUMLAH\s+TRANSFER|DIBAYAR)\b/i;
  const candidates: Array<ParsedField<number> & { score: number }> = [];

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    if (!amountLabelPattern.test(line) || isNonAmountLine(line)) {
      continue;
    }

    const labeledValue = line.match(amountLabelPattern)?.input ?? line;
    const currencyAmounts = parseAmountNumbers(line);
    const bareAmounts =
      currencyAmounts.length === 0 && /^(?:TOTAL|JUMLAH|NOMINAL|TAGIHAN|DIBAYAR)\b/i.test(line)
        ? parseBareAmountNumbers(labeledValue)
        : [];
    for (const amount of [...currencyAmounts, ...bareAmounts]) {
      const exactExpected = Number.isFinite(expectedAmount) && amount === expectedAmount;
      candidates.push({
        value: amount,
        source: `amount label line ${index + 1}`,
        confidence: exactExpected ? "high" : "medium",
        score: (exactExpected ? 100 : 55) + (/\b(?:TOTAL|JUMLAH|NOMINAL)\b/i.test(line) ? 15 : 0),
      });
    }
  }

  for (let index = 0; index < Math.min(lines.length, 10); index += 1) {
    const line = lines[index] ?? "";
    if (isNonAmountLine(line) || !/(?:RP|IDR)/i.test(line)) {
      continue;
    }
    for (const amount of parseAmountNumbers(line)) {
      const exactExpected = Number.isFinite(expectedAmount) && amount === expectedAmount;
      candidates.push({
        value: amount,
        source: `currency header line ${index + 1}`,
        confidence: exactExpected ? "high" : "medium",
        score: exactExpected ? 90 : 45,
      });
    }
  }

  if (Number.isFinite(expectedAmount)) {
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index] ?? "";
      if (!isNonAmountLine(line) && parseAmountNumbers(line).includes(expectedAmount)) {
        candidates.push({
          value: expectedAmount,
          source: `expected amount found line ${index + 1}`,
          confidence: "medium",
          score: 80,
        });
      }
    }
  }

  return candidates.sort((left, right) => right.score - left.score)[0] ?? null;
}

function parseDetectedMerchantName(text: string, hints?: OcrExtractionHints): ParsedField<string> | null {
  const lines = toNormalizedLines(normalizeOcrText(text));
  const labeledValue = findLabeledValue(lines, [
    /^(?:NAMA\s+MERCHANT|MERCHANT\s+NAME|NAMA\s+TOKO|TOKO|MERCHANT)\s*[:\-]?\s*(.+)$/i,
    /^(?:PEMBAYARAN\s+KE)\s*[:\-]?\s*(.+)$/i,
    /^(?:PENERIMA|DIBAYARKAN\s+KE|PAY\s+TO)\s*[:\-]?\s*(.+)$/i,
    /^(?:NAMA\s+USAHA|MERCHANT\s+QRIS|TUJUAN\s+TRANSAKSI|KEPADA|DITERIMA\s+OLEH)\s*[:\-]?\s*(.+)$/i,
  ]);
  if (labeledValue) {
    return { value: labeledValue, source: "merchant label", confidence: "high" };
  }

  const expectedMerchantName = normalizeComparableText(hints?.expectedMerchantName);
  if (expectedMerchantName && normalizeComparableText(text).includes(expectedMerchantName)) {
    return {
      value: String(hints?.expectedMerchantName ?? "").trim(),
      source: "expected merchant found in OCR text",
      confidence: "medium",
    };
  }

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    if (!/^(?:NAMA\s+MERCHANT|MERCHANT\s+NAME|NAMA\s+TOKO|TOKO|MERCHANT|PENERIMA|PEMBAYARAN\s+KE|PAY\s+TO|NAMA\s+USAHA|MERCHANT\s+QRIS|TUJUAN\s+TRANSAKSI|KEPADA|DITERIMA\s+OLEH)\b/i.test(line)) {
      continue;
    }

    const nextLine = lines[index + 1] ?? "";
    if (nextLine && !/^(?:LOKASI|LOCATION|NAMA|STATUS|METODE|WAKTU|TANGGAL|ID|JUMLAH|TOTAL|PAN|RRN|REF)\b/i.test(nextLine)) {
      return { value: cleanExtractedValue(nextLine), source: `merchant next line ${index + 2}`, confidence: "medium" };
    }
  }

  const headerCandidate = lines.find((line) => {
    if (line.length < 4) return false;
    if (/^(?:RINCIAN\s+TRANSAKSI|DETAIL\s+PEMBAYARAN|STATUS|SUKSES|GOPAY|JAGO|GRATIS|DARI|SUMBER|NAMA|PAN|ID|NOMOR|TANGGAL|WAKTU|METODE|BIAYA)\b/i.test(line)) {
      return false;
    }
    return /(?:STORE|TOKO|SHOP|PAY|QRIS)/i.test(line) || /^[A-Z0-9 .,'&-]{8,}$/.test(line);
  });

  return headerCandidate
    ? { value: cleanExtractedValue(headerCandidate), source: "merchant header candidate", confidence: "low" }
    : null;
}

function parseDetectedMerchantCity(text: string, hints?: OcrExtractionHints): ParsedField<string> | null {
  const lines = toNormalizedLines(normalizeOcrText(text));
  const labeledValue = findLabeledValue(lines, [
    /^(?:MERCHANT\s+LOCATION|LOKASI\s+MERCHANT|LOCATION|LOKASI|KOTA|KABUPATEN|KOTA\/KAB)\s*[:\-]?\s*(.+)$/i,
    /^(?:ALAMAT|TEMPAT)\s*[:\-]?\s*(.+)$/i,
  ]);
  if (labeledValue) {
    return { value: labeledValue, source: "merchant city label", confidence: "high" };
  }

  const expectedMerchantCity = normalizeComparableText(hints?.expectedMerchantCity);
  if (expectedMerchantCity && normalizeComparableText(text).includes(expectedMerchantCity)) {
    return {
      value: String(hints?.expectedMerchantCity ?? "").trim(),
      source: "expected merchant city found in OCR text",
      confidence: "medium",
    };
  }

  return null;
}

function parseDetectedTimestamp(text: string): ParsedField<string> | null {
  const normalizedText = normalizeOcrText(text);
  const lines = toNormalizedLines(normalizedText);
  const dateValue = findLabeledValue(lines, [
    /^(?:TANGGAL|DATE)\s*[:\-]?\s*(.+)$/i,
    /^(?:TANGGAL\s+DAN\s+WAKTU\s+TRANSAKSI)\s*[:\-]?\s*(.+)$/i,
  ]);
  const timeValue = findLabeledValue(lines, [/^(?:WAKTU|JAM|TIME)\s*[:\-]?\s*(.+)$/i]);

  if (dateValue) {
    const parsed = parseTimestampCandidate(timeValue ? `${dateValue} ${timeValue}` : dateValue);
    if (parsed) {
      return { value: parsed, source: "date/time labels", confidence: "high" };
    }
  }

  const compact = normalizedText.replace(/\s+/g, " ");
  const dmyLike = compact.match(/\b(\d{2})[\/\-](\d{2})[\/\-](\d{4})[ T](\d{2}:\d{2}(?::\d{2})?)\b/);
  if (dmyLike) {
    const iso = buildIsoFromLocalParts(
      Number(dmyLike[3]),
      Number(dmyLike[2]) - 1,
      Number(dmyLike[1]),
      dmyLike[4],
      extractIndonesianTimezoneOffsetMinutes(compact),
    );
    if (iso) {
      return { value: iso, source: "numeric date/time", confidence: "medium" };
    }
  }

  const dateMatch = compact.match(/TANGGAL\s*(\d{1,2}\s+[A-Z]{3,}\s+\d{4})/i);
  const timeMatch = compact.match(/WAKTU\s*(\d{1,2}:\d{2}(?::\d{2})?(\s*[AP]M)?)/i);
  if (dateMatch?.[1]) {
    const parsed = parseTimestampCandidate(`${dateMatch[1]} ${timeMatch?.[1] ?? "00:00"} ${compact}`);
    if (parsed) {
      return { value: parsed, source: "tanggal/waktu compact", confidence: "medium" };
    }
  }

  const combinedTransactionDate = compact.match(
    /\b(\d{1,2}\s+(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|SEPT|OCT|NOV|DEC)[A-Z]*\s+\d{4}(?:,|\s)+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?(?:\s+WIB|\s+WITA|\s+WIT)?)\b/i,
  );
  if (combinedTransactionDate?.[1]) {
    const parsed = parseTimestampCandidate(combinedTransactionDate[1]);
    if (parsed) {
      return { value: parsed, source: "combined transaction date", confidence: "high" };
    }
  }

  const separatedDateTime = compact.match(
    /\b(\d{1,2}[\/\- ](?:\d{1,2}|[A-Z]{3,})[\/\- ]\d{4}).{0,20}?(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)(?:\s+(WIB|WITA|WIT))?\b/i,
  );
  if (separatedDateTime?.[1] && separatedDateTime?.[2]) {
    const parsed = parseTimestampCandidate(
      `${separatedDateTime[1]} ${separatedDateTime[2]} ${separatedDateTime[3] ?? ""}`.trim(),
    );
    if (parsed) {
      return { value: parsed, source: "separated date/time", confidence: "medium" };
    }
  }

  return null;
}

function parseDetectedReference(text: string): ParsedField<string> | null {
  const normalizedText = normalizeOcrText(text);
  const lines = toNormalizedLines(normalizedText);
  const labeledValue = findLabeledValue(lines, [
    /^(?:QRIS\s+RRN|RRN)\s*[:\-]?\s*(.+)$/i,
    /^(?:ID\s+TRANSAKSI|TRANSACTION\s+ID)\s*[:\-]?\s*(.+)$/i,
    /^(?:NOMOR\s+REFERENSI|NO\.?\s*REFERENSI|REFERENCE(?:\s+NUMBER)?|REF(?:ERENCE)?)\s*[:\-]?\s*(.+)$/i,
    /^(?:NOMOR\s+JURNAL|JOURNAL\s+NUMBER|TRACE(?:\s+NUMBER)?|STAN)\s*[:\-]?\s*(.+)$/i,
    /^(?:NO\.?\s*TRX|KODE\s+TRX|ID\s+PEMBAYARAN|PAYMENT\s+ID)\s*[:\-]?\s*(.+)$/i,
  ]);

  if (labeledValue) {
    const numericToken = extractNumericToken(labeledValue, 6, 40);
    if (numericToken) {
      return { value: numericToken, source: "reference label numeric", confidence: "high" };
    }
    const normalized = labeledValue.toUpperCase().replace(/[^A-Z0-9-]/g, "");
    if (normalized.length >= 6) {
      return { value: normalized, source: "reference label normalized", confidence: "high" };
    }
  }

  for (const line of lines) {
    if (
      !/(?:ID\s+TRANSAKSI|TRANSACTION\s+ID|NOMOR\s+REFERENSI|REFERENCE|REF|RRN)/i.test(line) ||
      /\b(?:CUSTOMER\s+PAN|MERCHANT\s+PAN|MPAN|CPAN|PAN)\b/i.test(line)
    ) {
      continue;
    }

    const token = line.match(/[A-Z0-9-]{6,}/gi)?.sort((left, right) => right.length - left.length)?.[0] ?? null;
    if (token) {
      return { value: token.toUpperCase(), source: "reference line token", confidence: "medium" };
    }
  }

  const genericReference = normalizedText.toUpperCase().match(/\b[A-Z0-9]{4,}(?:-[A-Z0-9]{2,})+\b/);
  return genericReference?.[0]
    ? { value: genericReference[0], source: "hyphenated reference token", confidence: "low" }
    : null;
}

function parseDetectedMerchantPan(text: string, hints?: OcrExtractionHints): ParsedField<string> | null {
  const lines = toNormalizedLines(normalizeOcrText(text));
  const labeledValue = findLabeledValue(lines, [
    /^(?:MERCHANT\s+PAN|MPAN)\s*[:\-]?\s*(.+)$/i,
  ]);

  if (labeledValue) {
    const merchantPan = normalizeMerchantPan(labeledValue);
    if (merchantPan) {
      return { value: merchantPan, source: "merchant PAN label", confidence: "high" };
    }
    const numericToken = extractNumericToken(labeledValue, 8, 19);
    if (numericToken) {
      return { value: numericToken, source: "merchant PAN label numeric", confidence: "medium" };
    }
  }

  const expectedMerchantPan = normalizeMerchantPan(hints?.expectedMerchantPan);
  if (expectedMerchantPan) {
    const numericText = normalizeNumericOcrToken(text).replace(/\D/g, "");
    if (numericText.includes(expectedMerchantPan)) {
      return { value: expectedMerchantPan, source: "expected merchant PAN found in OCR text", confidence: "medium" };
    }
  }

  return null;
}

function normalizeDetectedTextField(value: ParsedField<string> | null) {
  if (!value) {
    return null;
  }

  const normalized = normalizeComparableText(value.value);
  return normalized.length > 0 ? { ...value, value: value.value.trim() } : null;
}

function buildCandidateScore(candidate: Omit<ParsedOcrCandidate, "score">, hints?: OcrExtractionHints) {
  let score = candidate.confidence;
  score += normalizeComparableText(candidate.extractedText).length / 15;
  if (candidate.detectedAmount != null) {
    score += 60;
    if (candidate.detectedAmount === hints?.expectedAmount) {
      score += 90;
    } else if (hints?.expectedAmount != null && candidate.fieldSources.amount?.confidence === "high") {
      score -= 40;
    }
  }
  if (candidate.detectedMerchantName) {
    score += 40;
    const expectedMerchantName = normalizeComparableText(hints?.expectedMerchantName);
    if (expectedMerchantName && normalizeComparableText(candidate.detectedMerchantName).includes(expectedMerchantName)) {
      score += 35;
    }
  }
  if (candidate.extractedMerchantPan) {
    score += 35;
    if (normalizeMerchantPan(candidate.extractedMerchantPan) === normalizeMerchantPan(hints?.expectedMerchantPan)) {
      score += 70;
    }
  }
  if (candidate.detectedMerchantCity) score += 10;
  if (candidate.detectedTimestamp) score += 20;
  if (candidate.detectedReference) score += 15;
  return score;
}

function chooseMostCommonField<T extends string | number>(
  values: Array<{ field: ParsedField<T> | null; score: number }>,
) {
  const filtered = values.filter((entry): entry is { field: ParsedField<T>; score: number } => entry.field != null);
  if (filtered.length === 0) {
    return null;
  }

  const tally = new Map<string, { raw: ParsedField<T>; hits: number; score: number }>();
  for (const entry of filtered) {
    const key = String(entry.field.value);
    const current = tally.get(key) ?? { raw: entry.field, hits: 0, score: 0 };
    current.hits += 1;
    current.score += entry.score;
    tally.set(key, current);
  }

  return [...tally.values()].sort((left, right) => {
    if (right.hits !== left.hits) return right.hits - left.hits;
    return right.score - left.score;
  })[0]?.raw ?? null;
}

export function parseProofOcrText(text: string, hints?: OcrExtractionHints) {
  const amount = parseDetectedAmount(text, hints);
  const merchantName = normalizeDetectedTextField(parseDetectedMerchantName(text, hints));
  const merchantCity = normalizeDetectedTextField(parseDetectedMerchantCity(text, hints));
  const merchantPan = parseDetectedMerchantPan(text, hints);
  const timestamp = parseDetectedTimestamp(text);
  const reference = parseDetectedReference(text);

  return {
    extractedText: normalizeOcrText(text),
    extractedMerchantPan: merchantPan?.value ?? null,
    detectedAmount: amount?.value ?? null,
    detectedMerchantName: merchantName?.value ?? null,
    detectedMerchantCity: merchantCity?.value ?? null,
    detectedTimestamp: timestamp?.value ?? null,
    detectedReference: reference?.value ?? null,
    fieldSources: {
      amount: toFieldSource(amount),
      merchantName: toFieldSource(merchantName),
      merchantCity: toFieldSource(merchantCity),
      merchantPan: toFieldSource(merchantPan),
      timestamp: toFieldSource(timestamp),
      reference: toFieldSource(reference),
    },
  };
}

function fieldFromCandidate<T extends string | number>(
  value: T | null,
  source: OcrFieldSource | undefined,
  fallbackSource: string,
): ParsedField<T> | null {
  if (value == null) {
    return null;
  }

  return {
    value,
    source: source?.source ?? fallbackSource,
    confidence: source?.confidence ?? "low",
  };
}

export function createOcrService(): OcrService {
  return {
    async extractFromQrisImage(imageDataUrl: string): Promise<OcrResult> {
      const qrPayload = await decodeQrPayload(imageDataUrl);
      const extractedMerchantPan = qrPayload ? extractMerchantPanFromQrisPayload(qrPayload) : null;

      if (!qrPayload || !extractedMerchantPan) {
        throw new Error("Unable to decode Merchant PAN from QRIS source image");
      }

      return {
        extractedText: qrPayload,
        extractedMerchantPan,
        detectedAmount: null,
        detectedMerchantName: null,
        detectedMerchantCity: null,
        detectedTimestamp: null,
        detectedReference: null,
      };
    },
    async extractFromProof(imageDataUrl: string, fileName: string, hints?: OcrExtractionHints): Promise<OcrResult> {
      const worker = await createWorker(OCR_LANGUAGES, 1, {
        langPath: OCR_LANG_PATH,
        cachePath: OCR_LANG_PATH,
        gzip: false,
      });

      try {
        const buffers = await buildProofOcrBuffers(imageDataUrl);
        const parsedCandidates: ParsedOcrCandidate[] = [];

        await worker.setParameters({
          preserve_interword_spaces: "1",
          user_defined_dpi: "300",
        });

        for (const buffer of buffers) {
          for (const pass of PASS_MODES) {
            await worker.setParameters({
              tessedit_pageseg_mode: pass.psm,
            });
            const result = await worker.recognize(buffer.buffer);
            const candidateText = normalizeOcrText(`${fileName}\n${result.data.text}`.trim());
            const parsed = parseProofOcrText(candidateText, hints);
            const confidence = Number(result.data.confidence ?? 0);

            parsedCandidates.push({
              extractedText: candidateText,
              extractedMerchantPan: parsed.extractedMerchantPan,
              detectedAmount: parsed.detectedAmount,
              detectedMerchantName: parsed.detectedMerchantName,
              detectedMerchantCity: parsed.detectedMerchantCity,
              detectedTimestamp: parsed.detectedTimestamp,
              detectedReference: parsed.detectedReference,
              fieldSources: parsed.fieldSources,
              confidence,
              variant: buffer.name,
              psm: pass.label,
              score: 0,
            });
          }
        }

        const scoredCandidates = parsedCandidates.map((candidate) => ({
          ...candidate,
          score: buildCandidateScore(candidate, hints),
        }));
        const bestCandidate = [...scoredCandidates].sort((left, right) => right.score - left.score)[0];

        if (!bestCandidate) {
          throw new Error("OCR could not parse any candidate text.");
        }

        const extractedText = bestCandidate.extractedText;
        console.log(`OCR Extracted Text from ${fileName}:`, extractedText);

        const detectedAmount = chooseMostCommonField(scoredCandidates.map((candidate) => ({
          field: fieldFromCandidate(candidate.detectedAmount, candidate.fieldSources.amount, "candidate amount"),
          score: candidate.score,
        }))) ?? fieldFromCandidate(bestCandidate.detectedAmount, bestCandidate.fieldSources.amount, "best candidate amount");
        const detectedMerchantName = chooseMostCommonField(scoredCandidates.map((candidate) => ({
          field: fieldFromCandidate(candidate.detectedMerchantName, candidate.fieldSources.merchantName, "candidate merchant"),
          score: candidate.score,
        }))) ?? fieldFromCandidate(bestCandidate.detectedMerchantName, bestCandidate.fieldSources.merchantName, "best candidate merchant");
        const detectedMerchantCity = chooseMostCommonField(scoredCandidates.map((candidate) => ({
          field: fieldFromCandidate(candidate.detectedMerchantCity, candidate.fieldSources.merchantCity, "candidate city"),
          score: candidate.score,
        }))) ?? fieldFromCandidate(bestCandidate.detectedMerchantCity, bestCandidate.fieldSources.merchantCity, "best candidate city");
        const detectedTimestamp = chooseMostCommonField(scoredCandidates.map((candidate) => ({
          field: fieldFromCandidate(candidate.detectedTimestamp, candidate.fieldSources.timestamp, "candidate timestamp"),
          score: candidate.score,
        }))) ?? fieldFromCandidate(bestCandidate.detectedTimestamp, bestCandidate.fieldSources.timestamp, "best candidate timestamp");
        const detectedReference = chooseMostCommonField(scoredCandidates.map((candidate) => ({
          field: fieldFromCandidate(candidate.detectedReference, candidate.fieldSources.reference, "candidate reference"),
          score: candidate.score,
        }))) ?? fieldFromCandidate(bestCandidate.detectedReference, bestCandidate.fieldSources.reference, "best candidate reference");
        const extractedMerchantPan = chooseMostCommonField(scoredCandidates.map((candidate) => ({
          field: fieldFromCandidate(candidate.extractedMerchantPan, candidate.fieldSources.merchantPan, "candidate merchant PAN"),
          score: candidate.score,
        }))) ?? fieldFromCandidate(bestCandidate.extractedMerchantPan, bestCandidate.fieldSources.merchantPan, "best candidate merchant PAN");

        const diagnostics: OcrDiagnostics = {
          languages: OCR_LANGUAGES,
          variantCount: scoredCandidates.length,
          bestVariant: `${bestCandidate.variant}/${bestCandidate.psm}`,
          bestConfidence: bestCandidate.confidence,
          fieldSources: {
            amount: toFieldSource(detectedAmount),
            merchantName: toFieldSource(detectedMerchantName),
            merchantCity: toFieldSource(detectedMerchantCity),
            merchantPan: toFieldSource(extractedMerchantPan),
            timestamp: toFieldSource(detectedTimestamp),
            reference: toFieldSource(detectedReference),
          },
          candidateSummaries: scoredCandidates
            .sort((left, right) => right.score - left.score)
            .slice(0, 6)
            .map((candidate) => ({
              variant: candidate.variant,
              psm: candidate.psm,
              confidence: candidate.confidence,
              score: Number(candidate.score.toFixed(2)),
              detectedAmount: candidate.detectedAmount,
              detectedMerchantName: candidate.detectedMerchantName,
              extractedMerchantPan: candidate.extractedMerchantPan,
              detectedReference: candidate.detectedReference,
            })),
          notes: [
            hints?.expectedAmount != null ? `Expected amount hint: ${hints.expectedAmount}` : "No expected amount hint.",
            hints?.expectedMerchantPan ? "Expected merchant PAN hint provided." : "No merchant PAN hint.",
          ],
        };

        return {
          extractedText,
          extractedMerchantPan: extractedMerchantPan?.value ?? null,
          detectedAmount: detectedAmount?.value ?? null,
          detectedMerchantName: detectedMerchantName?.value ?? null,
          detectedMerchantCity: detectedMerchantCity?.value ?? null,
          detectedTimestamp: detectedTimestamp?.value ?? null,
          detectedReference: detectedReference?.value ?? null,
          diagnostics,
        };
      } finally {
        await worker.terminate();
      }
    },
  };
}
