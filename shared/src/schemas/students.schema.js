// Request schemas of the students module, part 1 (list, registration with drafts, profile, documents).
// API contract: docs/modules/students/README.md, "Interfaces". The registration is one flat object, so
// the step forms, error.fields and a draft all use the same field paths.
//
// Schemas with a date of birth need the context { today }, the school's date (validateWith, useForm).
import { Joi } from '../validation/joi.js';
import { LIMITS } from '../limits.js';
import { commonMessages } from '../messages/common.messages.js';
import { studentMessages as m } from '../messages/students.messages.js';
import { paginationQuerySchema, idParamSchema } from './common.schema.js';
import { optionalField, optionalText, parentFields, personName } from './parentFields.schema.js';
import { isRealDate } from '../text/dates.js';
import { NATIONALITY_CODES } from '../constants/nationalities.js';
import {
  BLOOD_GROUPS,
  DOCUMENT_TYPES,
  DUPLICATE_TYPES,
  GENDERS,
  MOTHER_TONGUES,
  SORT_DIRECTIONS,
  STUDENT_LIST_SORTS,
  STUDENT_LIST_STATUSES,
} from '../constants/students.js';

const L = LIMITS.students;
const OLDEST_DATE = '1900-01-01'; // technical: a year typed wrong, such as 0201, is not a real date here

// ---------- building blocks ----------

const numberMessages = (message) => ({
  'number.base': message,
  'number.integer': message,
  'number.positive': message,
  'number.min': message,
  'number.max': message,
  'number.unsafe': message,
  'number.infinity': message,
  'any.required': message,
});

// An empty select is "nothing chosen", not a wrong value.
const finish = (rule, { optional = false }) =>
  optional ? optionalField(rule) : rule.empty(Joi.valid('', null)).required();

/** The id of a chosen row. */
const idOf = (message, options = {}) =>
  finish(Joi.number().integer().positive().messages(numberMessages(message)), options);

const oneOf = (values, message, options = {}) =>
  finish(
    Joi.string()
      .valid(...values)
      .messages({ 'any.only': message, 'string.base': message, 'any.required': message }),
    options,
  );

const dateOfBirth = (options = {}) =>
  finish(
    Joi.string()
      .trim()
      .custom((value, helpers) => {
        const { today } = helpers.prefs.context ?? {};
        if (!today) throw new TypeError('context.today is missing');
        if (!isRealDate(value) || value < OLDEST_DATE) return helpers.error('date.invalid');
        return value < today ? value : helpers.error('date.past');
      })
      .messages({
        'string.base': m.dateOfBirth.invalid,
        'date.invalid': m.dateOfBirth.invalid,
        'date.past': m.dateOfBirth.past,
        'any.required': m.dateOfBirth.required,
      }),
    options,
  );

// Values the screens send by themselves, never typed by a person.
const technicalMessages = {
  'any.only': commonMessages.invalidValue,
  'any.required': commonMessages.invalidValue,
  'string.base': commonMessages.invalidValue,
  'string.empty': commonMessages.invalidValue,
  'object.base': commonMessages.invalidValue,
  'array.base': commonMessages.invalidValue,
  'array.min': commonMessages.invalidValue,
  'array.max': commonMessages.invalidValue,
  'array.unique': commonMessages.invalidValue,
  'array.sparse': commonMessages.invalidValue,
};
const technicalChoice = (values) =>
  Joi.string()
    .valid(...values)
    .messages(technicalMessages);
const technicalId = (options) => idOf(commonMessages.id.invalid, options);
const technicalIds = () =>
  Joi.array()
    // Not technicalId(): a required item would make Joi refuse the empty list.
    .items(Joi.number().integer().positive().messages(numberMessages(commonMessages.id.invalid)))
    .max(LIMITS.pagination.maxPageSize)
    .unique()
    .messages(technicalMessages);

// A field that may not be given in this case.
const notAllowedHere = Joi.any()
  .empty('')
  .valid(null)
  .default(null)
  .messages({ 'any.only': commonMessages.unknownField });

// The version of the draft that the page has read (STU-BR-72, 73)
const version = Joi.number()
  .integer()
  .min(1)
  .required()
  .messages(numberMessages(m.version.invalid));

// ---------- registration ----------

