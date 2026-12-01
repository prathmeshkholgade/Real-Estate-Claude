'use strict';

// auth: permissions, named <module>.<action>; module is a stored generated column.
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      CREATE TABLE permissions (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT,
        code VARCHAR(60) NOT NULL,
        module VARCHAR(30) GENERATED ALWAYS AS (SUBSTRING_INDEX(code, '.', 1)) STORED NOT NULL,
        description VARCHAR(150) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_permissions_code (code),
        KEY idx_permissions_module (module),
        CONSTRAINT chk_permissions_code_format
          CHECK (REGEXP_LIKE(code, '^[a-z][a-z_]{1,29}[.][a-z][a-z_]{1,28}$', 'c'))
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('permissions');
  },
};
