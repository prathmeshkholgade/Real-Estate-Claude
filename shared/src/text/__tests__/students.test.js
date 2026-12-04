// Dates, labels, nationalities and the file check.
// Test cases: docs/execution/students/TEST-CASES.md (STU-TC-132, 133).
import {
  ALL_ROLE_CODES,
  BLOOD_GROUPS,
  DOCUMENT_LABELS,
  DOCUMENT_TYPES,
  GENDERS,
  GENDER_LABELS,
  GRADE_LABELS,
  GRADE_LEVELS,
  LIMITS,
  MOTHER_TONGUES,
  MOTHER_TONGUE_LABELS,
  NATIONALITIES,
  NATIONALITY_CODES,
  NATIONALITY_LABELS,
  RELATIONSHIPS,
  RELATIONSHIP_LABELS,
  RELIGIONS,
  RELIGION_LABELS,
  ROLE_LABELS,
  bloodGroupLabel,
  className,
  dateInZone,
  documentFileError,
  documentLabel,
  fileTypeFromName,
  formatDate,
  formatDateTime,
  formatMobile,
  isRealDate,
  studentMessages,
} from '../../../index.js';

describe('dates (STU-TC-132)', () => {
  test('today is the date in the school’s time zone', () => {
    const instant = '2026-12-03T18:30:00Z'; // midnight in India
    expect(dateInZone(instant, 'Asia/Kolkata')).toBe('2026-12-04');
    expect(dateInZone(new Date(Date.parse(instant) - 1), 'Asia/Kolkata')).toBe('2026-12-03');
    expect(dateInZone(instant, 'UTC')).toBe('2026-12-03');
  });

  test('only dates that exist are real', () => {
    for (const date of ['2014-03-14', '2024-02-29']) expect(isRealDate(date)).toBe(true);
    for (const date of ['2023-02-29', '2014-13-01', '2014-00-10', '0050-01-01', '2014-3-4', 5]) {
      expect(isRealDate(date)).toBe(false);
    }
  });

  test('how dates and times are written', () => {
    expect(formatDate('2014-03-04')).toBe('4 Mar 2014');
    expect(formatDateTime('2026-12-03T08:35:00Z', 'Asia/Kolkata')).toBe('3 Dec 2026 at 2:05 PM');
    expect(formatDateTime('2026-12-03T18:30:00Z', 'Asia/Kolkata')).toBe('4 Dec 2026 at 12:00 AM');
    expect(formatDateTime('2026-12-03T06:30:00Z', 'Asia/Kolkata')).toBe('3 Dec 2026 at 12:00 PM');
  });
});

describe('labels (STU-TC-132)', () => {
  test.each([
    ['grades', GRADE_LEVELS, GRADE_LABELS],
    ['genders', GENDERS, GENDER_LABELS],
    ['relationships', RELATIONSHIPS, RELATIONSHIP_LABELS],
    ['mother tongues', MOTHER_TONGUES, MOTHER_TONGUE_LABELS],
    ['religions', RELIGIONS, RELIGION_LABELS],
    ['documents', DOCUMENT_TYPES, DOCUMENT_LABELS],
    ['roles', ALL_ROLE_CODES, ROLE_LABELS],
  ])('every value of %s has one', (_name, values, labels) => {
    expect(Object.keys(labels)).toEqual([...values]);
  });

  test('how they are written', () => {
    expect(className('grade_7', 'B')).toBe('Grade 7 B');
    expect(className('kg2', 'A')).toBe('KG2 A');
    expect(BLOOD_GROUPS.map(bloodGroupLabel).slice(0, 2)).toEqual(['A+', 'A−']);
    expect(documentLabel('report_card', 2025)).toBe('Report card 2025–2026');
    expect(documentLabel('photo', null)).toBe('Passport-size photo');
    expect(formatMobile('+919986022417')).toBe('+91 99860 22417');
  });

  test('nationalities: Indian first, then by name, every code and label once', () => {
    expect(NATIONALITIES).toHaveLength(197);
    expect(NATIONALITIES[0]).toEqual(['IN', 'Indian']);
    const labels = NATIONALITIES.slice(1).map(([, label]) => label);
    expect(labels).toEqual([...labels].sort((a, b) => a.localeCompare(b, 'en')));
    expect(new Set(NATIONALITY_CODES).size).toBe(197);
    expect(new Set(Object.values(NATIONALITY_LABELS)).size).toBe(197);
    const names = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' });
    for (const code of NATIONALITY_CODES) {
      expect(code).toMatch(/^[A-Z]{2}$/);
      expect(names.of(code)).toBeDefined(); // a code that exists
    }
  });
});

test('texts corrected at the approval of the contract (STU-TC-134)', () => {
  expect(studentMessages.registration.documentsText).toBe(
    'PDF, JPG or PNG, up to 5 MB each. Missing documents can be added later.',
  );
  expect(studentMessages.errors.documentExists).toBe(
    'This document was already uploaded. Check the list before you replace it.',
  );
});

describe('a document file (STU-TC-133)', () => {
  const m = studentMessages.file;
  const file = {
    documentType: 'birth_certificate',
    fileName: 'a.pdf',
    fileType: 'pdf',
    sizeBytes: 9,
  };
  const check = (changes) => documentFileError({ ...file, ...changes });

  test.each([
    [{}, null],
    [{ fileType: 'png' }, null],
    [{ sizeBytes: LIMITS.students.documentMaxBytes }, null],
    [{ sizeBytes: LIMITS.students.documentMaxBytes + 1 }, m.tooLarge],
    [{ sizeBytes: 0 }, m.empty],
    [{ fileType: null }, m.type],
    [{ fileType: 'webp' }, m.type],
    [{ documentType: 'photo' }, m.photoType],
    [{ documentType: 'photo', fileType: 'jpg' }, null],
    [{ fileName: 'a'.repeat(256) }, m.nameTooLong],
  ])('%j', (changes, expected) => {
    expect(check(changes)).toBe(expected);
  });

  test('the type that a name suggests', () => {
    expect(['a.PDF', 'b.jpeg', 'c.x.Jpg', 'd.png', 'e.exe', 'pdf'].map(fileTypeFromName)).toEqual([
      'pdf',
      'jpg',
      'jpg',
      'png',
      null,
      null,
    ]);
  });
});
