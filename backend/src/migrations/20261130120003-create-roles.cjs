'use strict';

// auth: roles. Global system roles now; a nullable school_id for custom roles comes later (DEC-004).
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      CREATE TABLE roles (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT,
        code VARCHAR(40) NOT NULL,
        name VARCHAR(60) NOT NULL,
        scope ENUM('school','platform') NOT NULL DEFAULT 'school',
        is_staff_role TINYINT(1) NOT NULL DEFAULT 0,
        requires_two_step TINYINT(1) NOT NULL DEFAULT 0,
        is_system TINYINT(1) NOT NULL DEFAULT 1,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_roles_code (code),
        UNIQUE KEY uq_roles_id_scope (id, scope),
        CONSTRAINT chk_roles_code_format CHECK (REGEXP_LIKE(code, '^[a-z][a-z0-9_]{1,39}$', 'c')),
        CONSTRAINT chk_roles_platform_not_staff CHECK (scope = 'school' OR is_staff_role = 0)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('roles');
  },
};
