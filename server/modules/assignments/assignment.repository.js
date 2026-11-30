/**
* 
* 
* ? Responsibility: Receive HTTP requests,
* ? communicate with the service, and return HTTP responses.
* 
* 
*/
import pool from "../../config/database.js";

async function findAll(userId) {
  const [allAssignment] = await pool.execute(
    `SELECT assignments.id, assignments.title,
            DATE_FORMAT(assignments.due_date, '%Y-%m-%d %H:%i:%s') AS due_date,
            assignments.status, assignments.subject_id, assignments.created_at
       FROM assignments
       INNER JOIN subjects ON subjects.id = assignments.subject_id
       WHERE subjects.user_id = ?
       ORDER BY assignments.due_date ASC`,
    [userId],
  );
  return allAssignment;
}

async function findByIdForUser(id, userId) {
  const [assignmentSelected] = await pool.execute(
    `SELECT assignments.id, assignments.title,
            DATE_FORMAT(assignments.due_date, '%Y-%m-%d %H:%i:%s') AS due_date,
            assignments.status, assignments.subject_id, assignments.created_at
       FROM assignments
       INNER JOIN subjects ON subjects.id = assignments.subject_id
       WHERE assignments.id = ? AND subjects.user_id = ?`,
    [id, userId],
  );
  return assignmentSelected[0];
}

async function createForUser(title, dueDate, subjectId, userId) {
  const [created] = await pool.execute(
    `INSERT INTO assignments (title, due_date, subject_id)
     SELECT ?, ?, subjects.id
       FROM subjects
       WHERE subjects.id = ? AND subjects.user_id = ?`,
    [title, dueDate, subjectId, userId],
  );
  if (created.affectedRows === 0) return null;

  return findByIdForUser(created.insertId, userId);
}

async function updateForUser(id, title, dueDate, subjectId, status, userId) {
  await pool.execute(
    `UPDATE assignments
       INNER JOIN subjects AS assignment_owner
         ON assignment_owner.id = assignments.subject_id
        AND assignment_owner.user_id = ?
       INNER JOIN subjects AS target_subject
         ON target_subject.id = ?
        AND target_subject.user_id = ?
        SET assignments.title = ?,
            assignments.due_date = ?,
            assignments.subject_id = target_subject.id,
            assignments.status = ?
      WHERE assignments.id = ?`,
    [userId, subjectId, userId, title, dueDate, status, id],
  );

  const updatedAssignment = await findByIdForUser(id, userId);
  if (!updatedAssignment || String(updatedAssignment.subject_id) !== String(subjectId)) {
    return null;
  }

  return updatedAssignment;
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
  deleteByIdForUser,
};
