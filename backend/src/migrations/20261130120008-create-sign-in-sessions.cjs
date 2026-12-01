'use strict';

// auth: sign_in_sessions (one login on one device; parent of the refresh token chain).
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      CREATE TABLE sign_in_sessions (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        user_id INT UNSIGNED NOT NULL,
        keep_logged_in TINYINT(1) NOT NULL DEFAULT 0,
        expires_at DATETIME NOT NULL,
        last_used_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        ip_address VARCHAR(45) NOT NULL,
        user_agent VARCHAR(512) NULL DEFAULT NULL,
        revoked_at DATETIME NULL DEFAULT NULL,
        revoke_reason ENUM('logout','refresh_token_reused','password_reset','password_changed',
          'account_disabled','roles_removed','admin_revoked') NULL DEFAULT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_sign_in_sessions_user_id_revoked_at (user_id, revoked_at),
        KEY idx_sign_in_sessions_expires_at (expires_at),
        CONSTRAINT fk_sign_in_sessions_user FOREIGN KEY (user_id)
          REFERENCES users (id) ON DELETE CASCADE ON UPDATE RESTRICT,
        CONSTRAINT chk_sign_in_sessions_expiry CHECK (expires_at > created_at),
        CONSTRAINT chk_sign_in_sessions_revoked
          CHECK ((revoked_at IS NULL) = (revoke_reason IS NULL))
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('sign_in_sessions');
  },
};
