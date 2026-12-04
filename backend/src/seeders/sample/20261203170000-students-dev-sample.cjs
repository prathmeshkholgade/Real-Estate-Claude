'use strict';

// Synthetic sample data of the students module, for development and tests only (never production).
// It needs the sample school of 20261130130002-auth-dev-sample.cjs and adds to it: the next academic
// session, 15 grades, 11 sections with their teachers, 30 students in every state, 3 drafts and one
// finished import. A second small school shows that schools are separate. All names, emails
// (reserved .example domain), mobiles and files are made up.
//
// Dates are counted from the day the seeder runs, so a planned change stays in the future. They stay
// inside the sample session (2026–2027): from March 2027 on they are counted from its last weeks.
// Design: docs/modules/students/db.md, "Sample data".
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const authSample = require('./20261130130002-auth-dev-sample.cjs');
const {
  deleteStudentFiles,
  deleteStudentsData,
  studentFilePath,
} = require('../helpers/deleteStudentsData.cjs');

const SECOND_SCHOOL = {
  slug: 'riverside',
  code: 'RVS',
  name: 'Riverside Public School',
  short_name: 'Riverside',
  time_zone: 'Asia/Kolkata',
};
const NEXT_SESSION = { name: '2027–2028', starts_on: '2027-04-01', ends_on: '2028-03-31' };

// Class teachers besides the sample teacher, who gets Grade 7 B: every section needs its own.
const TEACHERS = [1, 2, 3, 4, 5, 6, 7].map((n) => ({
  fullName: `Sample Class Teacher ${n}`,
  email: `class.teacher.${n}@greenfield.example`,
  staffId: `GIS-STF-010${n}`,
}));

const GRADES = ['nursery', 'kg1', 'kg2', ...Array.from({ length: 12 }, (_, i) => `grade_${i + 1}`)];

// key: [grade, letter, next session?, capacity, teacher (0 = the sample teacher)]
const SECTIONS = {
  nurseryA: ['nursery', 'A', false, 40, 1],
  g1A: ['grade_1', 'A', false, 40, 2],
  g1B: ['grade_1', 'B', false, 40, 3],
  g7A: ['grade_7', 'A', false, 40, 4],
  g7B: ['grade_7', 'B', false, 40, 0],
  g7C: ['grade_7', 'C', false, 3, 5], // full
  g7D: ['grade_7', 'D', false, 3, 6], // one free seat
  g12A: ['grade_12', 'A', false, 40, 7],
  nextG1A: ['grade_1', 'A', true, 40, 2],
  nextG7A: ['grade_7', 'A', true, 40, 4],
  nextG8A: ['grade_8', 'A', true, 40, 0],
};

// key: [full name, has a mobile, has an address]
const PARENTS = {
  sharma: ['Sunita Sharma', true, true],
  sharmaF: ['Rajesh Sharma', true, true],
  sharmaG: ['Kamla Sharma', true, false],
  menon: ['Latha Menon', true, true],
  menonG: ['Gopal Menon', false, false], // a guardian without a mobile
  khan: ['Farah Khan', true, true],
  rao: ['Suresh Rao', true, true],
  das: ['Ritu Das', true, true],
  iyer: ['Vidya Iyer', true, true],
  gill: ['Harpreet Gill', true, true],
  bose: ['Anjali Bose', true, true],
  fernandes: ['Maria Fernandes', true, true],
  patel: ['Hetal Patel', true, true],
  imported: ['Deepa Nair', true, false], // imported: no address (STU-BR-39)
};

