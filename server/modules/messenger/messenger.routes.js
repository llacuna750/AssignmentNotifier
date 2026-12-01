import { Router } from "express";
import authorize from "../../middleware/auth.middleware.js";
import {
  createLinkChallenge,
  getStatus,
  unlinkAccount,
  updateReminderPreference,
} from "./messenger.controller.js";

const messengerRouter = Router();

messengerRouter.use(authorize);
messengerRouter.get("/status", getStatus);
messengerRouter.post("/link-challenges", createLinkChallenge);
messengerRouter.patch("/reminders", updateReminderPreference);
messengerRouter.delete("/link", unlinkAccount);

export default messengerRouter;
