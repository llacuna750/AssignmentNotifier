import { createHash, createHmac, randomBytes } from "node:crypto";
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

function requiredText(value, fieldName, maxLength = 4096) {
  if (typeof value !== "string") throw createHttpError(`${fieldName} is required.`, 400);
  const normalized = value.trim();
  if (!normalized || normalized.length > maxLength) {
    throw createHttpError(`${fieldName} is required and must be no longer than ${maxLength} characters.`, 400);
  }
  return normalized;
}

function optionalSecret(value, fieldName) {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value !== "string" || value.length > 4096) {
    throw createHttpError(`${fieldName} must be no longer than 4096 characters.`, 400);
  }
  return value.trim();
}

function isHttpsUrl(value) {
  try {
    const url = new URL(value);
    const allowedHost = url.hostname === "m.me" ||
      url.hostname === "messenger.com" ||
      url.hostname.endsWith(".messenger.com") ||
      url.hostname === "facebook.com" ||
      url.hostname.endsWith(".facebook.com");
    return url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      allowedHost;
  } catch {
    return false;
  }
}

function isMessengerConfigured(status) {
  return Boolean(
    status?.config_page_id &&
    status?.page_url &&
    status.app_secret_configured &&
    status.verify_token_configured &&
    status.page_access_token_configured,
  );
}

async function getStatus(userId) {
  const status = await MessengerRepository.getMessengerSettings(userId);
  if (!status) throw createHttpError("User account not found.", 404);

  const configured = isMessengerConfigured(status);
  const connected = Boolean(
    configured &&
    status.messenger_psid &&
    status.messenger_page_id &&
    String(status.messenger_page_id) === String(status.config_page_id),
  );
  const lastInboundAt = connected ? status.messenger_last_inbound_at || null : null;

  return {
    configured,
    pageId: status.config_page_id || "",
    pageUrl: status.page_url || "",
    graphApiVersion: status.graph_api_version || "v27.0",
    webhookCallbackUrl: getPublicWebhookCallbackUrl(),
    credentials: {
      appSecretSaved: Boolean(status.app_secret_configured),
      verifyTokenSaved: Boolean(status.verify_token_configured),
      pageAccessTokenSaved: Boolean(status.page_access_token_configured),
    },
    lastTestedAt: status.last_tested_at || null,
    connected,
    remindersEnabled: Boolean(connected && status.messenger_reminders_enabled),
    linkedAt: status.messenger_linked_at || null,
    lastInboundAt,
    standardWindowOpen: isMessengerWindowOpen(lastInboundAt),
  };
}

async function saveConfig(userId, body = {}) {
  const pageId = requiredText(body.pageId, "Page ID", 64);
  if (!/^\d{1,64}$/.test(pageId)) throw createHttpError("Page ID must contain digits only.", 400);

  const pageUrl = requiredText(body.pageUrl, "Page URL", 2048);
  if (!isHttpsUrl(pageUrl)) throw createHttpError("Page URL must be a valid HTTPS URL.", 400);

  const graphApiVersion = body.graphApiVersion === undefined || body.graphApiVersion === ""
    ? "v27.0"
    : requiredText(body.graphApiVersion, "Graph API version", 16);
  if (!/^v\d+\.\d+$/.test(graphApiVersion)) {
    throw createHttpError("Graph API version must look like v27.0.", 400);
  }

  const appSecret = optionalSecret(body.appSecret, "Meta App Secret");
  const verifyToken = optionalSecret(body.verifyToken, "Webhook Verify Token");
  const pageAccessToken = optionalSecret(body.pageAccessToken, "Page Access Token");
  const current = await MessengerRepository.getMessengerSettings(userId);
  if (!current) throw createHttpError("User account not found.", 404);
  if (!isMessengerConfigured(current) && (!appSecret || !verifyToken || !pageAccessToken)) {
    throw createHttpError("Enter all three secrets before saving Messenger settings.", 400);
  }

  const saved = await MessengerRepository.saveUserMessengerConfig({
    userId,
    pageId,
    pageUrl,
    graphApiVersion,
    appSecret,
    verifyToken,
    pageAccessToken,
    savedAt: formatPhtSqlDateTime(),
  });
  if (!saved) throw createHttpError("Messenger settings could not be saved for this account.", 404);
  return getStatus(userId);
}

function createAppSecretProof(pageAccessToken, appSecret) {
  return createHmac("sha256", appSecret).update(pageAccessToken).digest("hex");
}

function createGraphUrl(config, path, fields = null) {
  const url = new URL(
    `https://graph.facebook.com/${encodeURIComponent(config.graphApiVersion)}/${path}`,
  );
  url.searchParams.set("access_token", config.pageAccessToken);
  url.searchParams.set("appsecret_proof", createAppSecretProof(config.pageAccessToken, config.appSecret));
  if (fields) url.searchParams.set("fields", fields);
  return url;
}

