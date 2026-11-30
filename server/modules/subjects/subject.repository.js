/*
 *
 *
 * Responsibility: Execute SQL queries and
 * communicate with the database.
 *
 *
 */
import pool from "../../config/database.js";

async function getAll(userId) {
  const [allSubject] = await pool.execute(
    `SELECT subjects.id, subjects.user_id, subjects.title,
            subjects.instructor, subjects.logo_path
       FROM subjects
      WHERE subjects.user_id = ?
      ORDER BY subjects.created_at DESC, subjects.id DESC
    `,
    [userId],
  );
  return allSubject;
}

async function findById(id) {
  const [subjectSelected] = await pool.query(
    `SELECT * 
      FROM subjects
      WHERE id = ?
      `,
    [id],
  );
  return subjectSelected;
}

async function findByIdForUser(id, userId) {
  const [subjectSelected] = await pool.execute(
    `SELECT id, user_id, title, instructor, logo_path, created_at
       FROM subjects
      WHERE id = ? AND user_id = ?`,
    [id, userId],
  );
  return subjectSelected[0];
}

async function create(user_Id, title, instructor, logoPath = null) {
  const [created] = await pool.query(
    `INSERT INTO subjects (user_id, title, instructor, logo_path)
     VALUES (?, ?, ?, ?)`,
    [user_Id, title, instructor, logoPath],
  );
  return findById(created.insertId);
}

async function updateForUser(id, userId, title, instructor, logoPath = null) {
  const [updated] = await pool.execute(
    `UPDATE subjects
        SET title = ?, instructor = ?, logo_path = COALESCE(?, logo_path)
      WHERE id = ? AND user_id = ?`,
    [title, instructor, logoPath, id, userId],
  );
  return updated.affectedRows > 0;
}

async function deleteForUser(id, userId) {
  const [deleted] = await pool.execute(
    `DELETE FROM subjects WHERE id = ? AND user_id = ?`,
    [id, userId],
  );
  return deleted.affectedRows > 0;
}

export { getAll, findById, findByIdForUser, create, updateForUser, deleteForUser };
