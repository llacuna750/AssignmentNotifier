import mysql from "mysql2/promise";
import dotenv from "dotenv";
dotenv.config();

// 1. Create a reusable connection pool
const pool = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});

// 2.1 Query to create your initial users tables if they don't exist
const initusersTable = `
  CREATE TABLE IF NOT EXISTS users (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    name VARCHAR(255) NOT NULL,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('admin', 'staff') NOT NULL DEFAULT 'staff',
    messenger_psid VARCHAR(191) NULL,
    messenger_page_id VARCHAR(64) NULL,
    messenger_linked_at DATETIME NULL DEFAULT NULL,
    messenger_reminders_enabled TINYINT(1) NOT NULL DEFAULT 0,
    messenger_last_inbound_at DATETIME NULL DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY email_unique(email),
    UNIQUE KEY uq_users_messenger_recipient (messenger_page_id, messenger_psid)
  ) ENGINE=InnoDB;
`;

const createMessengerLinkChallengesTable = `
  CREATE TABLE IF NOT EXISTS messenger_link_challenges (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id INT UNSIGNED NOT NULL,
    code_hash CHAR(64) NOT NULL,
    expires_at DATETIME NOT NULL,
    link_result VARCHAR(32) NULL DEFAULT NULL,
    consumed_at DATETIME NULL DEFAULT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_messenger_link_code_hash (code_hash),
    KEY idx_messenger_link_user_expiry (user_id, expires_at),
    CONSTRAINT fk_messenger_link_challenge_user
      FOREIGN KEY (user_id) REFERENCES users(id)
      ON DELETE CASCADE
      ON UPDATE CASCADE
  ) ENGINE=InnoDB;
`;

const createMessengerUserConfigsTable = `
  CREATE TABLE IF NOT EXISTS messenger_user_configs (
    user_id INT UNSIGNED NOT NULL,
    page_id VARCHAR(64) NOT NULL,
    page_url VARCHAR(2048) NOT NULL,
    graph_api_version VARCHAR(16) NOT NULL DEFAULT 'v27.0',
    app_secret_ciphertext TEXT NOT NULL,
    verify_token_ciphertext TEXT NOT NULL,
    verify_token_hash CHAR(64) NOT NULL,
    page_access_token_ciphertext TEXT NOT NULL,
    last_tested_at DATETIME NULL DEFAULT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id),
    KEY idx_messenger_user_configs_page (page_id),
    KEY idx_messenger_user_configs_verify_hash (verify_token_hash),
    CONSTRAINT fk_messenger_user_config_user
      FOREIGN KEY (user_id) REFERENCES users(id)
      ON DELETE CASCADE
      ON UPDATE CASCADE
  ) ENGINE=InnoDB;
`;

const createLoginLockoutsTable = `
  CREATE TABLE IF NOT EXISTS login_lockouts (
    lock_scope ENUM('account', 'ip') NOT NULL,
    subject_hash CHAR(64) NOT NULL,
    failed_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
    window_started_at DATETIME NOT NULL,
    locked_until DATETIME NULL DEFAULT NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (lock_scope, subject_hash),
    KEY idx_login_lockouts_locked_until (locked_until),
    KEY idx_login_lockouts_updated_at (updated_at)
  ) ENGINE=InnoDB;
`;

const createAuditLogsTable = `
  CREATE TABLE IF NOT EXISTS audit_logs (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    actor_user_id INT UNSIGNED NULL,
    action VARCHAR(80) NOT NULL,
    target_type VARCHAR(80) NOT NULL,
    target_id VARCHAR(80) NULL,
    details_json JSON NOT NULL,
    ip_address VARCHAR(45) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_audit_logs_created_at (created_at),
    KEY idx_audit_logs_actor_created (actor_user_id, created_at),
    CONSTRAINT fk_audit_log_actor
      FOREIGN KEY (actor_user_id) REFERENCES users(id)
      ON DELETE SET NULL
      ON UPDATE CASCADE
  ) ENGINE=InnoDB;
`;

// 2.2 Query to create your initial subjects tables if they don't exist
const initsubjectTable = `
CREATE TABLE IF NOT EXISTS subjects ( 
  id int primary key auto_increment,
  user_id INT UNSIGNED not null,
  title varchar(100) not null,
  instructor varchar(100) not null,
  logo_path varchar(255) default null,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  
    constraint fk_subjects_user
    foreign key (user_id) references users(id)
    on update cascade
    on delete restrict
  ) ENGINE=InnoDB;
  `;
      
