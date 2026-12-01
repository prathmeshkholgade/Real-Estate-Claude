'use strict';

// auth reference data for every environment: the 9 system roles, the module-based permissions and
// the default role -> permission matrix (docs/modules/auth/db.md "Seed data", approved 2026-11-30).
// Idempotent: re-running updates names and flags and adds missing links; it never removes links.

const ROLES = [
  // code, name, scope, is_staff_role, requires_two_step
  ['super_admin', 'Super admin', 'platform', 0, 1],
  ['principal', 'Principal', 'school', 1, 1],
  ['school_admin', 'School admin', 'school', 1, 1],
  ['office_staff', 'Office staff', 'school', 1, 0],
  ['admissions_officer', 'Admissions officer', 'school', 1, 0],
  ['accountant', 'Accountant', 'school', 1, 0],
  ['teacher', 'Teacher', 'school', 1, 0],
  ['parent', 'Parent', 'school', 0, 0],
  ['student', 'Student', 'school', 0, 0],
];

const PERMISSIONS = [
  ['schools.view', 'Platform: list and open schools'],
  ['schools.manage', 'Platform: create schools, edit branding, set active or inactive'],
  ['users.view', 'List and open accounts of own school'],
  ['users.create', 'Create an account and send its invitation'],
  ['users.edit', 'Change name, email, staff ID and mobile of an account'],
  ['users.disable', 'Disable and re-enable an account'],
  ['users.assign_roles', 'Give and remove roles'],
  ['roles.view', 'See roles and their permissions'],
  ['roles.manage', 'Create and edit custom roles'],
  ['students.view', 'List and open students'],
  ['students.create', 'Register a student'],
  ['students.edit', 'Edit student details'],
  ['students.import', 'Import students from a file'],
  ['students.manage_documents', 'Upload, replace and delete student documents'],
  ['students.allocate_class', 'Change class, section and roll number'],
  ['students.promote', 'Promote or hold back students between academic sessions'],
  ['students.transfer', 'Transfer a student out and issue the transfer certificate'],
  ['parents.view', 'List and open parents, including contact details'],
  ['parents.create', 'Add a parent and link them to a student'],
  ['parents.edit', 'Edit parent details and the guardian link'],
  ['parents.unlink', 'Unlink a parent from a student'],
  ['parents.invite', 'Send or resend the parent app invitation'],
];

const ALL_SCHOOL_PERMISSIONS = PERMISSIONS.map(([code]) => code).filter(
  (code) => !code.startsWith('schools.'),
);

// Office staff and accountant get nothing yet (developer, 2026-11-30); parent and student have no
// web permissions. Teachers' "own classes only" is enforced in services, not here.
const MATRIX = {
  super_admin: ['schools.view', 'schools.manage'],
  principal: ALL_SCHOOL_PERMISSIONS,
  school_admin: ALL_SCHOOL_PERMISSIONS,
  admissions_officer: [
    'students.view',
    'students.create',
    'students.import',
    'students.manage_documents',
    'parents.view',
    'parents.create',
  ],
  teacher: ['students.view', 'parents.view'],
  office_staff: [],
  accountant: [],
  parent: [],
  student: [],
};

module.exports = {
  ROLES,
  PERMISSIONS,
  MATRIX,

  async up(queryInterface) {
    const q = queryInterface.sequelize;
    await q.transaction(async (transaction) => {
      for (const [code, name, scope, isStaff, twoStep] of ROLES) {
        await q.query(
          `INSERT INTO roles (code, name, scope, is_staff_role, requires_two_step, is_system)
           VALUES (?, ?, ?, ?, ?, 1)
           ON DUPLICATE KEY UPDATE name = VALUES(name), scope = VALUES(scope),
             is_staff_role = VALUES(is_staff_role), requires_two_step = VALUES(requires_two_step),
             is_system = 1`,
          { replacements: [code, name, scope, isStaff, twoStep], transaction },
        );
      }
      for (const [code, description] of PERMISSIONS) {
        await q.query(
          `INSERT INTO permissions (code, description) VALUES (?, ?)
           ON DUPLICATE KEY UPDATE description = VALUES(description)`,
          { replacements: [code, description], transaction },
        );
      }
      for (const [roleCode, permissionCodes] of Object.entries(MATRIX)) {
        if (!permissionCodes.length) continue;
        await q.query(
          `INSERT IGNORE INTO role_permissions (role_id, permission_id)
           SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN (?)
           WHERE r.code = ?`,
          { replacements: [permissionCodes, roleCode], transaction },
        );
        // A misspelled code would silently grant nothing: check every link exists.
        const [[{ granted }]] = await q.query(
          `SELECT COUNT(*) AS granted FROM role_permissions rp
           JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
           WHERE r.code = ? AND p.code IN (?)`,
          { replacements: [roleCode, permissionCodes], transaction },
        );
        if (Number(granted) !== permissionCodes.length) {
          throw new Error(`auth seed: role ${roleCode} got ${granted}/${permissionCodes.length}`);
        }
      }
    });
  },

  // Removes only the seeded rows. Fails (FK RESTRICT) while an account still holds a seeded role.
  async down(queryInterface) {
    const q = queryInterface.sequelize;
    await q.transaction(async (transaction) => {
      await q.query('DELETE FROM permissions WHERE code IN (?)', {
        replacements: [PERMISSIONS.map(([code]) => code)],
        transaction,
      });
      await q.query('DELETE FROM roles WHERE code IN (?)', {
        replacements: [ROLES.map(([code]) => code)],
        transaction,
      });
    });
  },
};