// [name, date of birth, gender, section, state, guardians]
const STUDENTS = [
  ['Aarav Sharma', '2014-03-14', 'male', 'g7B', 'complete', ['sharma', 'sharmaF', 'sharmaG']],
  ['Diya Sharma', '2019-08-02', 'female', 'g1A', 'complete', ['sharma', 'sharmaF']], // a sibling
  ['Nikhil Menon', '2014-01-20', 'male', 'g7B', 'complete', ['menon', 'menonG']],
  ['Zara Khan', '2013-11-05', 'female', 'g7B', 'waiting', ['khan']],
  ['Imran Khan', '2020-02-11', 'male', 'nurseryA', 'complete', ['khan']],
  ['Kavya Rao', '2014-06-30', 'female', 'g7B', 'leaving', ['rao']],
  ['Rohan Rao', '2009-04-17', 'male', 'g12A', 'complete', ['rao']],
  ['Meera Das', '2013-12-24', 'female', 'g7B', 'left', ['das']],
  ['Arjun Das', '2019-05-19', 'male', 'g1B', 'cancelled', ['das']],
  ['Ananya Iyer', '2014-09-09', 'female', 'g7C', 'complete', ['iyer']],
  ['Kiran Iyer', '2014-09-09', 'male', 'g7C', 'complete', ['iyer']], // twins
  ['Simran Gill', '2013-10-28', 'female', 'g7C', 'complete', ['gill']],
  ['Tara Bose', '2014-02-03', 'female', 'g7D', 'complete', ['bose']],
  ['Joel Fernandes', '2014-07-15', 'male', 'g7D', 'complete', ['fernandes']],
  ['Ravi Patel', '2009-01-31', 'male', 'g12A', 'complete', ['patel']],
  ['Isha Patel', '2019-11-23', 'female', 'g1B', 'noDocuments', ['patel']],
  ['Maya Bose', '2021-01-08', 'female', 'nextG1A', 'newAdmission', ['bose']],
  ['Leo Fernandes', '2014-12-01', 'male', 'nextG7A', 'newAdmission', ['fernandes']],
  ...[
    ['Aditi Nair', 'female', 'g7A'],
    ['Varun Nair', 'male', 'g7A'],
    ['Neha Nair', 'female', 'g7A'],
    ['Sahil Nair', 'male', 'g7A'],
    ['Pooja Nair', 'female', 'g7A'],
    ['Manav Nair', 'male', 'g7A'],
    ['Riya Nair', 'female', 'g1A'],
    ['Dev Nair', 'male', 'g1A'],
    ['Tanvi Nair', 'female', 'g1B'],
    ['Yash Nair', 'male', 'g12A'],
    ['Sneha Nair', 'female', 'g12A'],
    ['Kabir Nair', 'male', 'nurseryA'],
  ].map(([name, gender, section], i) => [
    name,
    `20${section.startsWith('g12') ? '09' : '14'}-05-${String(i + 1).padStart(2, '0')}`,
    gender,
    section,
    'imported',
    ['imported'],
  ]),
];

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n' +
    '2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n' +
    '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\n' +
    'trailer<</Root 1 0 R>>\n%%EOF\n',
);

// 'YYYY-MM-DD' in a time zone, and the same date some days later or earlier.
const dateInZone = (instant, timeZone) => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const value = (type) => parts.find((part) => part.type === type).value;
  return `${value('year')}-${value('month')}-${value('day')}`;
};
const addDays = (date, days) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

// The day the sample data is counted from. The students came 60 days before it, and the last planned
// date is 30 days after it.
const sampleDay = (today, session) => {
  const first = addDays(session.starts_on, 60);
  const last = addDays(session.ends_on, -30);
  if (today < first) return first;
  return today > last ? last : today;
};

// run(sql, params) -> [rows], and insert(table, row) -> id, inside one transaction.
const writer = (sequelize, transaction, cleaned = (name) => name) => {
  const run = (sql, replacements) => sequelize.query(sql, { replacements, transaction });
  const insert = async (table, values) => {
    const row = values.full_name ? { ...values, full_name: cleaned(values.full_name) } : values;
    const columns = Object.keys(row);
    const [id] = await run(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
      Object.values(row),
    );
    return id;
  };
  return { run, insert };
};

