// students constants shared by the backend and the frontend. The ENUM lists must equal the database
// ENUMs of the students migrations, in the same order (backend/src/migrations/202612031600*.cjs,
// checked by AUTH-TC-052 and STU-TC-081). Source: docs/modules/students/db.md and README.md. The
// labels that people see are not here: they belong to the messages and screens.

const list = (...values) => Object.freeze(values);

// grades.level, in school order: MySQL sorts an ENUM by position (STU-BR-06)
export const GRADE_LEVELS = list(
  'nursery',
  'kg1',
  'kg2',
  'grade_1',
  'grade_2',
  'grade_3',
  'grade_4',
  'grade_5',
  'grade_6',
  'grade_7',
  'grade_8',
  'grade_9',
  'grade_10',
  'grade_11',
  'grade_12',
);

// students.*, student_drafts.* (STU-BR-56)
export const GENDERS = list('male', 'female', 'other');
export const BLOOD_GROUPS = list('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-');
export const MOTHER_TONGUES = list(
  'assamese',
  'bengali',
  'bodo',
  'dogri',
  'gujarati',
  'hindi',
  'kannada',
  'kashmiri',
  'konkani',
  'maithili',
  'malayalam',
  'manipuri',
  'marathi',
  'nepali',
  'odia',
  'punjabi',
  'sanskrit',
  'santali',
  'sindhi',
  'tamil',
  'telugu',
  'urdu',
  'english',
  'other',
);
export const RELIGIONS = list('hindu', 'muslim', 'christian', 'sikh', 'buddhist', 'jain', 'other');

// student_guardians.relationship, student_draft_guardians.relationship (STU-BR-29)
export const RELATIONSHIPS = list('mother', 'father', 'guardian', 'grandmother', 'grandfather');

// student_transfers.reason (STU-BR-44)
export const TRANSFER_REASONS = list('family_relocating', 'change_of_school', 'other');

// student_documents.document_type and .file_type (STU-BR-49, STU-BR-50)
export const DOCUMENT_TYPES = list(
  'birth_certificate',
  'transfer_certificate',
  'photo',
  'report_card',
  'medical_fitness_certificate',
);
export const DOCUMENT_FILE_TYPES = list('pdf', 'jpg', 'png');

// student_imports.status (STU-BR-38 to 41)
export const STUDENT_IMPORT_STATUSES = list(
  'checking',
  'checked',
  'importing',
  'finished',
  'failed',
);

// school_counters.counter (STU-BR-18, STU-BR-46)
export const SCHOOL_COUNTERS = list('admission', 'transfer_certificate');