// 2.3 Query to create your initial assignment tables if they don't exist
const initassignmentTable = `
    CREATE TABLE IF NOT EXISTS assignments (
      id int primary key auto_increment,
      title varchar(150) not null,
      task_type varchar(80) not null default 'Assignment',
      due_date datetime not null,
      remind_at datetime null default null,
      reminder_sent_at datetime null default null,
      status enum('pending', 'in_progress', 'completed') default 'pending',
      started_at datetime null default null,
      completed_session_started_at datetime null default null,
      completed_at datetime null default null,
      time_spent_seconds int unsigned not null default 0,
      notified_24h_at datetime null default null,
      subject_id int,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      KEY idx_assignments_24h_reminder (status, due_date, notified_24h_at),
  
      constraint fk_assignment_subject
      foreign key(subject_id) 
      references subjects(id)
      on update cascade
      on delete restrict
    ) ENGINE=InnoDB;
  `;

const createAssignmentRemindersTable = `
  CREATE TABLE IF NOT EXISTS assignment_reminders (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    assignment_id INT NOT NULL,
    slot_number TINYINT UNSIGNED NOT NULL,
    remind_at DATETIME NOT NULL,
    sent_at DATETIME NULL DEFAULT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_assignment_reminder_slot (assignment_id, slot_number),
    KEY idx_assignment_reminders_due (sent_at, remind_at, assignment_id),
    CONSTRAINT fk_assignment_reminders_assignment
      FOREIGN KEY (assignment_id) REFERENCES assignments(id)
      ON DELETE CASCADE
      ON UPDATE CASCADE
  ) ENGINE=InnoDB;
`;

// Move reminders created by the earlier single-reminder schema into slot 1 once.
const migrateSingleAssignmentReminders = `
  INSERT IGNORE INTO assignment_reminders (assignment_id, slot_number, remind_at, sent_at)
  SELECT assignments.id, 1, assignments.remind_at, assignments.reminder_sent_at
    FROM assignments
   WHERE assignments.remind_at IS NOT NULL;
`;

const clearMigratedAssignmentReminderColumns = `
  UPDATE assignments
     SET remind_at = NULL, reminder_sent_at = NULL
   WHERE remind_at IS NOT NULL;
`;

async function ensureIndex(tableName, indexName, createIndexSql) {
  const [existingIndexes] = await pool.execute(
    `SELECT 1
       FROM information_schema.statistics
      WHERE table_schema = DATABASE()
        AND table_name = ?
        AND index_name = ?
      LIMIT 1`,
    [tableName, indexName],
  );

  if (!existingIndexes.length) await pool.query(createIndexSql);
}

// Check INFORMATION_SCHEMA before altering a table because MySQL does not
// support MariaDB's `ADD COLUMN IF NOT EXISTS` syntax.
async function ensureColumn(tableName, columnName, definition, afterColumn = null) {
  const [existingColumns] = await pool.execute(
    `SELECT 1
       FROM information_schema.columns
      WHERE table_schema = DATABASE()
        AND table_name = ?
        AND column_name = ?
      LIMIT 1`,
    [tableName, columnName],
  );

  if (existingColumns.length) return;

  const afterClause = afterColumn ? ` AFTER \`${afterColumn}\`` : "";
  try {
    await pool.query(
      `ALTER TABLE \`${tableName}\` ADD COLUMN \`${columnName}\` ${definition}${afterClause}`,
    );
  } catch (error) {
    // Another app instance may have added the column after the metadata check.
    if (error.code !== "ER_DUP_FIELDNAME") throw error;
  }
}

async function migrateMessengerUserFields() {
  await ensureColumn("users", "messenger_psid", "VARCHAR(191) NULL");
  await ensureColumn("users", "messenger_page_id", "VARCHAR(64) NULL");
  await ensureColumn("users", "messenger_linked_at", "DATETIME NULL DEFAULT NULL");
  await ensureColumn("users", "messenger_reminders_enabled", "TINYINT(1) NOT NULL DEFAULT 0");
  await ensureColumn("users", "messenger_last_inbound_at", "DATETIME NULL DEFAULT NULL");
}

async function migrateUserRoles() {
  await ensureColumn("users", "role", "ENUM('admin', 'staff') NOT NULL DEFAULT 'staff'", "password_hash");
  const [columns] = await pool.execute(
    "SELECT column_type, is_nullable, column_default" +
      " FROM information_schema.columns" +
      " WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'role'" +
      " LIMIT 1",
  );
  const roleColumn = columns[0];
  const roleType = String(roleColumn?.column_type || "").replace(/\s+/g, "");
  const roleColumnIsCurrent =
    roleType === "enum('admin','staff')" &&
    roleColumn?.is_nullable === "NO" &&
    String(roleColumn?.column_default || "").toLowerCase() === "staff";
  if (roleColumnIsCurrent) return;

  // Widen first so legacy enum values can be normalized without MySQL rejecting
  // the intermediate role update. Existing Admin accounts stay Admin; other
  // legacy role values become Staff before the current enum is enforced.
  await pool.query("ALTER TABLE users MODIFY COLUMN role VARCHAR(255) NULL DEFAULT NULL");
  await pool.execute(
    "UPDATE users SET role = CASE WHEN LOWER(TRIM(COALESCE(role, ''))) = 'admin' THEN 'admin' ELSE 'staff' END",
  );
  await pool.query(
    "ALTER TABLE users MODIFY COLUMN role ENUM('admin', 'staff') NOT NULL DEFAULT 'staff'",
  );
}