const insertAccount = async ({ run, insert }, schoolId, roleCode, account, passwordHash) => {
  const id = await insert('users', {
    school_id: schoolId,
    full_name: account.fullName,
    email: account.email,
    staff_id: account.staffId,
    mobile: account.mobile ?? null,
    password_hash: passwordHash,
    password_changed_at: passwordHash ? new Date() : null,
  });
  await run(
    `INSERT INTO user_roles (user_id, role_id, scope)
     SELECT ?, r.id, r.scope FROM roles r WHERE r.code = ?`,
    [id, roleCode],
  );
  const [[{ roles }]] = await run('SELECT COUNT(*) AS roles FROM user_roles WHERE user_id = ?', [
    id,
  ]);
  if (Number(roles) !== 1) throw new Error(`user_roles: no role "${roleCode}"`);
  return id;
};

// Students, guardians, placements, transfers, documents and counters of the sample school.
async function seedStudents({ insert }, { schoolId, code, by, sessions, sectionIds, today }) {
  const files = [];
  const parentIds = {};
  let mobile = 200;
  for (const [key, [fullName, hasMobile, hasAddress]] of Object.entries(PARENTS)) {
    mobile += 1;
    parentIds[key] = await insert('parents', {
      school_id: schoolId,
      full_name: fullName,
      mobile: hasMobile ? `+919000000${mobile}` : null,
      email: hasAddress ? `${fullName.toLowerCase().replace(' ', '.')}@parents.example` : null,
      occupation: hasAddress ? 'Engineer' : null,
      address: hasAddress ? '12 Lake Road, Sample Nagar' : null,
    });
  }

  const addDocument = async (owner, type, { verified, years = [null] } = {}) => {
    for (const year of years) {
      const isPhoto = type === 'photo';
      const file = { storageKey: randomUUID(), extension: isPhoto ? 'png' : 'pdf' };
      files.push({ ...file, content: isPhoto ? PNG : PDF });
      await insert('student_documents', {
        school_id: schoolId,
        ...owner,
        document_type: type,
        report_card_year: year,
        storage_key: file.storageKey,
        file_name: `${type.replace(/_/g, '-')}.${file.extension}`,
        file_type: file.extension,
        size_bytes: (isPhoto ? PNG : PDF).length,
        uploaded_by_user_id: by,
        verified_at: verified ? new Date() : null,
        verified_by_user_id: verified ? by : null,
      });
    }
  };

  const started = addDays(today, -60);
  const lastNumber = {};
  const nextRoll = {};
  const takeRoll = (section) => (nextRoll[section] = (nextRoll[section] ?? 0) + 1);
  const studentIds = {};
  const lastTc = {}; // per year of the last day
  for (const [name, dateOfBirth, gender, section, state, guardians] of STUDENTS) {
    const session = SECTIONS[section][2] ? sessions.next : sessions.current;
    const year = session.starts_on.slice(0, 4);
    lastNumber[year] = (lastNumber[year] ?? 0) + 1;
    const isImported = state === 'imported';
    const studentId = await insert('students', {
      school_id: schoolId,
      admission_session_id: session.id,
      admission_number: `${code}-${year}-${String(lastNumber[year]).padStart(4, '0')}`,
      full_name: name,
      date_of_birth: dateOfBirth,
      gender,
      blood_group: isImported ? null : 'B+',
      nationality: isImported ? null : 'IN',
      mother_tongue: isImported ? null : 'hindi',
      previous_school: name === 'Nikhil Menon' ? 'Hillview School' : null,
      medical_note: name === 'Aarav Sharma' ? 'Sample note: carries an inhaler.' : null,
      admission_date: state === 'newAdmission' ? session.starts_on : started,
      last_changed_by_user_id: by,
    });
    studentIds[name] = studentId;
    let slot = 0;
    for (const [i, key] of guardians.entries()) {
      const hasAccess = PARENTS[key][1] && slot < 2;
      if (hasAccess) slot += 1;
      await insert('student_guardians', {
        school_id: schoolId,
        student_id: studentId,
        parent_id: parentIds[key],
        relationship: ['mother', 'father', 'grandmother'][i],
        app_access_slot: hasAccess ? slot : null,
        last_changed_by_user_id: by,
      });
    }
    const changesOn = addDays(today, 14);
    const placement = {
      school_id: schoolId,
      student_id: studentId,
      section_id: sectionIds[section],
      roll_number: takeRoll(section),
      starts_on: started,
      placed_by_user_id: by,
    };
    await insert('student_enrolments', {
      ...placement,
      ends_before: state === 'waiting' ? changesOn : null,
    });
    if (state === 'waiting') {
      await insert('student_enrolments', {
        ...placement,
        section_id: sectionIds.g7A,
        roll_number: takeRoll('g7A'),
        starts_on: changesOn,
      });
    }
    if (['leaving', 'left', 'cancelled'].includes(state)) {
      const lastDay = addDays(today, state === 'left' ? -20 : 30);
      const hasTc = state !== 'cancelled';
      const tcYear = lastDay.slice(0, 4);
      if (hasTc) lastTc[tcYear] = (lastTc[tcYear] ?? 0) + 1;
      await insert('student_transfers', {
        school_id: schoolId,
        student_id: studentId,
        last_day: lastDay,
        reason: 'family_relocating',
        new_school: 'Another Sample School',
        tc_number: hasTc ? `TC-${tcYear}-${String(lastTc[tcYear]).padStart(4, '0')}` : null,
        confirmed_by_user_id: by,
        cancelled_at: state === 'cancelled' ? new Date() : null,
        cancelled_by_user_id: state === 'cancelled' ? by : null,
      });
    }
    if (!['imported', 'noDocuments'].includes(state)) {
      const owner = { student_id: studentId };
      await addDocument(owner, 'birth_certificate', { verified: true });
      await addDocument(owner, 'photo', { verified: name !== 'Tara Bose' }); // awaiting review
      if (name === 'Aarav Sharma') {
        await addDocument(owner, 'report_card', { verified: true, years: [2024, 2025] });
      }
    }
  }
  for (const [counter, years] of Object.entries({
    admission: lastNumber,
    transfer_certificate: lastTc,
  })) {
    for (const [year, last] of Object.entries(years)) {
      await insert('school_counters', { school_id: schoolId, counter, year, last_number: last });
    }
  }
  return { files, parentIds, addDocument };
}

