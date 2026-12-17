import assert from "node:assert/strict";
import {
  maskSupplierApiKey,
  parsePreflixOrderData,
  parsePreflixProductList,
  parseRofersProductList,
} from "./services/external-supplier-service";

assert.equal(maskSupplierApiKey("rfr_live_1234567890abcd"), "rfr_••••abcd");
assert.equal(maskSupplierApiKey("short"), "••••••••");

const preflixParsed = parsePreflixOrderData(
  '{"id_stok":"45","id_produk":"101","serial_number":"user@mail.com:pass123","buyer":"Budi","harga":"35000"}',
);
assert.deepEqual(preflixParsed, {
  idStok: "45",
  serialNumber: "user@mail.com:pass123",
});

const preflixCatalog = parsePreflixProductList({
  status: "success",
  total_kategori: 1,
  data: [
    {
      id_kategori: "1",
      nama_kategori: "Aplikasi Premium",
      produk: [{ id_produk: "101", nama_produk: "Netflix 1 Bulan", harga: 35000, stok: 12 }],
    },
  ],
});
assert.equal(preflixCatalog.length, 1);
assert.equal(preflixCatalog[0].id, "101");
assert.equal(preflixCatalog[0].stock, 12);

const rofersCatalog = parseRofersProductList({
  products: [
    { id: "canva-pro-1-bulan", name: "Canva Pro", category: "editing", resellerPrice: 15000, availableStock: 8 },
  ],
});
assert.equal(rofersCatalog.length, 1);
assert.equal(rofersCatalog[0].price, 15000);
assert.equal(rofersCatalog[0].stock, 8);

console.log("external-supplier.test.ts passed");

