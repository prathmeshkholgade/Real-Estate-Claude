'use strict';

// auth: login_challenges (one two-step attempt; holds only the latest code's HMAC).
// pending_user_id + UNIQUE: at most one pending attempt per account, even under concurrent logins
// (the service supersedes the old one before inserting the new one, in one transaction).
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      CREATE TABLE login_challenges (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT,
        user_id INT UNSIGNED NOT NULL,
        token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
        code_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
        code_sent_at DATETIME NOT NULL,
        code_expires_at DATETIME NOT NULL,
        wrong_code_count TINYINT UNSIGNED NOT NULL DEFAULT 0,
        resend_count TINYINT UNSIGNED NOT NULL DEFAULT 0,
        keep_logged_in TINYINT(1) NOT NULL DEFAULT 0,
        expires_at DATETIME NOT NULL,
        status ENUM('pending','passed','failed','expired','superseded') NOT NULL DEFAULT 'pending',
        ended_at DATETIME NULL DEFAULT NULL,
        pending_user_id INT UNSIGNED
          GENERATED ALWAYS AS (IF(status = 'pending', user_id, NULL)) VIRTUAL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_login_challenges_token_hash (token_hash),
        UNIQUE KEY uq_login_challenges_pending_user_id (pending_user_id),
        KEY idx_login_challenges_user_id_status (user_id, status),
        KEY idx_login_challenges_expires_at (expires_at),
        CONSTRAINT fk_login_challenges_user FOREIGN KEY (user_id)
          REFERENCES users (id) ON DELETE CASCADE ON UPDATE RESTRICT,
        CONSTRAINT chk_login_challenges_code_expiry CHECK (code_expires_at > code_sent_at),
        CONSTRAINT chk_login_challenges_wrong_codes CHECK (wrong_code_count <= 3),
        CONSTRAINT chk_login_challenges_resends CHECK (resend_count <= 5),
        CONSTRAINT chk_login_challenges_expiry CHECK (expires_at > created_at),
        CONSTRAINT chk_login_challenges_ended CHECK ((status = 'pending') = (ended_at IS NULL))
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('login_challenges');
  },
};
