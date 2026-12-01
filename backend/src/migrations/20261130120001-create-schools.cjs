'use strict';

// auth: schools (docs/modules/auth/db.md). Raw DDL because CHECK constraints, generated columns
// and ASCII hash columns are not expressible through createTable (DEC-004).
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      CREATE TABLE schools (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT,
        slug VARCHAR(63) NOT NULL,
        code VARCHAR(10) NOT NULL,
        name VARCHAR(150) NOT NULL,
        short_name VARCHAR(30) NOT NULL,
        logo_path VARCHAR(255) NULL DEFAULT NULL,
        primary_color CHAR(7) NOT NULL DEFAULT '#1F6FEB',
        portal_description VARCHAR(300) NULL DEFAULT NULL,
        access_note VARCHAR(300) NULL DEFAULT NULL,
        time_zone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
        status ENUM('active','inactive') NOT NULL DEFAULT 'active',
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_schools_slug (slug),
        UNIQUE KEY uq_schools_code (code),
        CONSTRAINT chk_schools_slug_format
          CHECK (REGEXP_LIKE(slug, '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$', 'c')),
        CONSTRAINT chk_schools_slug_reserved CHECK (slug NOT IN ('admin', 'www', 'api')),
        CONSTRAINT chk_schools_code_format CHECK (REGEXP_LIKE(code, '^[A-Z]{2,10}$', 'c')),
        CONSTRAINT chk_schools_primary_color
          CHECK (REGEXP_LIKE(primary_color, '^#[0-9A-F]{6}$', 'c'))
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('schools');
  },
};
