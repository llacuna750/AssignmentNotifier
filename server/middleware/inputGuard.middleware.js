import { recordAuditEvent } from "../modules/audit/audit.service.js";

// Feature 8: Input guard. Blocks common SQL injection and script injection
// patterns before they reach the routes, and records each block in the audit log.
// (The database queries also use ? placeholders, so this is a second layer.)
const attackPatterns = [
  { name: "sql_union_select", pattern: /\bunion\b[\s\S]{0,30}\bselect\b/i },
  { name: "sql_or_and_true", pattern: /['"`]\s*(or|and)\s+['"`]?[\w%]+['"`]?\s*(=|like)\s*['"`]?[\w%]+/i },
  { name: "sql_comment_after_quote", pattern: /['"`]\s*(--|#|\/\*)/ },
  { name: "sql_stacked_query", pattern: /;\s*(drop|delete|insert|update|alter|truncate|create)\b/i },
  { name: "sql_time_based", pattern: /\b(sleep|benchmark|pg_sleep|waitfor\s+delay)\s*\(/i },
  { name: "sql_information_schema", pattern: /\binformation_schema\b/i },
  { name: "xss_script_tag", pattern: /<\s*\/?\s*(script|iframe|object|embed)\b/i },
  { name: "xss_event_handler", pattern: /\bon(error|load|click|mouseover|focus)\s*=/i },
  { name: "xss_javascript_url", pattern: /javascript\s*:/i },
];

// Secrets and large backup files legitimately contain symbols, so they are skipped.
const skippedKeys = /pass(word)?|token|secret|signature/i;
const skippedPaths = [/^\/api\/v1\/admin\/backup\/restore/, /^\/webhooks\//];
const maxDepth = 6;

function findAttack(value, depth = 0) {
  if (depth > maxDepth || value === null || value === undefined) return null;
  if (typeof value === "string") {
    const match = attackPatterns.find(({ pattern }) => pattern.test(value));
    return match ? { rule: match.name, sample: value.slice(0, 60) } : null;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findAttack(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      if (skippedKeys.test(key)) continue;
      const keyHit = findAttack(key, depth + 1);
      if (keyHit) return keyHit;
      const found = findAttack(item, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

async function inputGuard(req, res, next) {
  if (skippedPaths.some((pattern) => pattern.test(req.path))) return next();

  const found = findAttack(req.body) || findAttack(req.query) || findAttack(req.params);
  if (!found) return next();

  await recordAuditEvent({
    actorUserId: req.user?.id ?? null,
    action: "security.injection_blocked",
    targetType: "request",
    details: { rule: found.rule, method: req.method, path: req.path, sample: found.sample },
    ipAddress: req.ip,
  });

  return res.status(400).json({
    success: false,
    message: "Your request contains characters that are not allowed.",
  });
}

export { findAttack };
export default inputGuard;