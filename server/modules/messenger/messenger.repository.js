import pool from "../../config/database.js";
import {
  decryptMessengerSecret,
  encryptMessengerSecret,
  hashMessengerVerifyToken,
} from "./messenger.crypto.js";

function messengerSecretContext(userId, field) {
  return `user:${String(userId)}:messenger:${field}:v1`;
}

async function getMessengerSettings(userId) {
  const [rows] = await pool.execute(
    `SELECT users.messenger_psid,
            users.messenger_page_id,
            DATE_FORMAT(users.messenger_linked_at, '%Y-%m-%d %H:%i:%s') AS messenger_linked_at,
            users.messenger_reminders_enabled,
            DATE_FORMAT(users.messenger_last_inbound_at, '%Y-%m-%d %H:%i:%s') AS messenger_last_inbound_at,
            messenger_user_configs.page_id AS config_page_id,
            messenger_user_configs.page_url,
            messenger_user_configs.graph_api_version,
            messenger_user_configs.app_secret_ciphertext IS NOT NULL AS app_secret_configured,
            messenger_user_configs.verify_token_ciphertext IS NOT NULL AS verify_token_configured,
            messenger_user_configs.page_access_token_ciphertext IS NOT NULL AS page_access_token_configured,
            DATE_FORMAT(messenger_user_configs.last_tested_at, '%Y-%m-%d %H:%i:%s') AS last_tested_at,
            (SELECT challenges.link_result
               FROM messenger_link_challenges AS challenges
              WHERE challenges.user_id = users.id
              ORDER BY challenges.id DESC
              LIMIT 1) AS latest_link_result,
            (SELECT DATE_FORMAT(challenges.expires_at, '%Y-%m-%d %H:%i:%s')
               FROM messenger_link_challenges AS challenges
              WHERE challenges.user_id = users.id
              ORDER BY challenges.id DESC
              LIMIT 1) AS latest_link_expires_at,
            (SELECT challenges.consumed_at
               FROM messenger_link_challenges AS challenges
              WHERE challenges.user_id = users.id
              ORDER BY challenges.id DESC
              LIMIT 1) AS latest_link_consumed_at
       FROM users
       LEFT JOIN messenger_user_configs ON messenger_user_configs.user_id = users.id
      WHERE users.id = ?
      LIMIT 1`,
    [userId],
  );
  return rows[0] || null;
}

async function getUserMessengerConfig(userId) {
  const [rows] = await pool.execute(
    `SELECT user_id, page_id, page_url, graph_api_version,
            app_secret_ciphertext, verify_token_ciphertext,
            page_access_token_ciphertext
       FROM messenger_user_configs
      WHERE user_id = ?
      LIMIT 1`,
    [userId],
  );
  const config = rows[0];
  if (!config) return null;

  return {
    userId: config.user_id,
    pageId: config.page_id,
    pageUrl: config.page_url,
    graphApiVersion: config.graph_api_version,
    appSecret: decryptMessengerSecret(config.app_secret_ciphertext, messengerSecretContext(config.user_id, "app-secret")),
    verifyToken: decryptMessengerSecret(config.verify_token_ciphertext, messengerSecretContext(config.user_id, "verify-token")),
    pageAccessToken: decryptMessengerSecret(config.page_access_token_ciphertext, messengerSecretContext(config.user_id, "page-access-token")),
  };
}

async function getMessengerLinkConfig(userId) {
  const [rows] = await pool.execute(
    `SELECT page_id, page_url
       FROM messenger_user_configs
      WHERE user_id = ?
      LIMIT 1`,
    [userId],
  );
  return rows[0] || null;
}

async function getWebhookConfigsByPageId(pageId) {
  const [rows] = await pool.execute(
    `SELECT user_id, app_secret_ciphertext
       FROM messenger_user_configs
      WHERE page_id = ?`,
    [pageId],
  );
  return rows.map((config) => ({
    userId: config.user_id,
    appSecret: decryptMessengerSecret(config.app_secret_ciphertext, messengerSecretContext(config.user_id, "app-secret")),
  }));
}

async function findWebhookConfigByVerifyToken(verifyToken) {
  const tokenHash = hashMessengerVerifyToken(verifyToken);
  const [rows] = await pool.execute(
    `SELECT user_id
       FROM messenger_user_configs
      WHERE verify_token_hash = ?
      LIMIT 1`,
    [tokenHash],
  );
  return rows[0] || null;
}

async function hasWebhookVerifyTokenForUser(userId, verifyToken) {
  const tokenHash = hashMessengerVerifyToken(verifyToken);
  const [rows] = await pool.execute(
    `SELECT 1
       FROM messenger_user_configs
      WHERE user_id = ? AND verify_token_hash = ?
      LIMIT 1`,
    [userId, tokenHash],
  );
  return rows.length > 0;
}