async function requestGraph(config, path, fields = null) {
  try {
    const response = await fetch(createGraphUrl(config, path, fields), {
      method: "GET",
      signal: AbortSignal.timeout(10_000),
    });
    const body = await response.json().catch(() => null);
    return { ok: response.ok, body };
  } catch {
    return { ok: false, body: null };
  }
}

function getPublicWebhookCallbackUrl() {
  try {
    const appUrl = new URL(process.env.APP_URL);
    if (appUrl.protocol !== "https:") return null;
    return new URL("/webhooks/messenger/", appUrl).href;
  } catch {
    return null;
  }
}

async function testConnection(userId) {
  const config = await MessengerRepository.getUserMessengerConfig(userId);
  if (!config) throw createHttpError("Save your Messenger settings before testing the connection.", 409);

  const pageResult = await requestGraph(config, "me", "id,name");
  if (!pageResult.ok || String(pageResult.body?.id ?? "") !== String(config.pageId)) {
    throw createHttpError("Meta could not verify this Page ID and credential combination. Check the values and permissions.", 400);
  }

  const subscriptionResult = await requestGraph(
    config,
    `${encodeURIComponent(config.pageId)}/subscribed_apps`,
  );
  const subscribedFields = Array.isArray(subscriptionResult.body?.data)
    ? subscriptionResult.body.data.flatMap((app) => Array.isArray(app.subscribed_fields) ? app.subscribed_fields : [])
    : [];
  const pageMessagesSubscribed = subscriptionResult.ok
    ? subscribedFields.includes("messages")
    : null;
  const webhookCallbackUrl = getPublicWebhookCallbackUrl();
  const webhookVerifyTokenReady = await MessengerRepository.hasWebhookVerifyTokenForUser(
    userId,
    config.verifyToken,
  );
  await MessengerRepository.markMessengerConfigTested(userId, formatPhtSqlDateTime());

  return {
    pageApiConnected: true,
    pageName: String(pageResult.body?.name || "Facebook Page").slice(0, 255),
    pageMessagesSubscribed,
    webhookVerifyTokenReady,
    webhookCallbackUrl,
    webhookCallbackHttps: Boolean(webhookCallbackUrl),
    readyToLink: Boolean(pageMessagesSubscribed && webhookCallbackUrl && webhookVerifyTokenReady),
  };
}

async function createLinkChallenge(userId) {
  const config = await MessengerRepository.getMessengerLinkConfig(userId);
  if (!config) {
    throw createHttpError("Save your Meta App and Page settings before linking Messenger.", 409);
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

  return { code, expiresAt, pageUrl: config.pageUrl };
}

async function setRemindersEnabled(userId, enabled) {
  if (typeof enabled !== "boolean") {
    throw createHttpError("The enabled value must be true or false.", 400);
  }

  const updated = await MessengerRepository.setRemindersEnabled(userId, enabled);
  if (!updated) {
    throw createHttpError(
      enabled ? "Configure and connect Messenger before enabling reminders." : "User account not found.",
      enabled ? 409 : 404,
    );
  }
  return getStatus(userId);
}

async function unlinkAccount(userId) {
  await MessengerRepository.unlinkAccount(userId, formatPhtSqlDateTime());
  return getStatus(userId);
}

async function findWebhookConfigByVerifyToken(verifyToken) {
  if (typeof verifyToken !== "string" || !verifyToken) return null;
  return MessengerRepository.findWebhookConfigByVerifyToken(verifyToken);
}

async function getWebhookConfigsByPageId(pageId) {
  return MessengerRepository.getWebhookConfigsByPageId(pageId);
}

async function handleInboundMessage({ userIds, pageId, psid, text, timestamp }) {
  const eventDate = Number.isFinite(Number(timestamp)) && Number(timestamp) > 0
    ? new Date(Number(timestamp))
    : new Date();
  const inboundAt = formatPhtSqlDateTime(eventDate);

  await MessengerRepository.recordInboundMessage({ userIds, pageId, psid, inboundAt });

  const normalizedCode = normalizeLinkCode(text);
  if (!/^[A-F0-9]{20}$/.test(normalizedCode)) return false;

  const codeHash = createHash("sha256").update(normalizedCode).digest("hex");
  try {
    return await MessengerRepository.consumeLinkChallenge({
      codeHash,
      userIds,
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
  saveConfig,
  testConnection,
  createLinkChallenge,
  setRemindersEnabled,
  unlinkAccount,
  findWebhookConfigByVerifyToken,
  getWebhookConfigsByPageId,
  handleInboundMessage,
};
