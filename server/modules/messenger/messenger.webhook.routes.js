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
  const appSecret = process.env.META_APP_SECRET;
  const configuredPageId = process.env.META_MESSENGER_PAGE_ID;
  if (!appSecret || !configuredPageId || !Buffer.isBuffer(req.body)) {
    return res.sendStatus(503);
  }

  const suppliedSignature = req.get("x-hub-signature-256") || "";
  const expectedSignature = `sha256=${createHmac("sha256", appSecret).update(req.body).digest("hex")}`;
  if (!constantTimeMatches(suppliedSignature, expectedSignature)) {
    return res.sendStatus(401);
  }

  let payload;
  try {
    payload = JSON.parse(req.body.toString("utf8"));
  } catch {
    return res.sendStatus(400);
  }

  if (payload.object !== "page" || !Array.isArray(payload.entry)) {
    return res.sendStatus(404);
  }

  try {
    for (const entry of payload.entry) {
      if (String(entry.id) !== String(configuredPageId) || !Array.isArray(entry.messaging)) continue;
      for (const event of entry.messaging) {
        const message = event.message;
        if (!message || message.is_echo || !event.sender?.id) continue;

        await MessengerService.handleInboundMessage({
          pageId: String(entry.id),
          psid: String(event.sender.id),
          text: message.text,
          timestamp: event.timestamp,
        });
      }
    }
    return res.sendStatus(200);
  } catch (error) {
    console.error("Could not process Messenger webhook event:", error.message);
    return res.sendStatus(500);
  }
});

export default messengerWebhookRouter;
