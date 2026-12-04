// Request schemas of the students module, part 1.
// Test cases: docs/execution/students/TEST-CASES.md (STU-TC-125 to 130).
import {
  classOptionsQuerySchema,
  commonMessages,
  createStudentDraftSchema,
  documentParamsSchema,
  draftVersionQuerySchema,
  exportStudentsSchema,
  findDuplicatesSchema,
  parentFieldMessages as p,
  registerStudentDraftSchema,
  registerStudentSchema,
  searchParentsToLinkSchema,
  searchStudentDraftsSchema,
  searchStudentsSchema,
  studentClassSchema,
  studentDetailsSchema,
  studentGuardiansSchema,
  studentMessages as m,
  updateStudentDraftSchema,
  uploadDocumentSchema,
  validateWith,
} from '../../../index.js';

const context = { today: '2026-12-04' };
const run = (schema, input) => validateWith(schema, input, context);
const errorsOf = (schema, input) => run(schema, input).fields;
const valueOf = (schema, input) => {
  const { fields, value } = run(schema, input);
  expect(fields).toBeUndefined();
  return value;
};

const mother = {
  relationship: 'mother',
  fullName: 'Ananya Rao',
  mobile: '99860 22417',
  email: 'Ananya.Rao@example.com',
  occupation: 'Software engineer',
  address: '42, 3rd Cross, HSR Layout Sector 2, Bengaluru 560102',
};
const father = { relationship: 'father', fullName: 'Kiran Rao' };
const registration = {
  fullName: 'Vihaan  Rao',
  dateOfBirth: '2014-03-14',
  gender: 'male',
  bloodGroup: 'B+',
  nationality: 'IN',
  motherTongue: 'hindi',
  previousSchool: 'Delhi Public School, Bengaluru East',
  guardians: [mother],
  gradeId: '7',
  sectionId: 12,
};
const withField = (field, value) => ({ ...registration, [field]: value });

describe('registration (STU-TC-125)', () => {
  test('a complete registration is cleaned and gets its defaults', () => {
    expect(valueOf(registerStudentSchema, registration)).toEqual({
      ...registration,
      fullName: 'Vihaan Rao',
      gradeId: 7,
      guardians: [
        { ...mother, parentId: null, mobile: '+919986022417', email: 'ananya.rao@example.com' },
      ],
      academicSessionId: null,
      uploadIds: [],
      originalsVerified: false,
      confirmedMatches: [],
    });
  });

  test('an empty one names every required field', () => {
    expect(errorsOf(registerStudentSchema, {})).toEqual({
      fullName: [m.fullName.required],
      dateOfBirth: [m.dateOfBirth.required],
      gender: [m.gender.required],
      nationality: [m.nationality.required],
      guardians: [m.guardians.required],
      gradeId: [m.grade.required],
      sectionId: [m.section.required],
    });
  });

  test.each([
    ['fullName', '', m.fullName.required],
    ['fullName', 'a'.repeat(101), m.fullName.max],
    ['fullName', 'Vihaan‮Rao', m.fullName.invalid],
    ['dateOfBirth', '', m.dateOfBirth.required],
    ['dateOfBirth', '14/03/2014', m.dateOfBirth.invalid],
    ['dateOfBirth', '2014-02-30', m.dateOfBirth.invalid],
    ['dateOfBirth', '1899-12-31', m.dateOfBirth.invalid],
    ['dateOfBirth', '0014-03-14', m.dateOfBirth.invalid],
    ['dateOfBirth', context.today, m.dateOfBirth.past],
    ['dateOfBirth', '2027-03-14', m.dateOfBirth.past],
    ['gender', '', m.gender.required],
    ['gender', 'boy', m.gender.required],
    ['bloodGroup', 'C+', m.bloodGroup.invalid],
    ['nationality', '', m.nationality.required],
    ['nationality', 'ZZ', m.nationality.required],
    ['motherTongue', 'klingon', m.motherTongue.invalid],
    ['previousSchool', 'a'.repeat(151), m.previousSchool.max],
    ['gradeId', '', m.grade.required],
    ['gradeId', 'seven', m.grade.required],
    ['sectionId', null, m.section.required],
    ['sectionId', -1, m.section.required],
    ['guardians', [], m.guardians.required],
    ['guardians', 'Ananya', m.guardians.required],
    ['originalsVerified', 'maybe', m.originalsVerified.invalid],
    ['uploadIds', [4, 4], null],
    ['admissionNumber', 'GIS-2026-0001', commonMessages.unknownField],
    ['rollNumber', 4, commonMessages.unknownField],
    ['schoolId', 2, commonMessages.unknownField],
  ])('%s = %j is refused', (field, value, message) => {
    const errors = errorsOf(registerStudentSchema, withField(field, value));
    if (message) expect(errors).toEqual({ [field]: [message] });
    else expect(errors).toEqual({ 'uploadIds.1': [commonMessages.invalidValue] });
  });

  test('yesterday is a date of birth, and optional values may be left empty', () => {
    const value = valueOf(registerStudentSchema, {
      ...registration,
      dateOfBirth: '2026-12-03',
      bloodGroup: '',
      motherTongue: null,
      previousSchool: '   ',
    });
    expect(value).toMatchObject({
      dateOfBirth: '2026-12-03',
      bloodGroup: null,
      motherTongue: null,
      previousSchool: null,
    });
  });

  test('without the school’s date nothing with a date of birth passes', () => {
    expect(validateWith(studentDetailsSchema, registration).fields).toHaveProperty('dateOfBirth');
  });

  test('the step forms give the same messages at the same paths', () => {
    const all = errorsOf(registerStudentSchema, { guardians: [{}] });
    const steps = {
      ...errorsOf(studentDetailsSchema, {}),
      ...errorsOf(studentGuardiansSchema, { guardians: [{}] }),
      ...errorsOf(studentClassSchema, {}),
    };
    expect(steps).toEqual(all);
  });
});

