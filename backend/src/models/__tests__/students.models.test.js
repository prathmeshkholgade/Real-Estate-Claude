// The models and the shared limits of the students module equal the migrated database: columns, types,
// lengths, NULL, defaults and associations. Test cases: docs/execution/students/TEST-CASES.md.
import { afterAll, afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { DataTypes } from 'sequelize';
import { LIMITS } from '@real-estate/shared';
import { models, sequelize } from '../index.js';
import { errorOf, makeFixtures, sequelizeRun } from '../../test/studentsFixtures.js';

const TABLES = {
  grades: 'Grade',
  sections: 'Section',
  parents: 'Parent',
  students: 'Student',
  student_guardians: 'StudentGuardian',
  student_enrolments: 'StudentEnrolment',
  student_transfers: 'StudentTransfer',
  student_drafts: 'StudentDraft',
  student_draft_guardians: 'StudentDraftGuardian',
  student_documents: 'StudentDocument',
  student_imports: 'StudentImport',
  student_import_errors: 'StudentImportError',
  school_counters: 'SchoolCounter',
};

let t;
let f;
beforeEach(async () => {
  t = await sequelize.transaction();
  f = makeFixtures(sequelizeRun(sequelize, t));
});
afterEach(async () => {
  await t.rollback();
});
afterAll(async () => {
  await sequelize.close();
});

const columnsOf = async () => {
  const [rows] = await sequelize.query(
    `SELECT TABLE_NAME AS tbl, COLUMN_NAME AS col, COLUMN_TYPE AS type, IS_NULLABLE AS nullable,
            COLUMN_DEFAULT AS def, EXTRA AS extra, CHARACTER_SET_NAME AS charset,
            CHARACTER_MAXIMUM_LENGTH AS len
     FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (?)`,
    { replacements: [Object.keys(TABLES)] },
  );
  return rows;
};
const isGenerated = (column) => /VIRTUAL GENERATED/.test(column.extra);
// The type a model writes, in the words of information_schema.
const typeOf = (attribute) => {
  if (attribute.type instanceof DataTypes.ENUM) {
    return `enum(${attribute.values.map((value) => `'${value}'`).join(',')})`.toLowerCase();
  }
  const type = typeof attribute.type === 'string' ? attribute.type : attribute.type.toSql();
  return type
    .toLowerCase()
    .replace(/ character set ascii collate ascii_bin/, '')
    .replace(/^integer/, 'int')
    .replace(/, /g, ',');
};

describe('students models = database', () => {
  it('STU-TC-081 the models declare exactly the columns, types and NULL of the database, without the generated ones', async () => {
    const inDb = (await columnsOf())
      .filter((c) => !isGenerated(c))
      .map(
        (c) =>
          `${c.tbl}.${c.col} ${c.type.toLowerCase()} ${c.nullable === 'YES' ? 'null' : 'not null'}`,
      );
    const inModels = Object.entries(TABLES).flatMap(([table, name]) => {
      expect(models[name].getTableName()).toBe(table);
      return Object.values(models[name].getAttributes())
        .filter((a) => !(a.type instanceof DataTypes.VIRTUAL))
        .map((a) => {
          const required = a.allowNull === false || a.primaryKey;
          return `${table}.${a.field} ${typeOf(a)} ${required ? 'not null' : 'null'}`;
        });
    });
    expect(inModels.sort()).toEqual(inDb.sort());
  });

  it('STU-TC-082 the generated columns are VIRTUAL and in no model; storage keys are ASCII', async () => {
    const columns = await columnsOf();
    expect(
      columns
        .filter(isGenerated)
        .map((c) => `${c.tbl}.${c.col}`)
        .sort(),
    ).toEqual([
      'student_documents.report_card_key',
      'student_enrolments.held_roll_number',
      'student_enrolments.open_student_id',
      'student_transfers.open_student_id',
    ]);
    expect(
      columns
        .filter((c) => c.charset === 'ascii')
        .map((c) => `${c.tbl}.${c.col}`)
        .sort(),
    ).toEqual(['student_documents.storage_key', 'student_imports.storage_key']);
  });

  it('STU-TC-083 the defaults of the models equal the defaults of the database', async () => {
    const inDb = Object.fromEntries(
      (await columnsOf())
        .filter((c) => c.def !== null && !['created_at', 'updated_at'].includes(c.col))
        .map((c) => [`${c.tbl}.${c.col}`, c.def]),
    );
    const inModels = {};
    for (const [table, name] of Object.entries(TABLES)) {
      for (const a of Object.values(models[name].getAttributes())) {
        if (a.defaultValue === undefined || a.defaultValue === null) continue;
        const value = a.defaultValue.val ?? a.defaultValue;
        inModels[`${table}.${a.field}`] = String(
          typeof value === 'boolean' ? Number(value) : value,
        );
      }
    }
    expect(inModels).toEqual(inDb);
    expect(Object.keys(inDb)).toHaveLength(16);
  });

  it('STU-TC-084 every shared limit equals the column length or the CHECK of the database', async () => {
    const length = Object.fromEntries(
      (await columnsOf()).map((c) => [`${c.tbl}.${c.col}`, Number(c.len)]),
    );
    const L = LIMITS.students;
    const A = LIMITS.auth;
    const expected = {
      'parents.full_name': A.fullNameMax,
      'parents.mobile': A.mobileMax,
      'parents.email': A.emailMax,
      'parents.occupation': L.occupationMax,
      'parents.address': L.addressMax,
      'students.full_name': A.fullNameMax,
      'students.admission_number': A.schoolCodeMax + '-2026-0001'.length,
      'students.previous_school': L.previousSchoolMax,
      'students.medical_note': L.medicalNoteMax,
      'student_transfers.new_school': L.newSchoolMax,
      'student_drafts.full_name': A.fullNameMax,
      'student_drafts.previous_school': L.previousSchoolMax,
      'student_draft_guardians.full_name': A.fullNameMax,
      'student_draft_guardians.mobile': A.mobileMax,
      'student_draft_guardians.email': A.emailMax,
      'student_draft_guardians.occupation': L.occupationMax,
      'student_draft_guardians.address': L.addressMax,
      'student_documents.file_name': L.fileNameMax,
      'student_imports.file_name': L.fileNameMax,
    };
    for (const [column, max] of Object.entries(expected)) {
      expect([column, length[column]]).toEqual([column, max]);
    }
    const school = await f.school();
    const gradeId = await f.grade(school);
    const capacity = (value, name) =>
      errorOf(f.section(school, gradeId, { name, capacity: value }));
    expect(await capacity(L.sectionCapacityMin, 'A')).toBe('no error');
    expect(await capacity(L.sectionCapacityMax, 'B')).toBe('no error');
    expect(await capacity(L.sectionCapacityMin - 1, 'C')).toMatch(/chk_sections_capacity/);
    expect(await capacity(L.sectionCapacityMax + 1, 'C')).toMatch(/chk_sections_capacity/);
    expect(models.Section.getAttributes().capacity.defaultValue).toBe(L.sectionCapacityDefault);
    const size = (value) => errorOf(f.document(school, { size_bytes: value }));
    expect(await size(L.documentMaxBytes)).toBe('no error');
    expect(await size(L.documentMaxBytes + 1)).toMatch(/chk_student_documents_size/);
    const card = (year) =>
      errorOf(f.document(school, { document_type: 'report_card', report_card_year: year }));
    expect(await card(L.reportCardYearMin)).toBe('no error');
    expect(await card(L.reportCardYearMax)).toBe('no error');
    expect(await card(L.reportCardYearMin - 1)).toMatch(/chk_student_documents_report_card_year_r/);
    expect(await card(L.reportCardYearMax + 1)).toMatch(/chk_student_documents_report_card_year_r/);
    const total = (value) => errorOf(f.import(school, { total_rows: value }));
    expect(await total(L.importMaxRows)).toBe('no error');
    expect(await total(L.importMaxRows + 1)).toMatch(/chk_student_imports_rows/);
  });

  it('STU-TC-085 the models write and read every table, and every association loads its rows', async () => {
    const options = { transaction: t };
    const school = await f.school();
    const ids = { schoolId: school.id };
    const by = school.userId;
    const teacher = await f.user(school.id);
    const grade = await models.Grade.create({ ...ids, level: 'grade_7' }, options);
    const section = await models.Section.create(
      {
        ...ids,
        gradeId: grade.id,
        academicSessionId: school.sessionId,
        name: 'A',
        classTeacherUserId: teacher,
      },
      options,
    );
    const parent = await models.Parent.create(
      { ...ids, fullName: 'Meera Rao', mobile: '+919800000001', lastChangedByUserId: by },
      options,
    );
    const student = await models.Student.create(
      {
        ...ids,
        admissionSessionId: school.sessionId,
        admissionNumber: 'GIS-2026-0001',
        fullName: 'Asha Rao',
        dateOfBirth: '2014-03-14',
        gender: 'female',
        admissionDate: '2026-12-03',
        lastChangedByUserId: by,
      },
      options,
    );
    await models.StudentGuardian.create(
      {
        ...ids,
        studentId: student.id,
        parentId: parent.id,
        relationship: 'mother',
        appAccessSlot: 1,
        lastChangedByUserId: by,
      },
      options,
    );
    await models.StudentEnrolment.create(
      {
        ...ids,
        studentId: student.id,
        sectionId: section.id,
        rollNumber: 1,
        startsOn: '2026-12-03',
        placedByUserId: by,
      },
      options,
    );
    await models.StudentTransfer.create(
      {
        ...ids,
        studentId: student.id,
        lastDay: '2027-01-31',
        reason: 'other',
        confirmedByUserId: by,
        cancelledAt: new Date(),
        cancelledByUserId: by,
      },
      options,
    );
    const file = {
      ...ids,
      documentType: 'birth_certificate',
      fileName: 'a.pdf',
      fileType: 'pdf',
      sizeBytes: 10,
      uploadedByUserId: by,
    };
    await models.StudentDocument.create(
      {
        ...file,
        studentId: student.id,
        storageKey: '00000000-0000-4000-8000-000000000001',
        verifiedAt: new Date(),
        verifiedByUserId: by,
      },
      options,
    );
    const draft = await models.StudentDraft.create(
      {
        ...ids,
        fullName: 'Draft Child',
        academicSessionId: school.sessionId,
        gradeId: grade.id,
        sectionId: section.id,
        lastChangedByUserId: by,
      },
      options,
    );
    await models.StudentDraftGuardian.create(
      { ...ids, draftId: draft.id, position: 1, parentId: parent.id },
      options,
    );
    await models.StudentDocument.create(
      { ...file, draftId: draft.id, storageKey: '00000000-0000-4000-8000-000000000002' },
      options,
    );
    const job = await models.StudentImport.create(
      { ...ids, academicSessionId: school.sessionId, fileName: 'a.csv', createdByUserId: by },
      options,
    );
    await models.StudentImportError.create(
      { importId: job.id, rowInFile: 2, columnName: 'parent_mobile', message: 'Wrong' },
      options,
    );
    await models.SchoolCounter.create(
      { ...ids, counter: 'admission', year: 2026, lastNumber: 1 },
      options,
    );

    // Every association of every new model, loaded one by one, finds the row made above.
    let loaded = 0;
    for (const name of Object.values(TABLES)) {
      for (const as of Object.keys(models[name].associations)) {
        const found = await models[name].findAll({ ...options, where: {}, include: [as] });
        const linked = found.filter((r) => (Array.isArray(r[as]) ? r[as].length : r[as]));
        expect([`${name}.${as}`, linked.length > 0]).toEqual([`${name}.${as}`, true]);
        loaded += 1;
      }
    }
    expect(loaded).toBeGreaterThan(35);
    const read = await models.StudentGuardian.findOne({
      ...options,
      where: { studentId: student.id },
    });
    expect([read.isPrimaryContact, read.hasAppAccess]).toEqual([true, true]);
    const fresh = await student.reload(options);
    expect([fresh.version, fresh.guardiansVersion, fresh.dateOfBirth]).toEqual([
      1,
      1,
      '2014-03-14',
    ]);
    expect(Math.abs(fresh.lastChangedAt.getTime() - Date.now())).toBeLessThan(5 * 60_000);
  });
});
