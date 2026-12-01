'use strict';

// auth: auth_events (security log, append-only, kept 1 year; never secrets). New event types are
// appended at the end of the ENUM by later migrations.
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      CREATE TABLE auth_events (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        event_type ENUM('login_succeeded','login_failed','login_refused_locked',
          'login_refused_disabled','login_refused_not_staff','login_refused_no_mobile',
          'account_locked','two_step_code_sent','two_step_code_resent','two_step_code_wrong',
          'two_step_passed','two_step_attempt_ended','logout','refresh_token_reused',
          'password_reset_requested','password_reset_limited','password_reset_completed',
          'invitation_sent','invitation_accepted') NOT NULL,
        user_id INT UNSIGNED NULL DEFAULT NULL,
        school_id INT UNSIGNED NULL DEFAULT NULL,
        reason VARCHAR(40) NULL DEFAULT NULL,
        ip_address VARCHAR(45) NOT NULL,
        user_agent VARCHAR(512) NULL DEFAULT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_auth_events_user_id_created_at (user_id, created_at),
        KEY idx_auth_events_school_id_created_at (school_id, created_at),
        KEY idx_auth_events_created_at (created_at),
        CONSTRAINT fk_auth_events_user FOREIGN KEY (user_id)
          REFERENCES users (id) ON DELETE SET NULL ON UPDATE RESTRICT,
        CONSTRAINT fk_auth_events_school FOREIGN KEY (school_id)
          REFERENCES schools (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT chk_auth_events_reason_format CHECK (REGEXP_LIKE(reason, '^[a-z_]+$', 'c'))
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('auth_events');
  },
};
