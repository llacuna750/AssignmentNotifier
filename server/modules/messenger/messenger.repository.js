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

const reminderCandidateSelect = `
    SELECT assignment_reminders.id AS reminder_id,
           assignment_reminders.assignment_id,
           assignment_reminders.slot_number,
           assignments.title,
           DATE_FORMAT(assignments.due_date, '%Y-%m-%d %H:%i:%s') AS due_date,
           DATE_FORMAT(assignment_reminders.remind_at, '%Y-%m-%d %H:%i:%s') AS remind_at,
           assignments.status,
           assignments.subject_id,
           subjects.title AS subject_title,
           users.id AS user_id,
           users.name AS user_name,
           users.messenger_psid,
           users.messenger_page_id,
           DATE_FORMAT(users.messenger_last_inbound_at, '%Y-%m-%d %H:%i:%s') AS messenger_last_inbound_at
      FROM assignment_reminders
      INNER JOIN assignments ON assignments.id = assignment_reminders.assignment_id
      INNER JOIN subjects ON subjects.id = assignments.subject_id
      INNER JOIN users ON users.id = subjects.user_id`;

function dueReminderSql() {
  return `assignments.status IN ('pending', 'in_progress')
        AND assignment_reminders.sent_at IS NULL
        AND assignment_reminders.remind_at IS NOT NULL
        AND assignment_reminders.remind_at <= ?`;
}

function reminderDeliveryEligibilitySql() {
  return `${dueReminderSql()}
        AND users.messenger_reminders_enabled = 1
        AND users.messenger_page_id = ?
        AND users.messenger_psid IS NOT NULL
        AND users.messenger_last_inbound_at > ?`;
}

async function findReminderCandidates({ nowPht }) {
  const [rows] = await pool.execute(
    `${reminderCandidateSelect}
      WHERE ${dueReminderSql()}
      ORDER BY assignment_reminders.remind_at ASC, assignment_reminders.id ASC`,
    [nowPht],
  );
  return rows;
}

async function findReminderCandidateById({ reminderId, assignmentId, pageId, nowPht, windowSincePht }, database = pool) {
  const [rows] = await database.execute(
    `${reminderCandidateSelect}
      WHERE assignment_reminders.id = ?
        AND assignments.id = ?
        AND ${reminderDeliveryEligibilitySql()}
      LIMIT 1`,
    [reminderId, assignmentId, nowPht, pageId, windowSincePht],
  );
  return rows[0] || null;
}

async function acquireReminderLock(assignmentId, reminderId) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    // Shared assignment lock prevents completion/deletion during dispatch while allowing
    // different reminder slots for the same assignment to send concurrently.
    const [assignmentRows] = await connection.execute(
      "SELECT id FROM assignments WHERE id = ? LOCK IN SHARE MODE",
      [assignmentId],
    );
    if (!assignmentRows.length) {
      await connection.rollback();
      connection.release();
      return null;
    }
    const [reminderRows] = await connection.execute(
      `SELECT id
         FROM assignment_reminders
        WHERE id = ? AND assignment_id = ?
        FOR UPDATE`,
      [reminderId, assignmentId],
    );
    if (reminderRows.length) return { connection, transactionOpen: true };
    await connection.rollback();
  } catch (error) {
    await connection.rollback().catch(() => {});
    connection.release();
    throw error;
  }
  connection.release();
  return null;
}

async function releaseReminderLock(lock) {
  if (!lock) return;
  try {
    if (lock.transactionOpen) await lock.connection.rollback();
  } finally {
    lock.connection.release();
  }
}

async function markReminderSent({ reminderId, assignmentId, remindAt, sentAt }, database = pool) {
  const [result] = await database.execute(
    `UPDATE assignment_reminders
        SET sent_at = ?
      WHERE id = ? AND assignment_id = ? AND remind_at = ? AND sent_at IS NULL`,
    [sentAt, reminderId, assignmentId, remindAt],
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
  findReminderCandidateById,
  acquireReminderLock,
  releaseReminderLock,
  markReminderSent,
};
