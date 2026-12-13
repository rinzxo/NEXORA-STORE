import { createPakasirGateway } from "./pakasir-gateway";
import { createSayabayarGateway } from "./sayabayar-gateway";
import { createKitapayGateway } from "./kitapay-gateway";

function readPaymentGatewayName() {
  return String(process.env.PAYMENT_GATEWAY ?? "").trim().toLowerCase();
}

export function createPaymentGateway() {
  const name = readPaymentGatewayName();
  if (name === "kitapay") return createKitapayGateway();
  if (name === "pakasir") return createPakasirGateway();
  return createSayabayarGateway();
}
