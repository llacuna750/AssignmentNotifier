import { createHmac, timingSafeEqual } from "node:crypto";
import { Router, raw } from "express";
import * as MessengerService from "./messenger.service.js";

const messengerWebhookRouter = Router();

function constantTimeMatches(left, right) {
  const leftBytes = Buffer.from(String(left ?? ""));
  const rightBytes = Buffer.from(String(right ?? ""));
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes);
}

messengerWebhookRouter.get("/", (req, res) => {
  const verifyToken = process.env.META_MESSENGER_VERIFY_TOKEN;
  const mode = req.query["hub.mode"];
  const challenge = req.query["hub.challenge"];
  const suppliedToken = req.query["hub.verify_token"];

  if (
    !verifyToken ||
    mode !== "subscribe" ||
    typeof challenge !== "string" ||
    !constantTimeMatches(suppliedToken, verifyToken)
  ) {
    return res.sendStatus(403);
  }
  return res.status(200).type("text/plain").send(challenge);
});

messengerWebhookRouter.post("/", raw({ type: "application/json", limit: "1mb" }), async (req, res) => {
  console.info("[Messenger webhook] POST received.");
  const appSecret = process.env.META_APP_SECRET;
  const configuredPageId = process.env.META_MESSENGER_PAGE_ID;
  if (!appSecret || !configuredPageId || !Buffer.isBuffer(req.body)) {
    console.error("[Messenger webhook] POST unavailable: app secret, Page ID, or raw body is missing.");
    return res.sendStatus(503);
  }

  const suppliedSignature = req.get("x-hub-signature-256") || "";
  const expectedSignature = `sha256=${createHmac("sha256", appSecret).update(req.body).digest("hex")}`;
  if (!constantTimeMatches(suppliedSignature, expectedSignature)) {
    console.warn("[Messenger webhook] POST rejected: signature mismatch; check that Railway META_APP_SECRET belongs to this Meta app.");
    return res.sendStatus(401);
  }

  let payload;
  try {
    payload = JSON.parse(req.body.toString("utf8"));
  } catch {
    console.warn("[Messenger webhook] POST rejected: invalid JSON payload.");
    return res.sendStatus(400);
  }

  if (payload.object !== "page" || !Array.isArray(payload.entry)) {
    console.warn("[Messenger webhook] POST ignored: payload is not a Page event.");
    return res.sendStatus(404);
  }

  try {
    let matchingEntries = 0;
    let inboundMessages = 0;
    for (const entry of payload.entry) {
      const receivedPageId = String(entry?.id ?? "").trim();
      const expectedPageId = String(configuredPageId).trim();
      if (receivedPageId !== expectedPageId) {
        console.warn(`[Messenger webhook] Ignored Page entry ${JSON.stringify(receivedPageId)}; configured Page ID is ${JSON.stringify(expectedPageId)}.`);
        continue;
      }
      if (!Array.isArray(entry?.messaging)) {
        const entryKeys = entry && typeof entry === "object" ? Object.keys(entry).join(",") : typeof entry;
        const messagingType = Array.isArray(entry?.messaging) ? "array" : typeof entry?.messaging;
        console.warn(`[Messenger webhook] Matching Page entry has no messaging array (messaging type: ${messagingType}; entry keys: ${entryKeys || "none"}).`);
        continue;
      }
      matchingEntries += 1;
      for (const event of entry.messaging) {
        const message = event.message;
        if (!message || message.is_echo || !event.sender?.id) continue;

        inboundMessages += 1;
        const linked = await MessengerService.handleInboundMessage({
          pageId: String(entry.id),
          psid: String(event.sender.id),
          text: message.text,
          timestamp: event.timestamp,
        });
        if (linked) {
          console.info("[Messenger webhook] Link code accepted; Messenger account connected.");
        } else if (typeof message.text === "string" && /^[\s-]*[A-F0-9\s-]{20,}[\s-]*$/i.test(message.text)) {
          console.warn("[Messenger webhook] Link-shaped message received, but no unexpired challenge matched. Generate a fresh code and send it again.");
        }
      }
    }
    console.info(`[Messenger webhook] POST processed: ${matchingEntries} matching Page entries, ${inboundMessages} inbound messages.`);
    return res.sendStatus(200);
  } catch (error) {
    console.error("Could not process Messenger webhook event:", error.message);
    return res.sendStatus(500);
  }
});

export default messengerWebhookRouter;
