import { AppError } from '../../utils/AppError.js';
import { findCurrentSessionName } from './schools.repository.js';

// Public URL of the school logo. Always null for now: nothing serves uploads yet (the School
// settings module will), so a stored logo_path would give a broken image. TODO(school settings):
// return the served URL of `logoPath` once uploads are served (docs/ARCHITECTURE.md).
export const logoUrlOf = (_logoPath) => null;

/**
 * Public branding of the portal's school (AUTH-BR-30/31, contract in docs/modules/auth/README.md):
 * { slug, name, shortName, logoUrl, primaryColor, portalDescription, accessNote, currentSession }
 * and nothing else. No school (unknown, inactive, platform portal) -> 404 SCHOOL_NOT_FOUND.
 */
export const getBranding = async (portal) => {
  if (portal?.kind !== 'school' || !portal.school) throw new AppError('SCHOOL_NOT_FOUND');
  const { school } = portal;
  const sessionName = await findCurrentSessionName(school.id);
  return {
    slug: school.slug,
    name: school.name,
    shortName: school.shortName,
    logoUrl: logoUrlOf(school.logoPath),
    primaryColor: school.primaryColor,
    portalDescription: school.portalDescription ?? null,
    accessNote: school.accessNote ?? null,
    currentSession: sessionName ? { name: sessionName } : null,
  };
};
