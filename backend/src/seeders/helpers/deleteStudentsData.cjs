'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { backendRoot } = require('../../config/loadEnv.cjs');

/**
 * Deletes every students-module row of the given schools, children first, and returns the files that
 * no row names any more: pass them to deleteStudentFiles after the commit. The keys of this module
 * are ON DELETE RESTRICT, so this must run before a school, its accounts or its sessions can be
 * deleted. Only for the undo of the sample seeders and for tests (synthetic schools): no rule of the
 * product deletes a student.
 *
 * run(sql, params) executes one statement with ? placeholders inside the caller's transaction and
 * returns [rows]: a mysql2 connection's query, or a small wrapper around sequelize.query.
 */
async function deleteStudentsData(run, schoolIds) {
  if (schoolIds.length === 0) return [];
  const [files] = await run(
    `SELECT storage_key AS storageKey, CAST(file_type AS CHAR) AS extension FROM student_documents
     WHERE school_id IN (?)
     UNION ALL
     SELECT storage_key, 'csv' FROM student_imports
     WHERE school_id IN (?) AND storage_key IS NOT NULL`,
    [schoolIds, schoolIds],
  );
  for (const table of [
    'guardian_unlinkings', // parents module
    'student_imports', // student_import_errors go with them (CASCADE)
    'student_documents',
    'student_drafts', // student_draft_guardians go with them (CASCADE)
    'student_transfers',
    'student_enrolments',
    'student_guardians',
    'students',
    'parents',
    'sections',
    'grades',
    'school_counters',
  ]) {
    await run(`DELETE FROM ${table} WHERE school_id IN (?)`, [schoolIds]);
  }
  return files;
}

/**
 * Where a student file is kept: UPLOAD_DIR/students/<storage key>.<extension>, never public. Refuses a
 * key or extension that would lead out of that folder.
 */
const studentFilePath = ({ storageKey, extension }) => {
  const folder = path.resolve(backendRoot, process.env.UPLOAD_DIR || 'uploads', 'students');
  const file = path.resolve(folder, `${storageKey}.${extension}`);
  const isUuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(storageKey);
  if (!isUuid || !/^(pdf|jpg|png|csv)$/.test(extension) || path.dirname(file) !== folder) {
    throw new Error('A student file has a storage key or extension that is not allowed.');
  }
  return file;
};

async function deleteStudentFiles(files) {
  for (const file of files) await fs.rm(studentFilePath(file), { force: true });
}

module.exports = { deleteStudentFiles, deleteStudentsData, studentFilePath };
