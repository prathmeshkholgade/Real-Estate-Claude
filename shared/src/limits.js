// Numeric limits shared by the Joi schemas and the migrations (VARCHAR lengths, page sizes).
// The migrations keep these numbers as literals (frozen history); the values here must equal them
// (checked against information_schema by AUTH-TC-054).
export const LIMITS = {
  pagination: {
    defaultPage: 1,
    defaultPageSize: 20,
    maxPageSize: 100,
  },
  // auth (docs/modules/auth/db.md, L.*; migration 20261130120000-create-auth-schema.cjs)
  auth: {
    schoolSlugMax: 63, // schools.slug VARCHAR(63)
    schoolCodeMax: 10, // schools.code VARCHAR(10)
    schoolNameMax: 150, // schools.name VARCHAR(150)
    schoolShortNameMax: 30, // schools.short_name VARCHAR(30)
    portalDescriptionMax: 300, // schools.portal_description VARCHAR(300)
    accessNoteMax: 300, // schools.access_note VARCHAR(300)
    timeZoneMax: 64, // schools.time_zone VARCHAR(64)
    sessionNameMax: 20, // academic_sessions.name VARCHAR(20)
    fullNameMax: 100, // users.full_name VARCHAR(100)
    emailMax: 254, // users.email VARCHAR(254)
    staffIdMax: 20, // users.staff_id VARCHAR(20)
    mobileMax: 16, // users.mobile VARCHAR(16) (E.164)
    passwordMin: 8, // AUTH-BR-07
    passwordMax: 72, // AUTH-BR-07; bcrypt reads at most 72 bytes
    roleCodeMax: 40, // roles.code VARCHAR(40)
    roleNameMax: 60, // roles.name VARCHAR(60)
    permissionCodeMax: 60, // permissions.code VARCHAR(60)
    challengeTokenLength: 64, // 32 random bytes, hex; login_challenges.token_hash holds its hash
    resetTokenLength: 64, // 32 random bytes, hex; password_reset_tokens.token_hash holds its hash
    twoStepCodeLength: 6, // AUTH-BR-14
  },
  // students (docs/modules/students/db.md, L.*; migrations 202612031600*). Names, mobile and email
  // use the auth limits. Checked against information_schema by STU-TC-084.
  students: {
    occupationMax: 100, // parents.occupation VARCHAR(100)
    addressMax: 300, // parents.address VARCHAR(300)
    previousSchoolMax: 150, // students.previous_school VARCHAR(150)
    newSchoolMax: 150, // student_transfers.new_school VARCHAR(150)
    medicalNoteMax: 1000, // students.medical_note VARCHAR(1000)
    fileNameMax: 255, // student_documents.file_name, student_imports.file_name VARCHAR(255)
    sectionCapacityMin: 1, // STU-BR-07, chk_sections_capacity
    sectionCapacityMax: 60,
    sectionCapacityDefault: 40, // sections.capacity DEFAULT
    documentMaxBytes: 5 * 1024 * 1024, // STU-BR-50, chk_student_documents_size
    reportCardYearMin: 1990, // STU-BR-92, chk_student_documents_report_card_year_range
    reportCardYearMax: 2100,
    importMaxRows: 2000, // STU-BR-32, chk_student_imports_rows
    importMaxBytes: 5 * 1024 * 1024, // STU-BR-32; the CSV itself, no column
    listPageSize: 25, // STU-BR-55
    searchMax: 100, // technical, like the three below
    parentSearchMin: 3,
    parentSearchResults: 10,
    confirmedMatchesMax: 100,
    draftGuardiansMax: 20, // technical: no rule limits the guardians, this only limits one request
  },
};
