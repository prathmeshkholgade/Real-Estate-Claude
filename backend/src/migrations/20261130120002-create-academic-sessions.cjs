'use strict';

// auth: academic_sessions. current_school_id is a stored generated column with a UNIQUE index,
// so each school has at most one current session (DEC-004).
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      CREATE TABLE academic_sessions (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT,
        school_id INT UNSIGNED NOT NULL,
        name VARCHAR(20) NOT NULL,
        starts_on DATE NOT NULL,
        ends_on DATE NOT NULL,
        is_current TINYINT(1) NOT NULL DEFAULT 0,
        current_school_id INT UNSIGNED
          GENERATED ALWAYS AS (IF(is_current, school_id, NULL)) STORED,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_academic_sessions_school_id_name (school_id, name),
        UNIQUE KEY uq_academic_sessions_current_school_id (current_school_id),
        CONSTRAINT fk_academic_sessions_school FOREIGN KEY (school_id)
          REFERENCES schools (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT chk_academic_sessions_dates CHECK (ends_on > starts_on)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('academic_sessions');
  },
};