describe('guardians (STU-TC-126)', () => {
  const errorsFor = (guardians) => errorsOf(studentGuardiansSchema, { guardians });
  const valuesFor = (guardians) => valueOf(studentGuardiansSchema, { guardians }).guardians;

  test('the first one needs a mobile and an address, the others do not', () => {
    expect(errorsFor([{}, {}])).toEqual({
      'guardians.0.relationship': [p.relationship.required],
      'guardians.0.fullName': [p.fullName.required],
      'guardians.0.mobile': [p.mobile.required],
      'guardians.0.address': [p.address.required],
      'guardians.1.relationship': [p.relationship.required],
      'guardians.1.fullName': [p.fullName.required],
    });
    expect(valuesFor([mother, father])[1]).toEqual({
      ...father,
      parentId: null,
      mobile: null,
      email: null,
      occupation: null,
      address: null,
    });
  });

  test.each([
    ['mobile', '123', p.mobile.invalid],
    ['mobile', '1234567890', p.mobile.start],
    ['email', 'x', p.email.invalid],
    ['occupation', 'a'.repeat(101), p.occupation.max],
    ['address', 'a'.repeat(301), p.address.max],
    ['relationship', 'uncle', p.relationship.required],
  ])('%s of any guardian is checked', (field, value, message) => {
    expect(errorsFor([mother, { ...father, [field]: value }])).toEqual({
      [`guardians.1.${field}`]: [message],
    });
  });

  test('a chosen parent needs only the relationship, and an address only as the first', () => {
    const chosen = { parentId: '31', relationship: 'mother' };
    expect(valuesFor([chosen])[0]).toMatchObject({ parentId: 31, fullName: null, mobile: null });
    expect(valuesFor([{ ...chosen, address: 'Street 1' }])[0].address).toBe('Street 1');
    expect(errorsFor([{ parentId: 31 }])).toEqual({
      'guardians.0.relationship': [p.relationship.required],
    });
    expect(errorsFor([mother, { ...chosen, address: 'Street 1', fullName: 'X' }])).toEqual({
      'guardians.1.address': [commonMessages.unknownField],
      'guardians.1.fullName': [commonMessages.unknownField],
    });
  });

  test('the same person twice is refused on the later one', () => {
    expect(errorsFor([mother, { ...father, mobile: '+91 99860-22417' }])).toEqual({
      'guardians.1.mobile': [m.guardians.sameMobile],
    });
    const chosen = { parentId: 31, relationship: 'mother' };
    expect(errorsFor([chosen, { ...father }, chosen])).toEqual({
      'guardians.2.parentId': [m.guardians.sameParent],
    });
  });

  test('at most 20', () => {
    const others = Array.from({ length: 19 }, () => father);
    expect(valuesFor([mother, ...others])).toHaveLength(20);
    expect(errorsFor([mother, ...others, father])).toEqual({ guardians: [m.guardians.max] });
  });
});

