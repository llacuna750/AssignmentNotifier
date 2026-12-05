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
    role ENUM('admin', 'user') NOT NULL DEFAULT 'user',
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


const initializaDatabase = async () => {
  try {
    // Create parent table first (subjects), then child table (assignments)
    await pool.execute(initusersTable);
    await migrateMessengerUserFields();
    await ensureIndex(
      "users",
      "uq_users_messenger_recipient",
      "CREATE UNIQUE INDEX uq_users_messenger_recipient ON users (messenger_page_id, messenger_psid)",
    );
    await pool.execute(initsubjectTable);
    await pool.execute(initassignmentTable);
    await migrateAssignmentColumns();
    await pool.execute(createAssignmentRemindersTable);
    await pool.execute(migrateSingleAssignmentReminders);
    await pool.execute(clearMigratedAssignmentReminderColumns);
    await ensureIndex(
      "assignments",
      "idx_assignments_24h_reminder",
      "CREATE INDEX idx_assignments_24h_reminder ON assignments (status, due_date, notified_24h_at)",
    );
    await pool.execute(createMessengerLinkChallengesTable);
    await pool.execute(createMessengerUserConfigsTable);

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