async function saveUserMessengerConfig({
  userId,
  pageId,
  pageUrl,
  graphApiVersion,
  appSecret,
  verifyToken,
  pageAccessToken,
  savedAt,
}) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [users] = await connection.execute(
      `SELECT messenger_psid, messenger_page_id
         FROM users
        WHERE id = ?
        FOR UPDATE`,
      [userId],
    );
    if (!users.length) {
      await connection.rollback();
      return false;
    }

    const [configs] = await connection.execute(
      `SELECT page_id, app_secret_ciphertext, verify_token_hash,
              verify_token_ciphertext, page_access_token_ciphertext
         FROM messenger_user_configs
        WHERE user_id = ?
        FOR UPDATE`,
      [userId],
    );
    const previous = configs[0] || null;
    const previousAppSecret = previous
      ? decryptMessengerSecret(previous.app_secret_ciphertext, messengerSecretContext(userId, "app-secret"))
      : null;
    const previousVerifyToken = previous
      ? decryptMessengerSecret(previous.verify_token_ciphertext, messengerSecretContext(userId, "verify-token"))
      : null;
    const previousPageAccessToken = previous
      ? decryptMessengerSecret(previous.page_access_token_ciphertext, messengerSecretContext(userId, "page-access-token"))
      : null;
    const savedAppSecret = appSecret || previousAppSecret;
    const savedVerifyToken = verifyToken || previousVerifyToken;
    const savedPageAccessToken = pageAccessToken || previousPageAccessToken;
    if (!savedAppSecret || !savedVerifyToken || !savedPageAccessToken) {
      await connection.rollback();
      return false;
    }

    const appIdentityChanged = !previous || previous.page_id !== pageId || previousAppSecret !== savedAppSecret;
    const appSecretCiphertext = appSecret
      ? encryptMessengerSecret(savedAppSecret, messengerSecretContext(userId, "app-secret"))
      : previous.app_secret_ciphertext;
    const verifyTokenCiphertext = verifyToken
      ? encryptMessengerSecret(savedVerifyToken, messengerSecretContext(userId, "verify-token"))
      : previous.verify_token_ciphertext;
    const pageAccessTokenCiphertext = pageAccessToken
      ? encryptMessengerSecret(savedPageAccessToken, messengerSecretContext(userId, "page-access-token"))
      : previous.page_access_token_ciphertext;
    const verifyTokenHash = verifyToken
      ? hashMessengerVerifyToken(savedVerifyToken)
      : previous.verify_token_hash;

    await connection.execute(
      `INSERT INTO messenger_user_configs
         (user_id, page_id, page_url, graph_api_version, app_secret_ciphertext,
          verify_token_ciphertext, verify_token_hash, page_access_token_ciphertext)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         page_id = VALUES(page_id),
         page_url = VALUES(page_url),
         graph_api_version = VALUES(graph_api_version),
         app_secret_ciphertext = VALUES(app_secret_ciphertext),
         verify_token_ciphertext = VALUES(verify_token_ciphertext),
         verify_token_hash = VALUES(verify_token_hash),
         page_access_token_ciphertext = VALUES(page_access_token_ciphertext),
         last_tested_at = NULL`,
      [
        userId,
        pageId,
        pageUrl,
        graphApiVersion,
        appSecretCiphertext,
        verifyTokenCiphertext,
        verifyTokenHash,
        pageAccessTokenCiphertext,
      ],
    );

    if (appIdentityChanged || users[0].messenger_page_id !== pageId) {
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
        [savedAt, userId],
      );
    }

    await connection.commit();
    return true;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function markMessengerConfigTested(userId, testedAt) {
  const [result] = await pool.execute(
    `UPDATE messenger_user_configs
        SET last_tested_at = ?
      WHERE user_id = ?`,
    [testedAt, userId],
  );
  return result.affectedRows > 0;
}

async function createLinkChallenge({ userId, codeHash, createdAt, expiresAt }) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    // Serialize code generation for this app account so only its newest code stays active.
    await connection.execute(
      "SELECT id FROM users WHERE id = ? FOR UPDATE",
      [userId],
    );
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