async function seedDrafts({ insert }, context) {
  const { schoolId, by, sessions, gradeIds, sectionIds, parentIds, addDocument } = context;
  const draft = (row) =>
    insert('student_drafts', { school_id: schoolId, last_changed_by_user_id: by, ...row });
  await draft({ full_name: 'Only A Name' });
  const complete = await draft({
    full_name: 'Omkar Joshi',
    academic_session_id: sessions.current.id,
    date_of_birth: '2014-10-10',
    gender: 'male',
    nationality: 'IN',
    grade_id: gradeIds.grade_7,
    section_id: sectionIds.g7D,
    originals_verified: 1,
  });
  await insert('student_draft_guardians', {
    school_id: schoolId,
    draft_id: complete,
    position: 1,
    relationship: 'mother',
    full_name: 'Smita Joshi',
    mobile: '+919000000250',
    address: '4 Hill Street, Sample Nagar',
  });
  await addDocument({ draft_id: complete }, 'birth_certificate');
  // Same name and date of birth as a registered student: the warning of STU-BR-19.
  const duplicate = await draft({
    full_name: 'Aarav Sharma',
    date_of_birth: '2014-03-14',
    gender: 'male',
    grade_id: gradeIds.grade_7,
  });
  await insert('student_draft_guardians', {
    school_id: schoolId,
    draft_id: duplicate,
    position: 1,
    relationship: 'mother',
    parent_id: parentIds.sharma,
  });
}

