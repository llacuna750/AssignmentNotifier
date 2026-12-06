import pool from "../../config/database.js";

const assignmentSelect = `
  SELECT assignments.id,
         assignments.title,
         assignments.task_type,
         DATE_FORMAT(assignments.due_date, '%Y-%m-%d %H:%i:%s') AS due_date,
         assignments.status,
         DATE_FORMAT(assignments.started_at, '%Y-%m-%dT%H:%i:%s') AS started_at,
         DATE_FORMAT(assignments.completed_session_started_at, '%Y-%m-%dT%H:%i:%s') AS completed_session_started_at,
         DATE_FORMAT(assignments.completed_at, '%Y-%m-%dT%H:%i:%s') AS completed_at,
         assignments.time_spent_seconds,
         assignments.subject_id,
         assignments.created_at
    FROM assignments
    INNER JOIN subjects ON subjects.id = assignments.subject_id`;

async function attachReminderSlots(assignments, database = pool) {
  if (!assignments.length) return assignments;

  const ids = assignments.map(({ id }) => id);
  const placeholders = ids.map(() => "?").join(", ");
  const [reminderRows] = await database.execute(
    `SELECT assignment_id,
            slot_number,
            DATE_FORMAT(remind_at, '%Y-%m-%d %H:%i:%s') AS remind_at,
            DATE_FORMAT(sent_at, '%Y-%m-%d %H:%i:%s') AS sent_at
       FROM assignment_reminders
      WHERE assignment_id IN (${placeholders})
      ORDER BY assignment_id ASC, slot_number ASC`,
    ids,
  );
  const remindersByAssignment = new Map();
  for (const reminder of reminderRows) {
    const key = String(reminder.assignment_id);
    const reminders = remindersByAssignment.get(key) || [];
    reminders.push({
      slot_number: reminder.slot_number,
      remind_at: reminder.remind_at,
      sent_at: reminder.sent_at,
    });
    remindersByAssignment.set(key, reminders);
  }

  return assignments.map((assignment) => {
    const reminders = remindersByAssignment.get(String(assignment.id)) || [];
    return { ...assignment, reminder_count: reminders.length, reminders };
  });
}

async function syncReminderSlots(connection, assignmentId, reminders, resetSentAt = false) {
  const [existingRows] = await connection.execute(
    `SELECT slot_number,
            DATE_FORMAT(remind_at, '%Y-%m-%d %H:%i:%s') AS remind_at
       FROM assignment_reminders
      WHERE assignment_id = ?
      FOR UPDATE`,
    [assignmentId],
  );
  const existingBySlot = new Map(existingRows.map((row) => [Number(row.slot_number), row]));
  const desiredBySlot = new Map(reminders.map((reminder) => [reminder.slot_number, reminder]));

  for (const slotNumber of existingBySlot.keys()) {
    if (!desiredBySlot.has(slotNumber)) {
      await connection.execute(
        `DELETE FROM assignment_reminders
          WHERE assignment_id = ? AND slot_number = ?`,
        [assignmentId, slotNumber],
      );
    }
  }

  for (const reminder of reminders) {
    const existing = existingBySlot.get(reminder.slot_number);
    if (!existing) {
      await connection.execute(
        `INSERT INTO assignment_reminders (assignment_id, slot_number, remind_at)
         VALUES (?, ?, ?)`,
        [assignmentId, reminder.slot_number, reminder.remind_at],
      );
      continue;
    }

    const changed = resetSentAt || existing.remind_at !== reminder.remind_at;
    await connection.execute(
      `UPDATE assignment_reminders
          SET remind_at = ?,
              sent_at = IF(? = 1, NULL, sent_at),
              updated_at = IF(? = 1, CURRENT_TIMESTAMP, updated_at)
        WHERE assignment_id = ? AND slot_number = ?`,
      [reminder.remind_at, changed ? 1 : 0, changed ? 1 : 0, assignmentId, reminder.slot_number],
    );
  }
}

function createHttpError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

async function findAll(userId, localNow) {
  // Older in-progress rows have no recoverable start time; begin tracking them
  // from their first load after this timer flow is deployed.
  await pool.execute(
    `UPDATE assignments
       INNER JOIN subjects ON subjects.id = assignments.subject_id
        SET assignments.started_at = ?
      WHERE subjects.user_id = ?
        AND assignments.status = 'in_progress'
        AND assignments.started_at IS NULL`,
    [localNow, userId],
  );

  const [allAssignment] = await pool.execute(
    `${assignmentSelect}
     WHERE subjects.user_id = ?
     ORDER BY assignments.due_date ASC`,
    [userId],
  );
  return attachReminderSlots(allAssignment);
}

