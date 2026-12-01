'use strict';

// auth: user_roles. The composite FKs on (user_id, scope) and (role_id, scope) make the database
// refuse a school role for a super admin and the reverse (DEC-004).
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      CREATE TABLE user_roles (
        user_id INT UNSIGNED NOT NULL,
        role_id INT UNSIGNED NOT NULL,
        scope ENUM('school','platform') NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (user_id, role_id),
        KEY idx_user_roles_user_id_scope (user_id, scope),
        KEY idx_user_roles_role_id_scope (role_id, scope),
        CONSTRAINT fk_user_roles_user FOREIGN KEY (user_id, scope)
          REFERENCES users (id, scope) ON DELETE CASCADE ON UPDATE RESTRICT,
        CONSTRAINT fk_user_roles_role FOREIGN KEY (role_id, scope)
          REFERENCES roles (id, scope) ON DELETE RESTRICT ON UPDATE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('user_roles');
  },
};
