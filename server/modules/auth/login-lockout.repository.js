import { createHash } from "node:crypto";
import pool from "../../config/database.js";

const maxAccountFailedAttempts = 5;
const maxIpFailedAttempts = 20;
const attemptWindowSeconds = 15 * 60;
const lockoutMinutes = 15;
let lastPruneAt = 0;

function createLockoutKeys(email, ipAddress) {
  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  const normalizedIp = typeof ipAddress === "string" && ipAddress.trim()
    ? ipAddress.trim()
    : "unknown";

  return [
    {
      lockScope: "account",
      subjectHash: createHash("sha256").update(normalizedEmail).digest("hex"),
    },
    {
      lockScope: "ip",
      subjectHash: createHash("sha256").update(normalizedIp).digest("hex"),
    },
  ];
}

async function getActiveLockout(email, ipAddress) {
  if (Date.now() - lastPruneAt >= 6 * 60 * 60 * 1000) {
    await pool.execute(
      "DELETE FROM login_lockouts WHERE updated_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 30 DAY)",
    );
    lastPruneAt = Date.now();
  }

  const keys = createLockoutKeys(email, ipAddress);
  const [rows] = await pool.execute(
    `SELECT GREATEST(0, TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), locked_until)) AS remaining_seconds
       FROM login_lockouts
      WHERE locked_until > UTC_TIMESTAMP()
        AND ((lock_scope = ? AND subject_hash = ?) OR (lock_scope = ? AND subject_hash = ?))`,
    [keys[0].lockScope, keys[0].subjectHash, keys[1].lockScope, keys[1].subjectHash],
  );

  return rows.reduce(
    (longest, row) => Math.max(longest, Number(row.remaining_seconds) || 0),
    0,
  );
}

async function recordFailedAttempt(email, ipAddress) {
  const keys = createLockoutKeys(email, ipAddress);
  const connection = await pool.getConnection();
  let remainingSeconds = 0;

  try {
    await connection.beginTransaction();

    for (const key of keys) {
      await connection.execute(
        `INSERT IGNORE INTO login_lockouts
           (lock_scope, subject_hash, failed_attempts, window_started_at)
         VALUES (?, ?, 0, UTC_TIMESTAMP())`,
        [key.lockScope, key.subjectHash],
      );

      const [rows] = await connection.execute(
        `SELECT failed_attempts,
                TIMESTAMPDIFF(SECOND, window_started_at, UTC_TIMESTAMP()) AS window_age_seconds,
                GREATEST(0, TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), locked_until)) AS remaining_seconds,
                locked_until > UTC_TIMESTAMP() AS is_locked
           FROM login_lockouts
          WHERE lock_scope = ? AND subject_hash = ?
          FOR UPDATE`,
        [key.lockScope, key.subjectHash],
      );
      const current = rows[0];

      if (current.is_locked) {
        remainingSeconds = Math.max(
          remainingSeconds,
          Number(current.remaining_seconds) || 0,
        );
        continue;
      }

      const expiredWindow = Number(current.window_age_seconds) >= attemptWindowSeconds;
      const failedAttempts = expiredWindow
        ? 1
        : Number(current.failed_attempts) + 1;
      const maxFailedAttempts = key.lockScope === "account"
        ? maxAccountFailedAttempts
        : maxIpFailedAttempts;

      if (failedAttempts >= maxFailedAttempts) {
        await connection.execute(
          `UPDATE login_lockouts
              SET failed_attempts = ?,
                  window_started_at = IF(? = 1, UTC_TIMESTAMP(), window_started_at),
                  locked_until = DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? MINUTE)
            WHERE lock_scope = ? AND subject_hash = ?`,
          [failedAttempts, expiredWindow ? 1 : 0, lockoutMinutes, key.lockScope, key.subjectHash],
        );
        remainingSeconds = Math.max(remainingSeconds, lockoutMinutes * 60);
      } else {
        await connection.execute(
          `UPDATE login_lockouts
              SET failed_attempts = ?,
                  window_started_at = IF(? = 1, UTC_TIMESTAMP(), window_started_at),
                  locked_until = NULL
            WHERE lock_scope = ? AND subject_hash = ?`,
          [failedAttempts, expiredWindow ? 1 : 0, key.lockScope, key.subjectHash],
        );
      }
    }

    await connection.commit();
    return remainingSeconds;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function clearFailedAttempts(email, ipAddress) {
  const keys = createLockoutKeys(email, ipAddress);
  await pool.execute(
    `DELETE FROM login_lockouts
      WHERE (lock_scope = ? AND subject_hash = ?) OR (lock_scope = ? AND subject_hash = ?)`,
    [keys[0].lockScope, keys[0].subjectHash, keys[1].lockScope, keys[1].subjectHash],
  );
}

export { getActiveLockout, recordFailedAttempt, clearFailedAttempts };