async function seedImport({ insert }, { schoolId, by, sessions }) {
  const imported = STUDENTS.filter((s) => s[4] === 'imported').length;
  const importId = await insert('student_imports', {
    school_id: schoolId,
    academic_session_id: sessions.current.id,
    created_by_user_id: by,
    file_name: 'sample-students.csv',
    status: 'finished',
    total_rows: imported + 2, // the rows of the file without its header line
    processed_rows: imported + 2,
    imported_rows: imported,
    checked_at: new Date(),
    finished_at: new Date(),
  });
  // The line in the file: the headers are line 1, the imported students lines 2 to 13.
  for (const [row, name, column, value, message] of [
    [14, 'Esha Verma', 'parent_mobile', '12345', 'Sample error: the mobile number is not valid.'],
    [15, 'Om Verma', 'section', 'G', 'Sample error: this section does not exist.'],
  ]) {
    await insert('student_import_errors', {
      import_id: importId,
      row_in_file: row,
      student_name: name,
      column_name: column,
      value_in_file: value,
      message,
    });
  }
}

// A second school with its own grade, section and 2 students. One of its parents has the same mobile
// as a parent of the first school, and its first student the same name and date of birth.
async function seedSecondSchool(db, passwordHash, session, started) {
  const { insert } = db;
  const schoolId = await insert('schools', SECOND_SCHOOL);
  const sessionId = await insert('academic_sessions', {
    school_id: schoolId,
    ...session,
    is_current: 1,
  });
  const account = (role, n, fullName, email, mobile) =>
    insertAccount(
      db,
      schoolId,
      role,
      { fullName, email, staffId: `RVS-STF-000${n}`, mobile },
      passwordHash,
    );
  const by = await account(
    'school_admin',
    1,
    'Riverside School Admin',
    'school.admin@riverside.example',
    '+919000000301',
  );
  const teacher = await account(
    'teacher',
    2,
    'Riverside Teacher',
    'teacher@riverside.example',
    null,
  );
  const gradeId = await insert('grades', { school_id: schoolId, level: 'grade_7' });
  const sectionId = await insert('sections', {
    school_id: schoolId,
    grade_id: gradeId,
    academic_session_id: sessionId,
    name: 'A',
    class_teacher_user_id: teacher,
  });
  const parentId = await insert('parents', {
    school_id: schoolId,
    full_name: 'Riverside Parent',
    mobile: '+919000000201',
    address: '1 River Street, Sample Nagar',
  });
  const year = session.starts_on.slice(0, 4);
  for (const [i, name] of ['Aarav Sharma', 'Riverside Student'].entries()) {
    const studentId = await insert('students', {
      school_id: schoolId,
      admission_session_id: sessionId,
      admission_number: `${SECOND_SCHOOL.code}-${year}-000${i + 1}`,
      full_name: name,
      date_of_birth: '2014-03-14',
      gender: 'male',
      nationality: 'IN',
      admission_date: started,
      last_changed_by_user_id: by,
    });
    await insert('student_guardians', {
      school_id: schoolId,
      student_id: studentId,
      parent_id: parentId,
      relationship: 'guardian',
      app_access_slot: 1,
      last_changed_by_user_id: by,
    });
    await insert('student_enrolments', {
      school_id: schoolId,
      student_id: studentId,
      section_id: sectionId,
      roll_number: i + 1,
      starts_on: started,
      placed_by_user_id: by,
    });
  }
  await insert('school_counters', {
    school_id: schoolId,
    counter: 'admission',
    year,
    last_number: 2,
  });
}

