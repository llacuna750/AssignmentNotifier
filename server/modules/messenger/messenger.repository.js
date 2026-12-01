import pool from "../../config/database.js";

async function createLinkChallenge({ userId, codeHash, createdAt, expiresAt }) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(
      `UPDATE messenger_link_challenges
          SET consumed_at = ?
        WHERE user_id = ? AND consumed_at IS NULL`,
      [createdAt, userId],
    );
    await connection.execute(
      `INSERT INTO messenger_link_challenges (user_id, code_hash, expires_at)
       VALUES (?, ?, ?)`,
      [userId, codeHash, expiresAt],
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function getLinkStatus(userId) {
  const [rows] = await pool.execute(
    `SELECT messenger_psid,
            messenger_page_id,
            DATE_FORMAT(messenger_linked_at, '%Y-%m-%d %H:%i:%s') AS messenger_linked_at,
            messenger_reminders_enabled,
            DATE_FORMAT(messenger_last_inbound_at, '%Y-%m-%d %H:%i:%s') AS messenger_last_inbound_at
       FROM users
      WHERE id = ?
      LIMIT 1`,
    [userId],
  );
  return rows[0] || null;
}

async function setRemindersEnabled(userId, enabled) {
  const status = await getLinkStatus(userId);
  if (!status || (enabled && (!status.messenger_psid || !status.messenger_page_id))) return false;

  await pool.execute(
    `UPDATE users
        SET messenger_reminders_enabled = ?
      WHERE id = ?`,
    [enabled ? 1 : 0, userId],
  );
  return true;
}

async function unlinkAccount(userId, unlinkedAt) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(
      `UPDATE users
          SET messenger_psid = NULL,
              messenger_page_id = NULL,
              messenger_linked_at = NULL,
              messenger_reminders_enabled = 0,
              messenger_last_inbound_at = NULL
        WHERE id = ?`,
      [userId],
    );
    await connection.execute(
      `UPDATE messenger_link_challenges
          SET consumed_at = ?
        WHERE user_id = ? AND consumed_at IS NULL`,
      [unlinkedAt, userId],
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function recordInboundMessage({ pageId, psid, inboundAt }) {
  const [result] = await pool.execute(
    `UPDATE users
        SET messenger_last_inbound_at = CASE
          WHEN messenger_last_inbound_at IS NULL OR messenger_last_inbound_at < ? THEN ?
          ELSE messenger_last_inbound_at
        END
      WHERE messenger_page_id = ? AND messenger_psid = ?`,
    [inboundAt, inboundAt, pageId, psid],
  );
  return result.affectedRows > 0;
}

async function consumeLinkChallenge({ codeHash, pageId, psid, linkedAt }) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [challenges] = await connection.execute(
      `SELECT id, user_id
         FROM messenger_link_challenges
        WHERE code_hash = ?
          AND consumed_at IS NULL
          AND expires_at > ?
        LIMIT 1
        FOR UPDATE`,
      [codeHash, linkedAt],
    );
    const challenge = challenges[0];
    if (!challenge) {
      await connection.rollback();
      return false;
    }

    const [updatedUser] = await connection.execute(
      `UPDATE users
          SET messenger_psid = ?,
              messenger_page_id = ?,
              messenger_linked_at = ?,
              messenger_last_inbound_at = CASE
                WHEN messenger_last_inbound_at IS NULL OR messenger_last_inbound_at < ? THEN ?
                ELSE messenger_last_inbound_at
              END,
              messenger_reminders_enabled = 0
        WHERE id = ?`,
      [psid, pageId, linkedAt, linkedAt, linkedAt, challenge.user_id],
    );
    if (!updatedUser.affectedRows) {
      await connection.rollback();
      return false;
    }

    await connection.execute(
      `UPDATE messenger_link_challenges
          SET consumed_at = ?
        WHERE id = ? AND consumed_at IS NULL`,
      [linkedAt, challenge.id],
    );
    await connection.commit();
    return true;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function findReminderCandidates({ pageId, nowPht, dueByPht, windowSincePht }) {
  const [rows] = await pool.execute(
    `SELECT assignments.id,
            assignments.title,
            DATE_FORMAT(assignments.due_date, '%Y-%m-%d %H:%i:%s') AS due_date,
            assignments.status,
            assignments.subject_id,
            subjects.title AS subject_title,
            users.id AS user_id,
            users.name AS user_name,
            users.messenger_psid,
            users.messenger_page_id,
            DATE_FORMAT(users.messenger_last_inbound_at, '%Y-%m-%d %H:%i:%s') AS messenger_last_inbound_at
       FROM assignments
       INNER JOIN subjects ON subjects.id = assignments.subject_id
       INNER JOIN users ON users.id = subjects.user_id
      WHERE assignments.status IN ('pending', 'in_progress')
        AND assignments.due_date > ?
        AND assignments.due_date <= ?
        AND assignments.notified_24h_at IS NULL
        AND users.messenger_reminders_enabled = 1
        AND users.messenger_page_id = ?
        AND users.messenger_psid IS NOT NULL
        AND users.messenger_last_inbound_at > ?
      ORDER BY assignments.due_date ASC`,
    [nowPht, dueByPht, pageId, windowSincePht],
  );
  return rows;
}

async function markReminderSent({ assignmentId, dueDate, sentAt }) {
  const [result] = await pool.execute(
    `UPDATE assignments
        SET notified_24h_at = ?
      WHERE id = ? AND due_date = ? AND notified_24h_at IS NULL
        AND status IN ('pending', 'in_progress')`,
    [sentAt, assignmentId, dueDate],
  );
  return result.affectedRows > 0;
}

export {
  createLinkChallenge,
  getLinkStatus,
  setRemindersEnabled,
  unlinkAccount,
  recordInboundMessage,
  consumeLinkChallenge,
  findReminderCandidates,
  markReminderSent,
};