async function findByIdForUser(id, userId, database = pool) {
  const [assignmentSelected] = await database.execute(
    `${assignmentSelect}
     WHERE assignments.id = ? AND subjects.user_id = ?`,
    [id, userId],
  );
  const assignment = assignmentSelected[0];
  if (!assignment) return undefined;
  const [withReminders] = await attachReminderSlots([assignment], database);
  return withReminders;
}

async function createForUser(title, taskType, dueDate, subjectId, userId, reminders) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [created] = await connection.execute(
      `INSERT INTO assignments (title, task_type, due_date, subject_id)
       SELECT ?, ?, ?, subjects.id
         FROM subjects
        WHERE subjects.id = ? AND subjects.user_id = ?`,
      [title, taskType, dueDate, subjectId, userId],
    );
    if (created.affectedRows === 0) {
      await connection.rollback();
      return null;
    }

    await syncReminderSlots(connection, created.insertId, reminders);
    await connection.commit();
    return findByIdForUser(created.insertId, userId);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function loadLockedAssignment(connection, id, userId) {
  const [rows] = await connection.execute(
    `SELECT assignments.id,
            assignments.title,
            assignments.task_type,
            DATE_FORMAT(assignments.due_date, '%Y-%m-%d %H:%i:%s') AS due_date,
            assignments.status,
            DATE_FORMAT(assignments.started_at, '%Y-%m-%dT%H:%i:%s') AS started_at_local,
            assignments.time_spent_seconds,
            assignments.subject_id
       FROM assignments
       INNER JOIN subjects ON subjects.id = assignments.subject_id
      WHERE assignments.id = ? AND subjects.user_id = ?
      FOR UPDATE`,
    [id, userId],
  );
  return rows[0] || null;
}

async function applyAssignmentUpdate({
  id,
  userId,
  title,
  taskType,
  dueDate,
  reminders,
  subjectId,
  targetStatus,
  localNow,
}) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const current = await loadLockedAssignment(connection, id, userId);
    if (!current) {
      await connection.rollback();
      return null;
    }

    const [targetSubjects] = await connection.execute(
      `SELECT id FROM subjects WHERE id = ? AND user_id = ? FOR UPDATE`,
      [subjectId, userId],
    );
    if (!targetSubjects.length) {
      await connection.rollback();
      return null;
    }

    const shouldStart = targetStatus === "in_progress" &&
      (current.status !== "in_progress" || !current.started_at_local);
    if (shouldStart && (!localNow || dueDate <= localNow)) {
      throw createHttpError(
        "This assignment is overdue and cannot be started or resumed. Update its due date first.",
        409,
      );
    }

    const shouldPause = current.status === "in_progress" && targetStatus === "pending";
    const shouldComplete = current.status === "in_progress" && targetStatus === "completed";
    const preserveCompletedDetails = current.status === "completed" && targetStatus === "completed";
    const nextTitle = title ?? current.title;
    const nextTaskType = taskType ?? current.task_type ?? "Assignment";
    const nextDueDate = dueDate ?? current.due_date;
    const dueDateChanged = nextDueDate !== current.due_date;
    const nextSubjectId = subjectId ?? current.subject_id;

    if (shouldStart) {
      await connection.execute(
        `UPDATE assignments
            SET title = ?, task_type = ?,
                notified_24h_at = IF(due_date = ?, notified_24h_at, NULL),
                due_date = ?, subject_id = ?, status = 'in_progress',
                started_at = ?, completed_session_started_at = NULL, completed_at = NULL
          WHERE id = ?`,
        [nextTitle, nextTaskType, nextDueDate, nextDueDate, nextSubjectId, localNow, id],
      );
    } else if (shouldPause) {
      await connection.execute(
        `UPDATE assignments
            SET title = ?, task_type = ?,
                notified_24h_at = IF(due_date = ?, notified_24h_at, NULL),
                due_date = ?, subject_id = ?, status = 'pending',
                started_at = NULL, completed_session_started_at = NULL, completed_at = NULL
          WHERE id = ?`,
        [nextTitle, nextTaskType, nextDueDate, nextDueDate, nextSubjectId, id],
      );
    } else if (shouldComplete) {
      await connection.execute(
        `UPDATE assignments
            SET title = ?, task_type = ?,
                notified_24h_at = IF(due_date = ?, notified_24h_at, NULL),
                due_date = ?, subject_id = ?, status = ?,
                completed_session_started_at = started_at,
                completed_at = ?,
                time_spent_seconds = LEAST(
                  4294967295,
                  time_spent_seconds + IF(
                    started_at IS NULL,
                    0,
                    GREATEST(0, TIMESTAMPDIFF(SECOND, started_at, ?))
                  )
                ),
                started_at = NULL
          WHERE id = ?`,
        [nextTitle, nextTaskType, nextDueDate, nextDueDate, nextSubjectId, targetStatus, localNow, localNow, id],
      );
    } else {
      await connection.execute(
        `UPDATE assignments
            SET title = ?, task_type = ?,
                notified_24h_at = IF(due_date = ?, notified_24h_at, NULL),
                due_date = ?, subject_id = ?, status = ?,
                started_at = IF(? = 'in_progress', started_at, NULL),
                completed_session_started_at = IF(? = 1, completed_session_started_at, NULL),
                completed_at = IF(? = 1, completed_at, NULL)
          WHERE id = ?`,
        [
          nextTitle,
          nextTaskType,
          nextDueDate,
          nextDueDate,
          nextSubjectId,
          targetStatus,
          targetStatus,
          preserveCompletedDetails ? 1 : 0,
          preserveCompletedDetails ? 1 : 0,
          id,
        ],
      );
    }

    if (reminders !== undefined) {
      await syncReminderSlots(connection, id, reminders, dueDateChanged);
    } else if (dueDateChanged) {
      await connection.execute(
        `UPDATE assignment_reminders
            SET sent_at = NULL, updated_at = CURRENT_TIMESTAMP
          WHERE assignment_id = ?`,
        [id],
      );
    }

    await connection.commit();
    return await findByIdForUser(id, userId, connection);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function updateForUser(id, title, taskType, dueDate, reminders, subjectId, status, userId, localNow) {
  return applyAssignmentUpdate({
    id,
    userId,
    title,
    taskType,
    dueDate,
    reminders,
    subjectId,
    targetStatus: status,
    localNow,
  });
}