module.exports = {
  sampleDay,
  SECOND_SCHOOL,
  SECTIONS,
  STUDENTS,

  async up(queryInterface) {
    const q = queryInterface.sequelize;
    authSample.assertSampleTarget(q.config.database);
    // The one rule for names (STU-BR-91), also here: shared/ is an ES module.
    const { cleanName, isAcceptableName } = await import('@real-estate/shared');
    const cleaned = (name) => {
      if (!isAcceptableName(cleanName(name))) throw new Error(`Sample name refused: ${name}`);
      return cleanName(name);
    };
    let files = [];
    try {
      await q.transaction(async (transaction) => {
        const db = writer(q, transaction, cleaned);
        const { run, insert } = db;
        const [[school]] = await run(
          'SELECT id, code, time_zone AS timeZone, UTC_TIMESTAMP() AS now FROM schools WHERE slug = ?',
          [authSample.SCHOOL.slug],
        );
        if (!school) {
          throw new Error(
            'students-dev-sample needs the auth sample: run "npm run db:seed:sample".',
          );
        }
        const [accounts] = await run(
          `SELECT id, email, password_hash AS passwordHash FROM users
           WHERE school_id = ? AND email IN (?)`,
          [school.id, ['school.admin@greenfield.example', 'teacher@greenfield.example']],
        );
        const accountOf = (email) =>
          accounts.find((a) => a.email === `${email}@greenfield.example`);
        const by = accountOf('school.admin').id;
        // The new accounts get the password of the sample teacher (SEED_DEV_PASSWORD), or none.
        const { passwordHash } = accountOf('teacher');
        const [[current]] = await run(
          `SELECT id, name, starts_on, ends_on FROM academic_sessions
           WHERE school_id = ? AND is_current = 1`,
          [school.id],
        );
        const today = sampleDay(dateInZone(new Date(school.now), school.timeZone), current);
        const sessions = {
          current,
          next: {
            ...NEXT_SESSION,
            id: await insert('academic_sessions', { school_id: school.id, ...NEXT_SESSION }),
          },
        };

        const teacherIds = [accountOf('teacher').id];
        for (const teacher of TEACHERS) {
          teacherIds.push(await insertAccount(db, school.id, 'teacher', teacher, passwordHash));
        }
        const gradeIds = {};
        for (const level of GRADES) {
          gradeIds[level] = await insert('grades', { school_id: school.id, level });
        }
        const sectionIds = {};
        for (const [key, [grade, name, isNext, capacity, teacher]] of Object.entries(SECTIONS)) {
          sectionIds[key] = await insert('sections', {
            school_id: school.id,
            grade_id: gradeIds[grade],
            academic_session_id: (isNext ? sessions.next : current).id,
            name,
            capacity,
            class_teacher_user_id: teacherIds[teacher],
          });
        }

        const context = { schoolId: school.id, code: school.code, by, sessions, sectionIds, today };
        const made = await seedStudents(db, context);
        files = made.files;
        await seedDrafts(db, { ...context, ...made, gradeIds });
        await seedImport(db, context);
        await seedSecondSchool(
          db,
          passwordHash,
          { name: current.name, starts_on: current.starts_on, ends_on: current.ends_on },
          addDays(today, -60),
        );
        for (const file of files) {
          await fs.mkdir(path.dirname(studentFilePath(file)), { recursive: true });
          await fs.writeFile(studentFilePath(file), file.content);
        }
      });
    } catch (error) {
      await deleteStudentFiles(files);
      throw error;
    }
  },

  // Removes every students row of the two sample schools, also what was registered through the app,
  // and the accounts, session and school that `up` added. Run before the undo of the auth sample.
  async down(queryInterface) {
    const q = queryInterface.sequelize;
    authSample.assertSampleTarget(q.config.database);
    const files = await q.transaction(async (transaction) => {
      const { run } = writer(q, transaction);
      const [schools] = await run('SELECT id, slug FROM schools WHERE slug IN (?)', [
        [authSample.SCHOOL.slug, SECOND_SCHOOL.slug],
      ]);
      const removed = await deleteStudentsData(
        run,
        schools.map((s) => s.id),
      );
      const first = schools.find((s) => s.slug === authSample.SCHOOL.slug);
      if (first) {
        await run('DELETE FROM users WHERE school_id = ? AND email IN (?)', [
          first.id,
          TEACHERS.map((teacher) => teacher.email),
        ]);
        await run('DELETE FROM academic_sessions WHERE school_id = ? AND name = ?', [
          first.id,
          NEXT_SESSION.name,
        ]);
      }
      const second = schools.find((s) => s.slug === SECOND_SCHOOL.slug);
      if (second) {
        for (const table of ['auth_events', 'users', 'academic_sessions']) {
          await run(`DELETE FROM ${table} WHERE school_id = ?`, [second.id]);
        }
        await run('DELETE FROM schools WHERE id = ?', [second.id]);
      }
      return removed;
    });
    await deleteStudentFiles(files);
  },
};