const detailsKeys = ({ optional }) => ({
  fullName: personName(m.fullName), // a draft needs it too (STU-BR-11)
  dateOfBirth: dateOfBirth({ optional }),
  gender: oneOf(GENDERS, m.gender.required, { optional }),
  bloodGroup: oneOf(BLOOD_GROUPS, m.bloodGroup.invalid, { optional: true }),
  nationality: oneOf(NATIONALITY_CODES, m.nationality.required, { optional }),
  motherTongue: oneOf(MOTHER_TONGUES, m.motherTongue.invalid, { optional: true }),
  previousSchool: optionalText(L.previousSchoolMax, m.previousSchool.max),
});

// The details of a chosen parent are always read from the parent, never sent.
const whenChosen = (then, otherwise) =>
  Joi.when('parentId', { is: Joi.number().required(), then, otherwise });
const typed = (rule) => whenChosen(notAllowedHere, rule);

/**
 * One guardian: typed in, or an existing parent (`parentId`). The first one is the primary contact, who
 * needs a mobile and an address (STU-BR-13, 22, 24). For a chosen first guardian the address is sent
 * only when the parent has none (STU-BR-84), which only the service can know.
 */
const guardian = ({ first, draft }) =>
  Joi.object({
    parentId: idOf(m.guardians.parentGone, { optional: true }),
    relationship: parentFields.relationship({ optional: draft }),
    fullName: typed(parentFields.fullName({ optional: draft })),
    mobile: typed(parentFields.mobile({ optional: draft || !first })),
    email: typed(parentFields.email()),
    occupation: typed(parentFields.occupation()),
    address: first
      ? whenChosen(
          parentFields.address({ optional: true }),
          parentFields.address({ optional: draft }),
        )
      : typed(parentFields.address({ optional: true })),
  }).messages({ 'object.base': m.guardians.required });

// The same person twice: the error belongs to the later guardian.
const refuseSamePerson = (guardians, helpers) => {
  const errors = helpers.errorsArray();
  for (const [field, code] of [
    ['mobile', 'guardians.sameMobile'],
    ['parentId', 'guardians.sameParent'],
  ]) {
    const seen = new Set();
    guardians.forEach((item, index) => {
      const value = item?.[field];
      if (!value) return;
      if (seen.has(value)) {
        const path = [...helpers.state.path, index, field];
        const state = helpers.state.localize(path, [item, ...helpers.state.ancestors]);
        errors.push(helpers.error(code, {}, state));
      }
      seen.add(value);
    });
  }
  return errors.length ? errors : guardians;
};

const guardiansList = ({ draft }) => {
  const guardians = Joi.array()
    .ordered(guardian({ first: true, draft }))
    .items(guardian({ first: false, draft }))
    .max(L.draftGuardiansMax)
    .custom(refuseSamePerson)
    .messages({
      'any.required': m.guardians.required,
      'array.base': m.guardians.required,
      'array.min': m.guardians.required,
      'array.sparse': m.guardians.required,
      'array.max': m.guardians.max,
      'guardians.sameMobile': m.guardians.sameMobile,
      'guardians.sameParent': m.guardians.sameParent,
    });
  return draft ? guardians.default([]) : guardians.min(1).required();
};

const classKeys = (options) => ({
  gradeId: idOf(m.grade.required, options),
  sectionId: idOf(m.section.required, options),
});

const documentsKeys = {
  // Temporary uploads to attach (STU-BR-71). One of a type that the draft has already replaces it.
  uploadIds: technicalIds().default([]),
  originalsVerified: Joi.boolean()
    .default(false)
    .messages({ 'boolean.base': m.originalsVerified.invalid }),
};

// Left out = the current session (STU-BR-16)
const sessionKey = { academicSessionId: technicalId({ optional: true }) };

// What the person saw in the duplicate warning and continued with (STU-BR-80)
const confirmedMatches = Joi.array()
  .items(
    Joi.object({
      type: technicalChoice(DUPLICATE_TYPES).required(),
      id: technicalId(),
    }).messages(technicalMessages),
  )
  .max(L.confirmedMatchesMax)
  .default([])
  .messages(technicalMessages);