describe('drafts (STU-TC-127)', () => {
  test('only the name is required', () => {
    expect(errorsOf(createStudentDraftSchema, {})).toEqual({ fullName: [m.fullName.required] });
    expect(valueOf(createStudentDraftSchema, { fullName: 'Vihaan Rao' })).toEqual({
      academicSessionId: null,
      fullName: 'Vihaan Rao',
      dateOfBirth: null,
      gender: null,
      bloodGroup: null,
      nationality: null,
      motherTongue: null,
      previousSchool: null,
      guardians: [],
      gradeId: null,
      sectionId: null,
      uploadIds: [],
      originalsVerified: false,
    });
    expect(
      valueOf(createStudentDraftSchema, { fullName: 'Vihaan', guardians: [{}] }).guardians[0],
    ).toMatchObject({ parentId: null, fullName: null, mobile: null, address: null });
  });

  test('everything that is filled in must be valid', () => {
    expect(
      errorsOf(createStudentDraftSchema, {
        ...registration,
        dateOfBirth: '2027-01-01',
        gender: 'x',
        guardians: [{ mobile: '12' }, { email: 'x' }],
        sectionId: 'x',
      }),
    ).toEqual({
      dateOfBirth: [m.dateOfBirth.past],
      gender: [m.gender.required],
      'guardians.0.mobile': [p.mobile.invalid],
      'guardians.1.email': [p.email.invalid],
      sectionId: [m.section.required],
    });
  });

  test('a save, a registration and a deletion need the version', () => {
    const schemas = [
      [updateStudentDraftSchema, { fullName: 'Vihaan Rao' }],
      [registerStudentDraftSchema, {}],
      [draftVersionQuerySchema, {}],
    ];
    for (const [schema, body] of schemas) {
      for (const version of [undefined, 0, 1.5, 'x']) {
        expect(errorsOf(schema, { ...body, version })).toEqual({ version: [m.version.invalid] });
      }
      expect(valueOf(schema, { ...body, version: '3' }).version).toBe(3);
    }
  });

  test('a complete draft passes the registration', () => {
    const draft = valueOf(createStudentDraftSchema, registration);
    expect(valueOf(registerStudentSchema, draft)).toEqual({ ...draft, confirmedMatches: [] });
  });
});

describe('duplicates (STU-TC-128)', () => {
  test('need a name and a date of birth', () => {
    expect(errorsOf(findDuplicatesSchema, {})).toEqual({
      fullName: [m.fullName.required],
      dateOfBirth: [m.dateOfBirth.required],
    });
    expect(
      valueOf(findDuplicatesSchema, { fullName: ' Vihaan Rao', dateOfBirth: '2014-03-14' }),
    ).toEqual({ fullName: 'Vihaan Rao', dateOfBirth: '2014-03-14', draftId: null });
  });

  test('the confirmed ones are a list of { type, id }', () => {
    const body = { version: 1, confirmedMatches: [{ type: 'student', id: '5' }] };
    expect(valueOf(registerStudentDraftSchema, body).confirmedMatches).toEqual([
      { type: 'student', id: 5 },
    ]);
    expect(
      errorsOf(registerStudentDraftSchema, { version: 1, confirmedMatches: [{ type: 'parent' }] }),
    ).toEqual({
      'confirmedMatches.0.type': [commonMessages.invalidValue],
      'confirmedMatches.0.id': [commonMessages.id.invalid],
    });
  });
});

describe('list, export and searches (STU-TC-129)', () => {
  const filters = { search: '', gradeId: null, sectionId: null, sort: 'student', direction: 'asc' };

  test('defaults: enrolled students by name, 25 per page', () => {
    expect(valueOf(searchStudentsSchema, {})).toEqual({
      ...filters,
      status: 'enrolled',
      page: 1,
      pageSize: 25,
    });
    expect(valueOf(searchStudentDraftsSchema, {})).toEqual({ ...filters, page: 1, pageSize: 25 });
    expect(valueOf(exportStudentsSchema, {})).toEqual({ ...filters, status: 'enrolled' });
    expect(valueOf(classOptionsQuerySchema, {})).toEqual({ academicSessionId: null });
  });

  test.each([
    ['search', 'a'.repeat(101), m.search.max],
    ['gradeId', 'x', commonMessages.id.invalid],
    ['sectionId', 0, commonMessages.id.invalid],
    ['status', 'drafts', commonMessages.invalidValue],
    ['sort', 'mobile', commonMessages.invalidValue],
    ['direction', 'up', commonMessages.invalidValue],
    ['page', 0, commonMessages.page.min],
    ['pageSize', 101, commonMessages.pageSize.max],
  ])('%s = %j is refused', (field, value, message) => {
    expect(errorsOf(searchStudentsSchema, { [field]: value })).toEqual({ [field]: [message] });
  });

  test('an export of ticked rows has 1 to 100 different ones', () => {
    const ids = Array.from({ length: 101 }, (_, i) => i + 1);
    expect(valueOf(exportStudentsSchema, { studentIds: ids.slice(1) }).studentIds).toHaveLength(
      100,
    );
    for (const studentIds of [[], ids]) {
      expect(errorsOf(exportStudentsSchema, { studentIds })).toEqual({
        studentIds: [commonMessages.invalidValue],
      });
    }
  });

  test('a parent search needs 3 characters', () => {
    for (const search of [undefined, '', ' ab ']) {
      expect(errorsOf(searchParentsToLinkSchema, { search })).toEqual({
        search: [m.parentSearch.min],
      });
    }
    expect(errorsOf(searchParentsToLinkSchema, { search: 'a'.repeat(101) })).toEqual({
      search: [m.search.max],
    });
    expect(valueOf(searchParentsToLinkSchema, { search: ' Rao ' })).toEqual({ search: 'Rao' });
  });
});

