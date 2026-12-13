import assert from "node:assert/strict";
import { checkCheckoutRateLimit, validateCheckoutCustomerInput } from "./lib/checkout-guard";

// 1. Blocks abusive/profane input like the spammer screenshot
assert.equal(
  validateCheckoutCustomerInput({
    customerName: "ADMIN ASU",
    customerEmail: "adminkontol@anjinglu.com",
    customerWhatsapp: "081380808080",
  }).ok,
  false,
);

// 2. Allows legitimate customer input
assert.equal(
  validateCheckoutCustomerInput({
    customerName: "Budi Santoso",
    customerEmail: "budi.santoso@gmail.com",
    customerWhatsapp: "081234567890",
  }).ok,
  true,
);

// 3. Rate limit allows 4 guest checkouts per guestCartKey, blocks the 5th, while different guests using default buyer@nexora.store still succeed
const baseNow = 1_700_000_000_000;
for (let i = 0; i < 4; i += 1) {
  assert.equal(
    checkCheckoutRateLimit({
      ip: "203.0.113.10",
      guestCartKey: "guest-spammer",
      email: "buyer@nexora.store",
      nowMs: baseNow + i * 1000,
    }).ok,
    true,
  );
}
assert.equal(
  checkCheckoutRateLimit({
    ip: "203.0.113.10",
    guestCartKey: "guest-spammer",
    email: "buyer@nexora.store",
    nowMs: baseNow + 4000,
  }).ok,
  false,
);

// Different guest on same shared Wi-Fi IP with default email still succeeds
assert.equal(
  checkCheckoutRateLimit({
    ip: "203.0.113.10",
    guestCartKey: "guest-legit-friend",
    email: "buyer@nexora.store",
    nowMs: baseNow + 5000,
  }).ok,
  true,
);

console.log("checkout-guard self-check passed");

