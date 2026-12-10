import pool from "../../config/database.js";

async function create({ actorUserId = null, action, targetType, targetId = null, details = {}, ipAddress = null }) {
  await pool.execute(
    `INSERT INTO audit_logs
       (actor_user_id, action, target_type, target_id, details_json, ip_address)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      actorUserId,
      action,
      targetType,
      targetId === null || targetId === undefined ? null : String(targetId),
      JSON.stringify(details),
      ipAddress || null,
    ],
  );
}

async function findRecent(limit = 100) {
  const safeLimit = Math.min(250, Math.max(1, Number(limit) || 100));
  const [rows] = await pool.execute(
    `SELECT audit_logs.id,
            audit_logs.actor_user_id,
            users.name AS actor_name,
            audit_logs.action,
            audit_logs.target_type,
            audit_logs.target_id,
            audit_logs.details_json,
            audit_logs.ip_address,
            DATE_FORMAT(audit_logs.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
       FROM audit_logs
       LEFT JOIN users ON users.id = audit_logs.actor_user_id
      ORDER BY audit_logs.created_at DESC, audit_logs.id DESC
      LIMIT ?`,
    [safeLimit],
  );
  return rows;
}

async function countRecentByAction({ action, ipAddress, minutes }) {
  const [rows] = await pool.execute(
    `SELECT COUNT(*) AS total
       FROM audit_logs
      WHERE action = ?
        AND ip_address = ?
        AND created_at >= (NOW() - INTERVAL ? MINUTE)`,
    [action, ipAddress, Number(minutes)],
  );
  return Number(rows[0].total);
}

export { create, findRecent, countRecentByAction };