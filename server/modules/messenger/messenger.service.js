import { createHash, randomBytes } from "node:crypto";
import * as MessengerRepository from "./messenger.repository.js";
import {
  formatPhtSqlDateTime,
  isMessengerWindowOpen,
} from "./messenger.time.js";

function createHttpError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function normalizeLinkCode(value) {
  return String(value ?? "").trim().toUpperCase().replace(/[\s-]/g, "");
}

function isMessengerConfigured() {
  const requiredValues = [
    process.env.META_APP_SECRET,
    process.env.META_MESSENGER_VERIFY_TOKEN,
    process.env.META_MESSENGER_PAGE_ID,
    process.env.META_MESSENGER_PAGE_ACCESS_TOKEN,
  ];
  if (requiredValues.some((value) => !value)) return false;

  try {
    return new URL(process.env.META_MESSENGER_PAGE_URL).protocol === "https:";
  } catch {
    return false;
  }
}

async function getStatus(userId) {
  const status = await MessengerRepository.getLinkStatus(userId);
  if (!status) throw createHttpError("User account not found.", 404);

  const lastInboundAt = status.messenger_last_inbound_at || null;
  return {
    configured: isMessengerConfigured(),
    connected: Boolean(status.messenger_psid && status.messenger_page_id),
    remindersEnabled: Boolean(status.messenger_reminders_enabled),
    linkedAt: status.messenger_linked_at || null,
    lastInboundAt,
    standardWindowOpen: isMessengerWindowOpen(lastInboundAt),
    pageUrl: process.env.META_MESSENGER_PAGE_URL || null,
  };
}

async function createLinkChallenge(userId) {
  if (!isMessengerConfigured()) {
    throw createHttpError(
      "Messenger setup is incomplete. Configure the Page URL, Page ID, Page access token, app secret, and webhook verify token.",
      503,
    );
  }

  const code = randomBytes(10).toString("hex").toUpperCase();
  const createdAt = formatPhtSqlDateTime();
  const expiresAt = formatPhtSqlDateTime(new Date(Date.now() + 10 * 60 * 1000));
  const codeHash = createHash("sha256").update(code).digest("hex");

  await MessengerRepository.createLinkChallenge({
    userId,
    codeHash,
    createdAt,
    expiresAt,
  });

  return {
    code,
    expiresAt,
    pageUrl: process.env.META_MESSENGER_PAGE_URL || null,
  };
}

async function setRemindersEnabled(userId, enabled) {
  if (typeof enabled !== "boolean") {
    throw createHttpError("The enabled value must be true or false.", 400);
  }

  const updated = await MessengerRepository.setRemindersEnabled(userId, enabled);
  if (!updated) {
    throw createHttpError(
      enabled ? "Connect Messenger before enabling reminders." : "User account not found.",
      enabled ? 409 : 404,
    );
  }
  return getStatus(userId);
}

async function unlinkAccount(userId) {
  await MessengerRepository.unlinkAccount(userId, formatPhtSqlDateTime());
  return getStatus(userId);
}

async function handleInboundMessage({ pageId, psid, text, timestamp }) {
  const eventDate = Number.isFinite(Number(timestamp)) && Number(timestamp) > 0
    ? new Date(Number(timestamp))
    : new Date();
  const inboundAt = formatPhtSqlDateTime(eventDate);

  await MessengerRepository.recordInboundMessage({ pageId, psid, inboundAt });

  const normalizedCode = normalizeLinkCode(text);
  if (!/^[A-F0-9]{20}$/.test(normalizedCode)) return false;

  const codeHash = createHash("sha256").update(normalizedCode).digest("hex");
  try {
    return await MessengerRepository.consumeLinkChallenge({
      codeHash,
      pageId,
      psid,
      linkedAt: inboundAt,
    });
  } catch (error) {
    if (error?.code === "ER_DUP_ENTRY") {
      console.warn("Messenger link was rejected because that recipient is already linked.");
      return false;
    }
    throw error;
  }
}

export {
  getStatus,
  createLinkChallenge,
  setRemindersEnabled,
  unlinkAccount,
  handleInboundMessage,
};
