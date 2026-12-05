import { Router } from "express";
import authorize, { requireStaff } from "../../middleware/auth.middleware.js";
import {
  createLinkChallenge,
  getStatus,
  saveConfig,
  testConnection,
  unlinkAccount,
  updateReminderPreference,
} from "./messenger.controller.js";

const messengerRouter = Router();
const trustedOrigins = new Set(
  [
    process.env.APP_URL,
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:5500",
    "http://127.0.0.1:5500",
  ]
    .filter(Boolean)
    .map((origin) => new URL(origin).origin),
);

function requireTrustedOrigin(req, res, next) {
  const suppliedOrigin = req.get("origin");
  let origin;
  try {
    origin = suppliedOrigin ? new URL(suppliedOrigin).origin : "";
  } catch {
    origin = "";
  }
  if (!trustedOrigins.has(origin)) {
    return res.status(403).json({ success: false, message: "Request origin is not allowed." });
  }
  return next();
}

messengerRouter.use(authorize, requireStaff);
messengerRouter.get("/status", getStatus);
messengerRouter.post("/config", requireTrustedOrigin, saveConfig);
messengerRouter.post("/test-connection", requireTrustedOrigin, testConnection);
messengerRouter.post("/link-challenges", requireTrustedOrigin, createLinkChallenge);
messengerRouter.patch("/reminders", requireTrustedOrigin, updateReminderPreference);
messengerRouter.delete("/link", requireTrustedOrigin, unlinkAccount);

export default messengerRouter;
