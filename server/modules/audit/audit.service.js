import * as AuditRepository from "./audit.repository.js";

async function recordAuditEvent(event) {
  try {
    await AuditRepository.create(event);
  } catch (error) {
    // Keep the original operation available if audit storage is temporarily down.
    console.error("Audit event could not be stored:", error?.code || "unexpected");
  }
}

async function getRecentAuditEvents(limit) {
  return AuditRepository.findRecent(limit);
}

export { recordAuditEvent, getRecentAuditEvents };