async function setRemindersEnabled(userId, enabled) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      `SELECT users.messenger_psid,
              users.messenger_page_id,
              messenger_user_configs.page_id AS config_page_id,
              messenger_user_configs.app_secret_ciphertext IS NOT NULL AS app_secret_configured,
              messenger_user_configs.verify_token_ciphertext IS NOT NULL AS verify_token_configured,
              messenger_user_configs.page_access_token_ciphertext IS NOT NULL AS page_access_token_configured
         FROM users
         LEFT JOIN messenger_user_configs ON messenger_user_configs.user_id = users.id
        WHERE users.id = ?
        FOR UPDATE`,
      [userId],
    );
    const status = rows[0];
    if (!status || (enabled && (
      !status.messenger_psid ||
      !status.messenger_page_id ||
      status.messenger_page_id !== status.config_page_id ||
      !status.app_secret_configured ||
      !status.verify_token_configured ||
      !status.page_access_token_configured
    ))) {
      await connection.rollback();
      return false;
    }

    await connection.execute(
      `UPDATE users
          SET messenger_reminders_enabled = ?
        WHERE id = ?`,
      [enabled ? 1 : 0, userId],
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

async function recordInboundMessage({ userIds, pageId, psid, inboundAt }) {
  const scopedUserIds = [...new Set((userIds || []).map(String))];
  if (!scopedUserIds.length) return false;

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const userPlaceholders = scopedUserIds.map(() => "?").join(", ");
    // Resolve sender.id only within users whose saved app signature matched this webhook.
    const [users] = await connection.execute(
      `SELECT id
         FROM users
         INNER JOIN messenger_user_configs ON messenger_user_configs.user_id = users.id
        WHERE users.id IN (${userPlaceholders})
          AND messenger_user_configs.page_id = ?
          AND users.messenger_page_id = ?
          AND users.messenger_psid = ?
        LIMIT 1
        FOR UPDATE`,
      [...scopedUserIds, pageId, pageId, psid],
    );
    const userId = users[0]?.id;
    if (!userId) {
      await connection.rollback();
      return false;
    }

    const [result] = await connection.execute(
      `UPDATE users
          SET messenger_last_inbound_at = CASE
            WHEN messenger_last_inbound_at IS NULL OR messenger_last_inbound_at < ? THEN ?
            ELSE messenger_last_inbound_at
          END
        WHERE id = ?`,
      [inboundAt, inboundAt, userId],
    );
    await connection.commit();
    return result.affectedRows > 0;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function consumeLinkChallenge({ codeHash, userIds, pageId, psid, linkedAt }) {
  const scopedUserIds = new Set((userIds || []).map(String));
  if (!scopedUserIds.size) return false;

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    // Resolve the challenge owner first, then lock in the same user -> challenge order
    // used by code generation and disconnect to avoid cross-account writes and deadlocks.
    const [challenges] = await connection.execute(
      `SELECT id, user_id
         FROM messenger_link_challenges
        WHERE code_hash = ?
        LIMIT 1`,
      [codeHash],
    );
    const candidate = challenges[0];
    if (!candidate || !scopedUserIds.has(String(candidate.user_id))) {
      await connection.rollback();
      return false;
    }

    const [users] = await connection.execute(
      `SELECT users.id
         FROM users
         INNER JOIN messenger_user_configs ON messenger_user_configs.user_id = users.id
        WHERE users.id = ? AND messenger_user_configs.page_id = ?
        FOR UPDATE`,
      [candidate.user_id, pageId],
    );
    if (!users.length) {
      await connection.rollback();
      return false;
    }

    const [lockedChallenges] = await connection.execute(
      `SELECT id, user_id, consumed_at,
              expires_at <= ? AS is_expired
         FROM messenger_link_challenges
        WHERE id = ?
          AND user_id = ?
          AND code_hash = ?
        LIMIT 1
        FOR UPDATE`,
      [linkedAt, candidate.id, candidate.user_id, codeHash],
    );
    const challenge = lockedChallenges[0];
    if (!challenge) {
      await connection.rollback();
      return false;
    }
    if (challenge.consumed_at) {
      await connection.rollback();
      return false;
    }
    if (challenge.is_expired) {
      await connection.execute(
        `UPDATE messenger_link_challenges
            SET link_result = 'expired'
          WHERE id = ? AND consumed_at IS NULL`,
        [challenge.id],
      );
      await connection.commit();
      return { status: "expired" };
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
          SET consumed_at = ?, link_result = 'linked'
        WHERE id = ? AND consumed_at IS NULL`,
      [linkedAt, challenge.id],
    );
    await connection.commit();
    return { status: "linked" };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function markLinkChallengeResult({ codeHash, userIds, result }) {
  const scopedUserIds = [...new Set((userIds || []).map(Number).filter(Number.isSafeInteger))];
  if (!scopedUserIds.length) return false;
  const placeholders = scopedUserIds.map(() => "?").join(", ");
  const [update] = await pool.execute(
    `UPDATE messenger_link_challenges
        SET link_result = ?
      WHERE code_hash = ?
        AND user_id IN (${placeholders})
        AND consumed_at IS NULL`,
    [result, codeHash, ...scopedUserIds],
  );
  return update.affectedRows > 0;
}

async function markInvalidLinkChallenge({ userIds, pageId, attemptedAt }) {
  const scopedUserIds = [...new Set((userIds || []).map(Number).filter(Number.isSafeInteger))];
  if (!scopedUserIds.length) return false;
  const placeholders = scopedUserIds.map(() => "?").join(", ");
  const [challenges] = await pool.execute(
    `SELECT challenges.id
       FROM messenger_link_challenges AS challenges
       INNER JOIN messenger_user_configs AS configs ON configs.user_id = challenges.user_id
      WHERE challenges.user_id IN (${placeholders})
        AND configs.page_id = ?
        AND challenges.consumed_at IS NULL
        AND challenges.expires_at > ?
      ORDER BY challenges.id DESC
      LIMIT 2`,
    [...scopedUserIds, pageId, attemptedAt],
  );
  // Only attribute a mistyped code when there is exactly one active challenge
  // for this verified Page webhook. Shared Pages can have several accounts.
  if (challenges.length !== 1) return false;
  const [update] = await pool.execute(
    `UPDATE messenger_link_challenges
        SET link_result = 'invalid_code'
      WHERE id = ? AND consumed_at IS NULL AND expires_at > ?`,
    [challenges[0].id, attemptedAt],
  );
  return update.affectedRows > 0;
}

const reminderCandidateSelect = `
    SELECT assignment_reminders.id AS reminder_id,
           assignment_reminders.assignment_id,
           assignment_reminders.slot_number,
           assignments.title,
           assignments.task_type,
           DATE_FORMAT(assignments.due_date, '%Y-%m-%d %H:%i:%s') AS due_date,
           DATE_FORMAT(assignment_reminders.remind_at, '%Y-%m-%d %H:%i:%s') AS remind_at,
           assignments.status,
           assignments.subject_id,
           subjects.title AS subject_title,
           users.id AS user_id,
           users.name AS user_name,
           users.messenger_psid,
           users.messenger_page_id,
           users.messenger_reminders_enabled,
           DATE_FORMAT(users.messenger_last_inbound_at, '%Y-%m-%d %H:%i:%s') AS messenger_last_inbound_at,
           messenger_user_configs.graph_api_version,
           messenger_user_configs.app_secret_ciphertext,
           messenger_user_configs.page_access_token_ciphertext
      FROM assignment_reminders
      INNER JOIN assignments ON assignments.id = assignment_reminders.assignment_id
      INNER JOIN subjects ON subjects.id = assignments.subject_id
      INNER JOIN users ON users.id = subjects.user_id
      INNER JOIN messenger_user_configs
        ON messenger_user_configs.user_id = users.id
       AND messenger_user_configs.page_id = users.messenger_page_id`;

function dueReminderSql() {
  return `assignments.status IN ('pending', 'in_progress')
        AND assignment_reminders.sent_at IS NULL
        AND assignment_reminders.remind_at IS NOT NULL
        AND assignment_reminders.remind_at <= ?`;
}

function reminderDeliveryEligibilitySql() {
  return `${dueReminderSql()}
        AND users.messenger_reminders_enabled = 1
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

async function findReminderCandidateById({ reminderId, assignmentId, nowPht, windowSincePht }, database = pool) {
  const [rows] = await database.execute(
    `${reminderCandidateSelect}
      WHERE assignment_reminders.id = ?
        AND assignments.id = ?
        AND ${reminderDeliveryEligibilitySql()}
      LIMIT 1`,
    [reminderId, assignmentId, nowPht, windowSincePht],
  );
  const reminder = rows[0];
  if (!reminder) return null;

  return {
    ...reminder,
    messenger_app_secret: decryptMessengerSecret(reminder.app_secret_ciphertext, messengerSecretContext(reminder.user_id, "app-secret")),
    messenger_page_access_token: decryptMessengerSecret(reminder.page_access_token_ciphertext, messengerSecretContext(reminder.user_id, "page-access-token")),
  };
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
  getMessengerSettings,
  getUserMessengerConfig,
  getMessengerLinkConfig,
  getWebhookConfigsByPageId,
  findWebhookConfigByVerifyToken,
  hasWebhookVerifyTokenForUser,
  saveUserMessengerConfig,
  markMessengerConfigTested,
  createLinkChallenge,
  setRemindersEnabled,
  unlinkAccount,
  recordInboundMessage,
  consumeLinkChallenge,
  markLinkChallengeResult,
  markInvalidLinkChallenge,
  findReminderCandidates,
  findReminderCandidateById,
  acquireReminderLock,
  releaseReminderLock,
  markReminderSent,
};
