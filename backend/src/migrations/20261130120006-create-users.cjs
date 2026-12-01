'use strict';

// auth: users (every account, DEC-003). school_key = IFNULL(school_id, 0) makes the per-school
// unique keys also hold for super admins (school_id NULL); scope is the target of the user_roles
// composite FK (DEC-004). Models never write the generated columns.
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      CREATE TABLE users (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT,
        school_id INT UNSIGNED NULL DEFAULT NULL,
        school_key INT UNSIGNED GENERATED ALWAYS AS (IFNULL(school_id, 0)) STORED NOT NULL,
        scope ENUM('school','platform')
          GENERATED ALWAYS AS (IF(school_id IS NULL, 'platform', 'school')) STORED NOT NULL,
        full_name VARCHAR(100) NOT NULL,
        email VARCHAR(254) NULL DEFAULT NULL,
        staff_id VARCHAR(20) NULL DEFAULT NULL,
        mobile VARCHAR(16) NULL DEFAULT NULL,
        password_hash CHAR(60) CHARACTER SET ascii COLLATE ascii_bin NULL DEFAULT NULL,
        status ENUM('active','disabled') NOT NULL DEFAULT 'active',
        failed_login_count TINYINT UNSIGNED NOT NULL DEFAULT 0,
        locked_until DATETIME NULL DEFAULT NULL,
        last_login_at DATETIME NULL DEFAULT NULL,
        password_changed_at DATETIME NULL DEFAULT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_users_school_key_email (school_key, email),
        UNIQUE KEY uq_users_school_key_staff_id (school_key, staff_id),
        UNIQUE KEY uq_users_school_key_mobile (school_key, mobile),
        UNIQUE KEY uq_users_id_scope (id, scope),
        KEY idx_users_school_id_status (school_id, status),
        CONSTRAINT fk_users_school FOREIGN KEY (school_id)
          REFERENCES schools (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT chk_users_email_lower
          CHECK (email COLLATE utf8mb4_bin = LOWER(email) COLLATE utf8mb4_bin),
        CONSTRAINT chk_users_email_ascii CHECK (CHAR_LENGTH(email) = LENGTH(email)),
        CONSTRAINT chk_users_staff_id_format
          CHECK (REGEXP_LIKE(staff_id, '^[A-Z0-9-]{1,20}$', 'c')),
        CONSTRAINT chk_users_staff_id_school CHECK (staff_id IS NULL OR school_id IS NOT NULL),
        CONSTRAINT chk_users_mobile_format CHECK (REGEXP_LIKE(mobile, '^[+]91[6-9][0-9]{9}$')),
        CONSTRAINT chk_users_platform_identity
          CHECK (school_id IS NOT NULL OR (email IS NOT NULL AND mobile IS NOT NULL)),
        CONSTRAINT chk_users_has_identifier
          CHECK (email IS NOT NULL OR staff_id IS NOT NULL OR mobile IS NOT NULL)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
    // Strict school isolation: an account never moves to another school (or between a school and
    // the platform). Dropped together with the table in down().
    await queryInterface.sequelize.query(`
      CREATE TRIGGER trg_users_school_id_immutable BEFORE UPDATE ON users
      FOR EACH ROW
      BEGIN
        IF NOT (OLD.school_id <=> NEW.school_id) THEN
          SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'trg_users_school_id_immutable: an account cannot change school';
        END IF;
      END
    `);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('users');
  },
};
