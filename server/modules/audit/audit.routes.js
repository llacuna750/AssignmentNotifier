import { Router } from "express";
import authorize, { requireAdmin } from "../../middleware/auth.middleware.js";
import { getAuditEvents } from "./audit.controller.js";

const auditRouter = Router();

auditRouter.get("/", authorize, requireAdmin, getAuditEvents);

export default auditRouter;
