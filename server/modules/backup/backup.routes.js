import { Router } from "express";
import pool from "../../config/database.js";
import authorize, { requireAdmin } from "../../middleware/auth.middleware.js";
import { recordAuditEvent } from "../audit/audit.service.js";

// Feature 7: Backup and Restore (Admin only).
// Tables are listed parent-first so restore can insert them in a safe order.
const backupTables = [
  "users",
  "subjects",
  "assignments",
  "assignment_reminders",
  "messenger_user_configs",
  "audit_logs",
];
const backupFormat = "assignment-notifier-backup";
const backupVersion = 1;
const dateTypes = new Set(["DATETIME", "TIMESTAMP", "DATE"]);

// Keep dates as plain "YYYY-MM-DD HH:MM:SS" text so restore needs no timezone conversion.
function dateAsText(field, next) {
  return dateTypes.has(field.type) ? field.string() : next();
}

async function createBackup() {
  const tables = {};
  for (const table of backupTables) {
    const [rows] = await pool.query({ sql: `SELECT * FROM \`${table}\``, typeCast: dateAsText });
    tables[table] = rows;
  }
  return {
    format: backupFormat,
    version: backupVersion,
    createdAt: new Date().toISOString(),
    tables,
  };
}

// Check the uploaded file before touching the database.
function validateBackup(backup) {
  if (!backup || backup.format !== backupFormat || backup.version !== backupVersion) {
    throw new Error("This is not a valid Assignment Notifier backup file.");
  }
  if (!backup.tables || typeof backup.tables !== "object") {
    throw new Error("The backup file has no tables.");
  }
  for (const table of backupTables) {
    if (!Array.isArray(backup.tables[table])) {
      throw new Error(`The backup file is missing the "${table}" table.`);
    }
  }
  const hasAdmin = backup.tables.users.some((user) => user.role === "admin");
  if (!hasAdmin) {
    throw new Error("The backup has no Admin account. Restore was stopped so you are not locked out.");
  }
}

function toSqlValue(value) {
  if (value !== null && typeof value === "object") return JSON.stringify(value);
  return value;
}

async function restoreBackup(backup) {
  validateBackup(backup);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query("SET FOREIGN_KEY_CHECKS = 0");

    // Delete children first, then parents.
    for (const table of [...backupTables].reverse()) {
      await connection.query(`DELETE FROM \`${table}\``);
    }

    for (const table of backupTables) {
      // Only columns that really exist are accepted, so a bad file cannot inject SQL.
      const [columnRows] = await connection.query(`SHOW COLUMNS FROM \`${table}\``);
      const allowed = new Set(columnRows.map((column) => column.Field));
      for (const row of backup.tables[table]) {
        const columns = Object.keys(row);
        if (!columns.length || !columns.every((name) => allowed.has(name))) {
          throw new Error(`The "${table}" table in the backup has unknown columns.`);
        }
        const columnList = columns.map((name) => `\`${name}\``).join(", ");
        const placeholders = columns.map(() => "?").join(", ");
        await connection.execute(
          `INSERT INTO \`${table}\` (${columnList}) VALUES (${placeholders})`,
          columns.map((name) => toSqlValue(row[name])),
        );
      }
    }

    await connection.query("SET FOREIGN_KEY_CHECKS = 1");
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.query("SET FOREIGN_KEY_CHECKS = 1").catch(() => {});
    connection.release();
  }
}

const backupRouter = Router();

backupRouter.get("/", authorize, requireAdmin, async (req, res, next) => {
  try {
    const backup = await createBackup();
    await recordAuditEvent({
      actorUserId: req.user.id,
      action: "backup.created",
      targetType: "database",
      details: Object.fromEntries(backupTables.map((table) => [table, backup.tables[table].length])),
      ipAddress: req.ip,
    });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    res.setHeader("Content-Disposition", `attachment; filename="assignment-notifier-backup-${stamp}.json"`);
    return res.status(200).json(backup);
  } catch (error) {
    return next(error);
  }
});

backupRouter.post("/restore", authorize, requireAdmin, async (req, res, next) => {
  try {
    await restoreBackup(req.body);
    await recordAuditEvent({
      actorUserId: req.user.id,
      action: "backup.restored",
      targetType: "database",
      details: { createdAt: req.body.createdAt },
      ipAddress: req.ip,
    });
    return res.status(200).json({ success: true, message: "Backup restored successfully." });
  } catch (error) {
    // Validation problems are the admin's mistake (400), not a server crash.
    if (/backup/i.test(error.message) || /unknown columns/.test(error.message)) {
      return res.status(400).json({ success: false, message: error.message });
    }
    return next(error);
  }
});

export { validateBackup };
export default backupRouter;