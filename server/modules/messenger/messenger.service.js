import { createHash, createHmac, randomBytes } from "node:crypto";
import * as MessengerRepository from "./messenger.repository.js";
import {
  formatPhtSqlDateTime,
  isMessengerWindowOpen,
  parsePhtSqlDateTime,
} from "./messenger.time.js";

function createHttpError(message, statusCode, code = null) {
  const error = new Error(message);
  error.statusCode = statusCode;
  if (code) error.code = code;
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
  const challengeExpiresAt = status.latest_link_expires_at || null;
  const challengeExpiry = parsePhtSqlDateTime(challengeExpiresAt);
  const challengeExpired = Boolean(challengeExpiry && challengeExpiry.getTime() <= Date.now());
  let linkStatus = status.latest_link_result || "idle";
  if (connected) {
    linkStatus = "linked";
  } else if (!status.latest_link_result && challengeExpiresAt && !status.latest_link_consumed_at) {
    linkStatus = challengeExpired ? "expired" : "pending";
  }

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
    linkStatus,
    linkCodeExpiresAt: challengeExpiresAt,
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

function redactGraphErrorDetail(value, config) {
  if (typeof value !== "string") return "";

  let detail = value.replace(/\s+/g, " ").trim().slice(0, 500);
  const secrets = [
    config?.pageAccessToken,
    config?.appSecret,
    config?.verifyToken,
    config?.pageAccessToken && config?.appSecret
      ? createAppSecretProof(config.pageAccessToken, config.appSecret)
      : "",
  ].filter((secret) => typeof secret === "string" && secret.length > 0);

  for (const secret of secrets) {
    detail = detail.split(secret).join("[redacted]");
    detail = detail.split(encodeURIComponent(secret)).join("[redacted]");
  }

  return detail.replace(
    /(access_token|appsecret_proof|verify_token|app_secret)(["']?\s*[:=]\s*["']?)[^"',&\s}]+/gi,
    "$1$2[redacted]",
  );
}

function describeGraphFailure(body, operation, config) {
  const graphError = body?.error;
  const code = Number(graphError?.code);
  const subcode = Number(graphError?.error_subcode);
  const detail = redactGraphErrorDetail(
    graphError?.error_user_msg || graphError?.message,
    config,
  );
  let message;

  if (!graphError) {
    message = "The app server could not reach Meta Graph API while trying to " + operation + ". Check the server's outbound HTTPS connection and retry.";
  } else if (code === 190 && subcode === 492) {
    message = "The person associated with this Page access token does not have the required Page role. Generate a new token from an account with access to this Page.";
  } else if (code === 190) {
    message = "Meta rejected the saved Page access token. It may be expired or revoked; generate a fresh Page access token for this Page and save it again.";
  } else if (code === 102) {
    message = "Meta rejected the saved Page access token because its session is invalid. Generate a fresh Page access token for this Page and save it again.";
  } else if (code === 104) {
    message = "Meta rejected the app-secret proof. Confirm the Meta App Secret belongs to the same app that generated this Page access token.";
  } else if (code === 3 || code === 10 || (code >= 200 && code <= 299)) {
    message = "Meta denied permission to " + operation + ". Confirm the token is a Page access token from a person with access to this Page, and grant the required Page permissions.";
  } else if (code === 1 || code === 2 || code === 4 || code === 17 || code === 341 || code === 80001 || code === 80006) {
    message = "Meta temporarily could not " + operation + ". Wait briefly, then retry.";
  } else if (code === 100) {
    message = "Meta rejected the Page access request as invalid. Check that the saved Page ID and Page access token belong to the same Page.";
  } else {
    message = "Meta could not " + operation + ". Check the saved Page ID, Page access token, and Meta App Secret.";
  }

  if (detail) message += " Meta details: " + detail;

  if (Number.isSafeInteger(code) && code > 0) {
    message += " Meta error " + code;
    if (Number.isSafeInteger(subcode) && subcode > 0) message += "/" + subcode;
    message += ".";
  }

  const traceId = graphError?.fbtrace_id;
  if (typeof traceId === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(traceId)) {
    message += " Meta trace ID: " + traceId + ".";
  }

  return message;
}

function graphDiagnosticCode(body) {
  const code = Number(body?.error?.code);
  const subcode = Number(body?.error?.error_subcode);
  if (!Number.isSafeInteger(code) || code < 1) return "META_GRAPH_UNREACHABLE";
  return "META_GRAPH_" + code +
    (Number.isSafeInteger(subcode) && subcode > 0 ? "_" + subcode : "");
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
  if (!pageResult.ok) {
    throw createHttpError(
      describeGraphFailure(pageResult.body, "verify Page access", config),
      400,
      graphDiagnosticCode(pageResult.body),
    );
  }
  if (String(pageResult.body?.id ?? "") !== String(config.pageId)) {
    throw createHttpError(
      "Meta accepted the credentials but returned a different Page ID. Save a Page access token for the Page ID entered in Messenger settings.",
      400,
      "META_PAGE_ID_MISMATCH",
    );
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
  const subscriptionCheckMessage = subscriptionResult.ok
    ? null
    : describeGraphFailure(
      subscriptionResult.body,
      "read the Page's subscribed webhook fields",
      config,
    );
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
    subscriptionCheckMessage,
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
    const result = await MessengerRepository.consumeLinkChallenge({
      codeHash,
      userIds,
      pageId,
      psid,
      linkedAt: inboundAt,
    });
    if (result) return result;
    await MessengerRepository.markInvalidLinkChallenge({ userIds, pageId, attemptedAt: inboundAt });
    return false;
  } catch (error) {
    if (error?.code === "ER_DUP_ENTRY") {
      await MessengerRepository.markLinkChallengeResult({
        codeHash,
        userIds,
        result: "already_linked",
      });
      console.warn("Messenger link was rejected because that recipient is already linked.");
      return { status: "already_linked" };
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
