import { Boom } from "@hapi/boom";
import makeWASocket, {
  DisconnectReason,
  useMultiFileAuthState,
} from "@whiskeysockets/baileys";
import qrcode from "qrcode-terminal";
import { handleIncomingMessages } from "../handlers/message.handler.js";
import { setWhatsAppAuthenticated, setWhatsAppConnected } from "../services/system.service.js";
import { startReminderScheduler } from "../services/reminder.service.js";
import { logInternalError } from "../services/error-handler.service.js";
import { setOwnerAlertSocket, recordServiceHealth } from "../services/owner-alert.service.js";

const AUTH_DIRECTORY = "auth_info_baileys";
const INITIAL_RECONNECT_DELAY_MS = 1_000;
const MAX_RECONNECT_DELAY_MS = 30_000;

let reconnectAttempts = 0;
let reconnectTimer: ReturnType<typeof setTimeout> | undefined;

function scheduleReconnect(): void {
  if (reconnectTimer) {
    return;
  }

  const delay = Math.min(
    INITIAL_RECONNECT_DELAY_MS * 2 ** reconnectAttempts,
    MAX_RECONNECT_DELAY_MS,
  );
  reconnectAttempts = Math.min(reconnectAttempts + 1, 5);

  console.warn(`Nova tentativa de ligação em ${delay / 1_000}s.`);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = undefined;
    void startWhatsAppConnection();
  }, delay);
}

export async function startWhatsAppConnection(): Promise<void> {
  try {
    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIRECTORY);
    setWhatsAppConnected(false, state.creds.registered);
    const socket = makeWASocket({ auth: state });
    setOwnerAlertSocket(socket);
    let reconnectScheduled = false;

    socket.ev.on("creds.update", () => {
      void saveCreds();
      setWhatsAppAuthenticated(state.creds.registered);
    });
    socket.ev.on("messages.upsert", (event) => {
      if (event.type !== "notify") {
        return;
      }

      void handleIncomingMessages(socket, event.messages);
    });
    socket.ev.on("connection.update", (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        console.log("Leia o QR com WhatsApp > Dispositivos associados:");
        qrcode.generate(qr, { small: true });
      }

      if (connection === "open") {
        reconnectAttempts = 0;
        setWhatsAppConnected(true, state.creds.registered);
        void recordServiceHealth("WhatsApp", true, "A ligação foi estabelecida.");
        startReminderScheduler(socket);
        console.log("Ligação ao WhatsApp estabelecida.");
        return;
      }

      if (connection !== "close") {
        return;
      }

      setWhatsAppConnected(false, state.creds.registered);
      void recordServiceHealth("WhatsApp", false, "A sessão WhatsApp perdeu a ligação.");

      const statusCode = (lastDisconnect?.error as Boom | undefined)?.output
        ?.statusCode;

      if (statusCode === DisconnectReason.loggedOut) {
        console.error(
          "A sessão do WhatsApp foi terminada. Apaga a pasta de autenticação e associa novamente o dispositivo.",
        );
        return;
      }

      if (lastDisconnect?.error) logInternalError("whatsapp-disconnect", lastDisconnect.error);
      if (!reconnectScheduled) {
        reconnectScheduled = true;
        scheduleReconnect();
      }
    });
  } catch (error) {
    logInternalError("whatsapp-connect", error);
    scheduleReconnect();
  }
}
