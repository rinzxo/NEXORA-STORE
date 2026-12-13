import assert from "node:assert/strict";
import { parseProofOcrText } from "../services/ocr-service";

type Fixture = {
  name: string;
  text: string;
  hints: {
    expectedAmount: number;
    expectedMerchantName: string;
    expectedMerchantCity?: string;
    expectedMerchantPan?: string;
  };
  expected: {
    amount: number;
    merchantName?: string;
    merchantPan?: string;
    reference?: string;
  };
};

const fixtures: Fixture[] = [
  {
    name: "GoPay small amount with many QRIS numbers",
    hints: {
      expectedAmount: 95,
      expectedMerchantName: "RinzStore",
      expectedMerchantCity: "Kota Bekasi",
      expectedMerchantPan: "9360091539148325",
    },
    expected: {
      amount: 95,
      merchantName: "RinzStore",
      merchantPan: "9360091539148325",
      reference: "001087157015",
    },
    text: `
gopay
Rp95
RinzStore

Rincian transaksi
Status Selesai
Metode pembayaran GoPay Saldo
Waktu 23:07
Tanggal 28 Mar 2026
ID transaksi 0520260328160710

Acquirer Name DANA
Merchant Name RinzStore
Merchant Location Kota Bekasi
Merchant PAN 9360091539148325
Terminal ID 914832549
QRIS RRN 001087157015
Customer PAN 9360091430355710

Jumlah Rp95
Total Rp95
`,
  },
  {
    name: "DANA Indonesian labels with thousands amount",
    hints: {
      expectedAmount: 12500,
      expectedMerchantName: "NEXORA STORE",
      expectedMerchantCity: "JAKARTA",
      expectedMerchantPan: "9360099123456789",
    },
    expected: {
      amount: 12500,
      merchantPan: "9360099123456789",
      reference: "240506123456",
    },
    text: `
DANA
Pembayaran Berhasil
Nama Merchant: NEXORA STORE
Lokasi Merchant: JAKARTA
Merchant PAN: 9360099123456789
Customer PAN: 9360091000000000
Terminal ID: A01
Tanggal dan Waktu Transaksi: 06 Mei 2026 14:32 WIB
Nomor Referensi: 240506123456
Jumlah Pembayaran: Rp12.500
`,
  },
  {
    name: "OCR confusion still finds expected amount",
    hints: {
      expectedAmount: 9900,
      expectedMerchantName: "Nexora Store",
      expectedMerchantPan: "9360012345678901",
    },
    expected: {
      amount: 9900,
      merchantPan: "9360012345678901",
    },
    text: `
T0TAL BAYAR RP 9.900
PENERlMA Nexora Store
MERCH4NT PAN 9360012345678901
W1B 12:10
RRN 888777666555
`,
  },
];

for (const fixture of fixtures) {
  const parsed = parseProofOcrText(fixture.text, fixture.hints);
  assert.equal(parsed.detectedAmount, fixture.expected.amount, `${fixture.name}: amount`);

  if (fixture.expected.merchantName) {
    assert.equal(parsed.detectedMerchantName, fixture.expected.merchantName, `${fixture.name}: merchant name`);
  }

  if (fixture.expected.merchantPan) {
    assert.equal(parsed.extractedMerchantPan, fixture.expected.merchantPan, `${fixture.name}: merchant PAN`);
  }

  if (fixture.expected.reference) {
    assert.equal(parsed.detectedReference, fixture.expected.reference, `${fixture.name}: reference`);
  }
}

console.log(`OCR parser fixtures passed: ${fixtures.length}`);