async function migrateLoginLockoutScope() {
  const [columns] = await pool.execute(
    `SELECT column_name
       FROM information_schema.columns
      WHERE table_schema = DATABASE()
        AND table_name = 'login_lockouts'
        AND column_name IN ('scope', 'lock_scope')`,
  );
  const columnNames = new Set(columns.map(({ column_name }) => column_name));

  if (columnNames.has("scope") && !columnNames.has("lock_scope")) {
    await pool.query(
      "ALTER TABLE login_lockouts CHANGE COLUMN scope lock_scope ENUM('account', 'ip') NOT NULL",
    );
  }
}

async function bootstrapAdminFromEnvironment() {
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  if (!email) return;

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [updated] = await connection.execute(
      "UPDATE users SET role = 'admin' WHERE email = ? AND role <> 'admin'",
      [email],
    );
    if (!updated.affectedRows) {
      await connection.commit();
      return;
    }

    const [users] = await connection.execute(
      "SELECT id FROM users WHERE email = ? LIMIT 1",
      [email],
    );
    await connection.execute(
      `INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, details_json)
       VALUES (NULL, 'user.role_bootstrapped', 'user', ?, ?)`,
      [String(users[0].id), JSON.stringify({ role: "admin", source: "BOOTSTRAP_ADMIN_EMAIL" })],
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function migrateAssignmentColumns() {
  await ensureColumn(
    "assignments",
    "completed_session_started_at",
    "DATETIME NULL DEFAULT NULL",
    "started_at",
  );
  await ensureColumn(
    "assignments",
    "completed_at",
    "DATETIME NULL DEFAULT NULL",
    "completed_session_started_at",
  );
  await ensureColumn(
    "assignments",
    "notified_24h_at",
    "DATETIME NULL DEFAULT NULL",
    "completed_at",
  );
  await ensureColumn("assignments", "remind_at", "DATETIME NULL DEFAULT NULL", "due_date");
  await ensureColumn(
    "assignments",
    "reminder_sent_at",
    "DATETIME NULL DEFAULT NULL",
    "remind_at",
  );
}

async function migrateAssignmentTaskType() {
  await ensureColumn(
    "assignments",
    "task_type",
    "VARCHAR(80) NOT NULL DEFAULT 'Assignment'",
    "title",
  );
  await pool.execute(
    "UPDATE assignments SET task_type = 'Assignment' WHERE task_type IS NULL OR TRIM(task_type) = ''",
  );
}


const initializaDatabase = async () => {
  try {
    // Create parent table first (subjects), then child table (assignments)
    await pool.execute(initusersTable);
    await migrateUserRoles();
    await migrateMessengerUserFields();
    await ensureIndex(
      "users",
      "uq_users_messenger_recipient",
      "CREATE UNIQUE INDEX uq_users_messenger_recipient ON users (messenger_page_id, messenger_psid)",
    );
    await pool.execute(initsubjectTable);
    await pool.execute(initassignmentTable);
    await migrateAssignmentColumns();
    await migrateAssignmentTaskType();
    await pool.execute(createAssignmentRemindersTable);
    await pool.execute(migrateSingleAssignmentReminders);
    await pool.execute(clearMigratedAssignmentReminderColumns);
    await ensureIndex(
      "assignments",
      "idx_assignments_24h_reminder",
      "CREATE INDEX idx_assignments_24h_reminder ON assignments (status, due_date, notified_24h_at)",
    );
    await pool.execute(createMessengerLinkChallengesTable);
    await ensureColumn("messenger_link_challenges", "link_result", "VARCHAR(32) NULL DEFAULT NULL");
    await pool.execute(createMessengerUserConfigsTable);
    await pool.execute(createLoginLockoutsTable);
    await migrateLoginLockoutScope();
    await pool.execute(createAuditLogsTable);
    await bootstrapAdminFromEnvironment();

    console.log("✅ Initial database tables checked/created successfully.");
  } catch (error) {
    console.error("❌ Error initializing database tables:", error.message);
    process.exit(1);
  }
};

// 3. Auto-execute the initial table setup
await initializaDatabase();
export default pool;
/*

  {
    try {
      await pool.query("SELECT 1");
      console.log("Database connected!\n");
    } catch (error) {
      console.log("Connection error:", error.message);
    }

    async function showDatabases() {
      const [showDB] = await pool.query(`SHOW DATABASES;`);
      console.log("Databases:");
      for (const [key, val] of Object.entries(showDB)) {
        console.log(`${Number(key) + 1}. ${val.Database}`);
      }
    }
  }
*/
