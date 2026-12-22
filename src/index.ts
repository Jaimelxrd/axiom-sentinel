import { startWhatsAppConnection } from "./connection/whatsapp.connection.js";

async function main(): Promise<void> {
  await startWhatsAppConnection();
}

void main();
