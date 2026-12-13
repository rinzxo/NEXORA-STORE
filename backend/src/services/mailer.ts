import type { Mailer } from "./store";

export function createConsoleMailer(): Mailer {
  return {
    async send(payload) {
      console.log("Mock email sent", payload.to, payload.subject);
    },
  };
}
