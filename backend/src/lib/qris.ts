import { normalizeMerchantPan, normalizePan } from "./utils";

type TlvEntry = {
  tag: string;
  value: string;
};

const MERCHANT_ACCOUNT_TAGS = new Set(
  Array.from({ length: 26 }, (_, index) => String(index + 26).padStart(2, "0")),
);

export function parseTlv(payload: string) {
  const entries: TlvEntry[] = [];
  let cursor = 0;

  while (cursor + 4 <= payload.length) {
    const tag = payload.slice(cursor, cursor + 2);
    const length = Number(payload.slice(cursor + 2, cursor + 4));
    const valueStart = cursor + 4;
    const valueEnd = valueStart + length;

    if (!Number.isFinite(length) || valueEnd > payload.length) {
      throw new Error("Invalid TLV payload");
    }

    entries.push({
      tag,
      value: payload.slice(valueStart, valueEnd),
    });

    cursor = valueEnd;
  }

  if (cursor !== payload.length) {
    throw new Error("Trailing TLV payload detected");
  }

  return entries;
}

export function buildTlv(entries: TlvEntry[]) {
  return entries
    .map(({ tag, value }) => `${tag}${String(value.length).padStart(2, "0")}${value}`)
    .join("");
}

function crc16Ccitt(payload: string) {
  let crc = 0xffff;

  for (let index = 0; index < payload.length; index += 1) {
    crc ^= payload.charCodeAt(index) << 8;

    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = (crc << 1) ^ 0x1021;
      } else {
        crc <<= 1;
      }
      crc &= 0xffff;
    }
  }

  return crc.toString(16).toUpperCase().padStart(4, "0");
}

function upsertRootTag(entries: TlvEntry[], tag: string, value: string) {
  const nextEntries = entries.filter((entry) => entry.tag !== tag);
  nextEntries.push({ tag, value });
  nextEntries.sort((left, right) => left.tag.localeCompare(right.tag));
  return nextEntries;
}

export function extractMerchantPanFromQrisPayload(payload: string) {
  const candidates = extractMerchantPanCandidatesFromQrisPayload(payload);

  if (candidates.length > 0) {
    return candidates[0];
  }

  const rootEntries = parseTlv(payload);
  for (const entry of rootEntries) {
    if (!MERCHANT_ACCOUNT_TAGS.has(entry.tag)) {
      continue;
    }

    const subEntries = parseTlv(entry.value);
    const panCandidate =
      subEntries.find((subEntry) => subEntry.tag === "01")?.value ??
      subEntries.find((subEntry) => subEntry.tag === "02")?.value ??
      null;

    const normalized = normalizePan(panCandidate);
    if (normalized) {
      return normalized;
    }
  }

  return null;
}

export function extractMerchantPanCandidatesFromQrisPayload(payload: string) {
  const rootEntries = parseTlv(payload);
  const taggedCandidates: Array<{ tag: string; value: string }> = [];

  for (const entry of rootEntries) {
    if (!MERCHANT_ACCOUNT_TAGS.has(entry.tag)) {
      continue;
    }

    const subEntries = parseTlv(entry.value);
    for (const subEntry of subEntries) {
      if (subEntry.tag === "00") {
        continue;
      }

      const directCandidate = normalizeMerchantPan(subEntry.value);
      if (directCandidate) {
        taggedCandidates.push({ tag: subEntry.tag, value: directCandidate });
      }

      const embeddedCandidates =
        subEntry.value
          .match(/\d{8,19}/g)
          ?.map((value) => normalizeMerchantPan(value))
          .filter((value): value is string => Boolean(value)) ?? [];

      taggedCandidates.push(
        ...embeddedCandidates.map((value) => ({
          tag: subEntry.tag,
          value,
        })),
      );
    }
  }

  if (taggedCandidates.length > 0) {
    const uniqueCandidates = taggedCandidates.filter(
      (candidate, index, allCandidates) =>
        allCandidates.findIndex(
          (item) => item.tag === candidate.tag && item.value === candidate.value,
        ) === index,
    );

    uniqueCandidates.sort((left, right) => {
      const tagPriority = (tag: string) => (tag === "01" ? 0 : tag === "02" ? 1 : 2);
      const byLength = right.value.length - left.value.length;
      if (byLength !== 0) {
        return byLength;
      }

      return tagPriority(left.tag) - tagPriority(right.tag);
    });

    return uniqueCandidates.map((candidate) => candidate.value);
  }

  return [];
}

export function extractRootTagValue(payload: string, tag: string) {
  return parseTlv(payload).find((entry) => entry.tag === tag)?.value ?? null;
}

export function generateDynamicQrisPayload(sourcePayload: string, amount: number) {
  const rootEntries = parseTlv(sourcePayload).filter((entry) => entry.tag !== "63");
  const dynamicAmount =
    Number.isInteger(amount) || Number(amount.toFixed(2)).toString().endsWith(".00")
      ? Math.round(amount).toString()
      : amount.toFixed(2);

  let nextEntries = upsertRootTag(rootEntries, "01", "12");
  nextEntries = upsertRootTag(nextEntries, "54", dynamicAmount);

  const payloadWithoutCrc = `${buildTlv(nextEntries)}6304`;
  const checksum = crc16Ccitt(payloadWithoutCrc);

  return `${payloadWithoutCrc}${checksum}`;
}