describe('documents (STU-TC-130)', () => {
  test('a report card has a session, the others do not', () => {
    expect(errorsOf(uploadDocumentSchema, {})).toEqual({
      documentType: [m.documentType.required],
    });
    expect(valueOf(uploadDocumentSchema, { documentType: 'photo' })).toEqual({
      documentType: 'photo',
      reportCardYear: null,
    });
    expect(errorsOf(uploadDocumentSchema, { documentType: 'photo', reportCardYear: 2025 })).toEqual(
      { reportCardYear: [commonMessages.unknownField] },
    );
    const card = (reportCardYear) => ({ documentType: 'report_card', reportCardYear });
    expect(valueOf(uploadDocumentSchema, card('2025')).reportCardYear).toBe(2025);
    expect(errorsOf(uploadDocumentSchema, card(''))).toEqual({
      reportCardYear: [m.reportCardYear.required],
    });
    for (const year of [1989, 2101, 'x']) {
      expect(errorsOf(uploadDocumentSchema, card(year))).toEqual({
        reportCardYear: [m.reportCardYear.range],
      });
    }
  });

  test('both ids of the path are checked', () => {
    expect(errorsOf(documentParamsSchema, { id: 'x', documentId: '0' })).toEqual({
      id: [commonMessages.id.invalid],
      documentId: [commonMessages.id.invalid],
    });
  });
});

describe('no default text of Joi reaches a person (STU-TC-131)', () => {
  const textsOf = (messages) =>
    Object.values(messages).flatMap((v) => (typeof v === 'string' ? [v] : textsOf(v)));
  const shared = new Set([m, p, commonMessages].flatMap(textsOf));
  const wrong = [undefined, null, '', ' ', 'x', '\u0000', 0, -1, 1.5, 1e300, Infinity, NaN, true];
  const wrongLists = [{}, [], [null], [undefined], [[]], ['x'], [{}], [{ parentId: {} }], {}];
  const schemas = {
    registerStudentSchema,
    updateStudentDraftSchema,
    registerStudentDraftSchema,
    findDuplicatesSchema,
    searchStudentsSchema,
    exportStudentsSchema,
    searchParentsToLinkSchema,
    classOptionsQuerySchema,
    uploadDocumentSchema,
    documentParamsSchema,
  };

  test.each(Object.entries(schemas))('%s', (_name, schema) => {
    const values = [...wrong, ...wrongLists, new Date(), 'a'.repeat(2000)];
    const fields = [...schema._ids._byKey.keys()];
    const bodies = fields.flatMap((field) => values.map((value) => ({ [field]: value })));
    const guardianFields = [...Object.keys(mother), 'parentId'];
    if (fields.includes('guardians')) {
      for (const field of guardianFields) {
        for (const value of values)
          bodies.push({ guardians: [{ [field]: value }, { [field]: value }] });
      }
    }
    if (schema === uploadDocumentSchema) {
      for (const value of values)
        bodies.push({ documentType: 'report_card', reportCardYear: value });
    }
    const unknown = new Set();
    for (const body of bodies) {
      for (const text of Object.values(errorsOf(schema, body) ?? {}).flat()) {
        if (!shared.has(text)) unknown.add(`${JSON.stringify(body).slice(0, 80)}: ${text}`);
      }
    }
    expect([...unknown]).toEqual([]);
  });
});
