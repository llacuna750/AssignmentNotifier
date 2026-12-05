import { getRecentAuditEvents } from "./audit.service.js";

async function getAuditEvents(req, res, next) {
  try {
    const events = await getRecentAuditEvents(req.query.limit);
    return res.status(200).json({ success: true, data: events });
  } catch (error) {
    return next(error);
  }
}

export { getAuditEvents };