async function changeActivityForUser(id, userId, action, localNow) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const current = await loadLockedAssignment(connection, id, userId);
    if (!current) {
      await connection.rollback();
      return null;
    }

    let targetStatus;
    if (action === "start" && current.status === "pending") {
      targetStatus = "in_progress";
    } else if (action === "pause" && current.status === "in_progress") {
      targetStatus = "pending";
    } else if (action === "complete" && current.status === "in_progress") {
      targetStatus = "completed";
    } else {
      throw createHttpError("This assignment cannot make that activity transition.", 409);
    }

    if (targetStatus === "in_progress" && current.due_date <= localNow) {
      throw createHttpError(
        "This assignment is overdue and cannot be started or resumed. Update its due date first.",
        409,
      );
    }

    if (targetStatus === "in_progress") {
      await connection.execute(
        `UPDATE assignments
            SET status = 'in_progress', started_at = ?,
                completed_session_started_at = NULL, completed_at = NULL
          WHERE id = ? AND status = 'pending'`,
        [localNow, id],
      );
    } else if (action === "pause") {
      await connection.execute(
        `UPDATE assignments
            SET status = 'pending', started_at = NULL,
                completed_session_started_at = NULL, completed_at = NULL
          WHERE id = ? AND status = 'in_progress'`,
        [id],
      );
    } else {
      await connection.execute(
        `UPDATE assignments
            SET status = ?,
                completed_session_started_at = started_at,
                completed_at = ?,
                time_spent_seconds = LEAST(
                  4294967295,
                  time_spent_seconds + IF(
                    started_at IS NULL,
                    0,
                    GREATEST(0, TIMESTAMPDIFF(SECOND, started_at, ?))
                  )
                ),
                started_at = NULL
          WHERE id = ? AND status = 'in_progress'`,
        [targetStatus, localNow, localNow, id],
      );
    }

    await connection.commit();
    return await findByIdForUser(id, userId, connection);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function deleteByIdForUser(id, userId) {
  const [targetDel] = await pool.execute(
    `DELETE assignments
       FROM assignments
       INNER JOIN subjects ON subjects.id = assignments.subject_id
       WHERE assignments.id = ? AND subjects.user_id = ?`,
    [id, userId],
  );
  return targetDel.affectedRows > 0;
}

export {
  findAll,
  findByIdForUser,
  createForUser,
  updateForUser,
  changeActivityForUser,
  deleteByIdForUser,
};
