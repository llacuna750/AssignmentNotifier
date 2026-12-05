/*
 * Responsibility: Receive HTTP requests,
 * communicate with the service, and return HTTP responses.
 */

import pool from "../../config/database.js";

async function findAll() {
  const [allUsers] = await pool.execute(
    `SELECT id, name, email, role, created_at FROM users`,
  );
  return allUsers;
}

async function findByEmail(email) {
  const [userSelected] = await pool.execute(
    `SELECT * 
      FROM users
      WHERE email = ?
      `,
    [email],
  );
  return userSelected[0];
}

async function findById(id) {
  const [userSelected] = await pool.execute(
    `SELECT id, name, email, role, created_at 
      FROM users
      WHERE id = ?
      `,
    [id],
  );
  return userSelected[0];
}

async function findPasswordHashById(id) {
  const [userSelected] = await pool.execute(
    "SELECT id, password_hash FROM users WHERE id = ?",
    [id],
  );
  return userSelected[0];
}

async function updatePasswordHash(id, passwordHash) {
  const [updated] = await pool.execute(
    "UPDATE users SET password_hash = ? WHERE id = ?",
    [passwordHash, id],
  );
  return updated.affectedRows > 0;
}

async function create(userData) {
  const { name, email, password_hash } = userData;

  const [result] = await pool.execute(
    `INSERT INTO users (name, email, password_hash, role)
    VALUES (?, ?, ?, 'staff')`,
    [name, email, password_hash],
  );

  return result.insertId;
}

async function updateRole(id, role) {
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();
    const [targetRows] = await connection.execute(
      "SELECT id, name, email, role, created_at FROM users WHERE id = ? FOR UPDATE",
      [id],
    );
    const target = targetRows[0];
    if (!target) {
      await connection.rollback();
      return null;
    }

    if (target.role === "admin" && role !== "admin") {
      const [admins] = await connection.execute(
        "SELECT id FROM users WHERE role = 'admin' FOR UPDATE",
      );
      if (admins.length <= 1) {
        await connection.rollback();
        return { lastAdmin: true, user: target };
      }
    }

    await connection.execute("UPDATE users SET role = ? WHERE id = ?", [role, id]);
    await connection.commit();
    return { lastAdmin: false, user: { ...target, role } };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export default {
  findAll,
  findByEmail,
  findById,
  findPasswordHashById,
  updatePasswordHash,
  create,
  updateRole,
};