// The forms of steps 1 to 3 (AD-STU-02 to 04)
export const studentDetailsSchema = Joi.object(detailsKeys({ optional: false }));
export const studentGuardiansSchema = Joi.object({ guardians: guardiansList({ draft: false }) });
export const studentClassSchema = Joi.object(classKeys({ optional: false }));

/** POST /api/students. A saved draft must pass it too when it is registered. */
export const registerStudentSchema = Joi.object({
  ...sessionKey,
  ...detailsKeys({ optional: false }),
  guardians: guardiansList({ draft: false }),
  ...classKeys({ optional: false }),
  ...documentsKeys,
  confirmedMatches,
});

/** POST /api/student-drafts: only the name is required, the rest must be valid (STU-BR-11). */
export const createStudentDraftSchema = Joi.object({
  ...sessionKey,
  ...detailsKeys({ optional: true }),
  guardians: guardiansList({ draft: true }),
  ...classKeys({ optional: true }),
  ...documentsKeys,
});

/** PUT /api/student-drafts/:id: the whole draft, and the version that the page has read. */
export const updateStudentDraftSchema = createStudentDraftSchema.keys({ version });

/** POST /api/student-drafts/:id/register */
export const registerStudentDraftSchema = Joi.object({ version, confirmedMatches });

/** ?version= of the two DELETE routes of a draft */
export const draftVersionQuerySchema = Joi.object({ version });

/** POST /api/students/duplicates (STU-BR-19). `draftId`: the open draft is not its own match. */
export const findDuplicatesSchema = Joi.object({
  fullName: personName(m.fullName),
  dateOfBirth: dateOfBirth(),
  draftId: technicalId({ optional: true }),
});

// ---------- list ----------

const filterKeys = {
  search: Joi.string()
    .trim()
    .allow('')
    .max(L.searchMax)
    .default('')
    .messages({ 'string.base': m.search.max, 'string.max': m.search.max }),
  gradeId: technicalId({ optional: true }),
  sectionId: technicalId({ optional: true }),
  sort: technicalChoice(STUDENT_LIST_SORTS).default('student'),
  direction: technicalChoice(SORT_DIRECTIONS).default('asc'),
};
const statusKey = { status: technicalChoice(STUDENT_LIST_STATUSES).default('enrolled') };
const pageKeys = {
  page: paginationQuerySchema.extract('page'),
  pageSize: paginationQuerySchema.extract('pageSize').default(L.listPageSize),
};

/** POST /api/students/search. In the body, because addresses are logged and a name must not be. */
export const searchStudentsSchema = Joi.object({ ...filterKeys, ...statusKey, ...pageKeys });

/** POST /api/students/export: every page of a search, or only the ticked rows of it. */
export const exportStudentsSchema = Joi.object({
  ...filterKeys,
  ...statusKey,
  studentIds: technicalIds().min(1),
});

/** POST /api/student-drafts/search */
export const searchStudentDraftsSchema = Joi.object({ ...filterKeys, ...pageKeys });

/** POST /api/students/parent-search (AD-STU-17): by mobile number, name or email */
export const searchParentsToLinkSchema = Joi.object({
  search: Joi.string().trim().min(L.parentSearchMin).max(L.searchMax).required().messages({
    'any.required': m.parentSearch.min,
    'string.base': m.parentSearch.min,
    'string.empty': m.parentSearch.min,
    'string.min': m.parentSearch.min,
    'string.max': m.search.max,
  }),
});

/** GET /api/students/class-options?academicSessionId= */
export const classOptionsQuerySchema = Joi.object(sessionKey);

// ---------- documents ----------

/** The text fields of POST /api/student-uploads and POST /api/students/:id/documents */
export const uploadDocumentSchema = Joi.object({
  documentType: oneOf(DOCUMENT_TYPES, m.documentType.required),
  reportCardYear: Joi.when('documentType', {
    is: 'report_card',
    then: Joi.number()
      .integer()
      .min(L.reportCardYearMin)
      .max(L.reportCardYearMax)
      .empty(Joi.valid('', null))
      .required()
      .messages({
        ...numberMessages(m.reportCardYear.range),
        'any.required': m.reportCardYear.required,
      }),
    otherwise: notAllowedHere,
  }),
});

/** /:id/documents/:documentId, of a student or of a draft */
export const documentParamsSchema = idParamSchema.keys({ documentId: technicalId() });
