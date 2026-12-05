import { createHmac, timingSafeEqual } from "node:crypto";
import { Router, raw } from "express";
import * as MessengerService from "./messenger.service.js";

const messengerWebhookRouter = Router();

function constantTimeMatches(left, right) {
  const leftBytes = Buffer.from(String(left ?? ""));
  const rightBytes = Buffer.from(String(right ?? ""));
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes);
}

function signatureMatches(rawBody, suppliedSignature, appSecret) {
  const expectedSignature = `sha256=${createHmac("sha256", appSecret).update(rawBody).digest("hex")}`;
  return constantTimeMatches(suppliedSignature, expectedSignature);
}

messengerWebhookRouter.get("/", async (req, res) => {
  const mode = req.query["hub.mode"];
  const challenge = req.query["hub.challenge"];
  const verifyToken = req.query["hub.verify_token"];
  if (mode !== "subscribe" || typeof challenge !== "string" || typeof verifyToken !== "string") {
    return res.sendStatus(403);
  }

  try {
    const config = await MessengerService.findWebhookConfigByVerifyToken(verifyToken);
    if (!config) return res.sendStatus(403);
    return res.status(200).type("text/plain").send(challenge);
  } catch {
    return res.sendStatus(503);
  }
});

messengerWebhookRouter.post("/", raw({ type: "application/json", limit: "1mb" }), async (req, res) => {
  if (!Buffer.isBuffer(req.body)) return res.sendStatus(400);

  let payload;
  try {
    payload = JSON.parse(req.body.toString("utf8"));
  } catch {
    return res.sendStatus(400);
  }

  if (payload.object !== "page" || !Array.isArray(payload.entry)) return res.sendStatus(404);
  const suppliedSignature = req.get("x-hub-signature-256") || "";
  if (!/^sha256=[a-f0-9]{64}$/i.test(suppliedSignature)) return res.sendStatus(401);

  try {
    const configByPage = new Map();
    for (const entry of payload.entry) {
      const pageId = String(entry?.id ?? "").trim();
      if (!/^\d{1,64}$/.test(pageId) || configByPage.has(pageId)) continue;
      configByPage.set(pageId, await MessengerService.getWebhookConfigsByPageId(pageId));
    }

    let matchingEntries = 0;
    let inboundMessages = 0;
    for (const entry of payload.entry) {
      const pageId = String(entry?.id ?? "").trim();
      const configs = configByPage.get(pageId) || [];
      const matchingUserIds = configs
        .filter((config) => signatureMatches(req.body, suppliedSignature, config.appSecret))
        .map((config) => String(config.userId));
      const userIds = [...new Set(matchingUserIds)];
      if (!userIds.length || !Array.isArray(entry?.messaging)) continue;

      matchingEntries += 1;
      for (const event of entry.messaging) {
        const message = event.message;
        if (!message || message.is_echo || !event.sender?.id) continue;

        inboundMessages += 1;
        await MessengerService.handleInboundMessage({
          userIds,
          pageId,
          psid: String(event.sender.id),
          text: message.text,
          timestamp: event.timestamp,
        });
      }
    }

    if (!matchingEntries) return res.sendStatus(401);
    console.info(`[Messenger webhook] Verified and processed ${matchingEntries} Page entries and ${inboundMessages} inbound messages.`);
    return res.sendStatus(200);
  } catch (error) {
    console.error("[Messenger webhook] Could not process event.", error?.code || "unexpected");
    return res.sendStatus(500);
  }
});

export default messengerWebhookRouter;
