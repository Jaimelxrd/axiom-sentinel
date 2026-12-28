import { startWhatsAppConnection } from "./connection/whatsapp.connection.js";
import { logInternalError } from "./services/error-handler.service.js";

process.on("unhandledRejection", (reason) => {
  logInternalError("unhandled-rejection", reason);
  process.exit(1);
});

process.on("uncaughtException", (error) => {
  logInternalError("uncaught-exception", error);
  process.exit(1);
});

async function main(): Promise<void> {
  await startWhatsAppConnection();
}

void main().catch((error) => {
  logInternalError("application-startup", error);
  process.exit(1);
});
