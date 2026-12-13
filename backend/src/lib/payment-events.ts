import { EventEmitter } from "node:events";

type PaymentSessionEvent = {
  changedAt: string;
};

const paymentSessionEvents = new EventEmitter();
paymentSessionEvents.setMaxListeners(200);

function eventName(sessionId: string) {
  return `payment-session:${sessionId}`;
}

export function publishPaymentSessionChanged(sessionId: string) {
  paymentSessionEvents.emit(eventName(sessionId), {
    changedAt: new Date().toISOString(),
  } satisfies PaymentSessionEvent);
}

export function subscribePaymentSessionChanged(
  sessionId: string,
  listener: (event: PaymentSessionEvent) => void,
) {
  const name = eventName(sessionId);
  paymentSessionEvents.on(name, listener);
  return () => {
    paymentSessionEvents.off(name, listener);
  };
}
