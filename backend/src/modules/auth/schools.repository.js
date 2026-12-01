import { SCHOOL_STATUSES } from '@real-estate/shared';
import { models } from '../../models/index.js';

const { School, AcademicSession } = models;
const [ACTIVE] = SCHOOL_STATUSES;

// The active school with this slug (uq_schools_slug), as a plain object, or null. An inactive
// school is treated as unknown (AUTH-BR-29, DB-Q-02).
export const findActiveSchoolBySlug = (slug) =>
  School.findOne({ where: { slug, status: ACTIVE }, raw: true });

// Name of the school's current academic session, or null when it has none (AUTH-BR-31). Uses the
// generated column current_school_id and its unique index (not declared on the model, read only).
export const findCurrentSessionName = async (schoolId) => {
  const row = await AcademicSession.findOne({
    attributes: ['name'],
    where: { current_school_id: schoolId },
    raw: true,
  });
  return row?.name ?? null;
};
