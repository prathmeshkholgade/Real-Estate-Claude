'use strict';

// auth: password_reset_tokens. One table for both emailed links: a password reset ("reset") and
// the first-password set-up link of a new account ("invitation", DB-Q-07). Hash only.
// pending_user_id + UNIQUE: at most one live link per account, whatever its purpose (a new link
// supersedes the old one). requested_by_user_id: the admin who sent an invitation (NULL for a
// self-service reset).
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      CREATE TABLE password_reset_tokens (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT,
        user_id INT UNSIGNED NOT NULL,
        purpose ENUM('reset','invitation') NOT NULL DEFAULT 'reset',
        token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
        expires_at DATETIME NOT NULL,
        status ENUM('pending','used','superseded') NOT NULL DEFAULT 'pending',
        ended_at DATETIME NULL DEFAULT NULL,
        requested_ip VARCHAR(45) NOT NULL,
        requested_by_user_id INT UNSIGNED NULL DEFAULT NULL,
        pending_user_id INT UNSIGNED
          GENERATED ALWAYS AS (IF(status = 'pending', user_id, NULL)) VIRTUAL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_password_reset_tokens_token_hash (token_hash),
        UNIQUE KEY uq_password_reset_tokens_pending_user_id (pending_user_id),
        KEY idx_password_reset_tokens_user_id_created_at (user_id, created_at),
        KEY idx_password_reset_tokens_requested_by_user_id (requested_by_user_id),
        KEY idx_password_reset_tokens_expires_at (expires_at),
        CONSTRAINT fk_password_reset_tokens_user FOREIGN KEY (user_id)
          REFERENCES users (id) ON DELETE CASCADE ON UPDATE RESTRICT,
        CONSTRAINT fk_password_reset_tokens_requested_by FOREIGN KEY (requested_by_user_id)
          REFERENCES users (id) ON DELETE SET NULL ON UPDATE RESTRICT,
        CONSTRAINT chk_password_reset_tokens_expiry CHECK (expires_at > created_at),
        CONSTRAINT chk_password_reset_tokens_ended
          CHECK ((status = 'pending') = (ended_at IS NULL))
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('password_reset_tokens');
  },
};
