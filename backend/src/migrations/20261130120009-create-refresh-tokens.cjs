'use strict';

// auth: refresh_tokens (hash only; rotation chain via replaced_by_id; reuse = used_at already set).
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      CREATE TABLE refresh_tokens (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        sign_in_session_id BIGINT UNSIGNED NOT NULL,
        token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
        jti CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
        expires_at DATETIME NOT NULL,
        used_at DATETIME NULL DEFAULT NULL,
        replaced_by_id BIGINT UNSIGNED NULL DEFAULT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_refresh_tokens_token_hash (token_hash),
        UNIQUE KEY uq_refresh_tokens_jti (jti),
        UNIQUE KEY uq_refresh_tokens_replaced_by_id (replaced_by_id),
        KEY idx_refresh_tokens_sign_in_session_id (sign_in_session_id),
        CONSTRAINT fk_refresh_tokens_sign_in_session FOREIGN KEY (sign_in_session_id)
          REFERENCES sign_in_sessions (id) ON DELETE CASCADE ON UPDATE RESTRICT,
        CONSTRAINT fk_refresh_tokens_replaced_by FOREIGN KEY (replaced_by_id)
          REFERENCES refresh_tokens (id) ON DELETE SET NULL ON UPDATE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('refresh_tokens');
  },
};
