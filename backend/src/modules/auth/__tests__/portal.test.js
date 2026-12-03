// Host -> portal resolution (DEC-002, AUTH-BR-29). AUTH-TC-069 (parsing), AUTH-TC-073 (production),
// AUTH-TC-103 (requireSchoolPortal).
import { describe, expect, jest, test } from '@jest/globals';
import { parsePortalHost, requireSchoolPortal } from '../portal.middleware.js';

const dev = { baseDomain: 'localhost', defaultSlug: 'greenfield', isProduction: false };
const prod = { baseDomain: 'schools.example', defaultSlug: undefined, isProduction: true };

describe('parsePortalHost (AUTH-TC-069)', () => {
  test.each([
    ['greenfield.localhost', 'greenfield'],
    ['greenfield.localhost:5173', 'greenfield'],
    ['GreenField.LocalHost:5000', 'greenfield'],
    ['greenfield.localhost.', 'greenfield'],
    ['st-marys-2.localhost', 'st-marys-2'],
    ['a.localhost', 'a'],
  ])('%s is the school portal of "%s"', (host, slug) => {
    expect(parsePortalHost(host, dev)).toEqual({ kind: 'school', slug });
  });

  test('admin.<base domain> is the platform portal, in every environment', () => {
    expect(parsePortalHost('admin.localhost:5173', dev)).toEqual({ kind: 'platform' });
    expect(parsePortalHost('admin.schools.example', prod)).toEqual({ kind: 'platform' });
  });

  test('the bare base domain uses DEFAULT_SCHOOL_SLUG outside production only', () => {
    expect(parsePortalHost('localhost:5000', dev)).toEqual({ kind: 'school', slug: 'greenfield' });
    expect(parsePortalHost('localhost', { ...dev, defaultSlug: undefined })).toEqual({
      kind: 'none',
    });
    expect(parsePortalHost('schools.example', prod)).toEqual({ kind: 'none' });
    // Even if a default slug somehow reached production, it is ignored there.
    expect(parsePortalHost('schools.example', { ...prod, defaultSlug: 'greenfield' })).toEqual({
      kind: 'none',
    });
  });

  test('production school hosts resolve on the production base domain', () => {
    expect(parsePortalHost('greenfield.schools.example', prod)).toEqual({
      kind: 'school',
      slug: 'greenfield',
    });
  });

  test.each([
    ['www.localhost', 'reserved slug'],
    ['api.localhost', 'reserved slug'],
    ['-bad.localhost', 'leading hyphen'],
    ['bad-.localhost', 'trailing hyphen'],
    ['green_field.localhost', 'underscore'],
    [`${'a'.repeat(64)}.localhost`, '64 characters'],
    ['a.b.localhost', 'two labels'],
    ['admin.greenfield.localhost', 'two labels'],
    ['greenfield.otherdomain.com', 'other domain'],
    ['greenfieldlocalhost', 'suffix without a dot'],
    ['.localhost', 'empty label'],
    ['127.0.0.1:5000', 'IP address'],
    ['[::1]:5000', 'IPv6 address'],
    ['', 'empty Host'],
    [undefined, 'no Host header'],
  ])('%s resolves to no school (%s)', (host) => {
    expect(parsePortalHost(host, dev)).toEqual({ kind: 'none' });
  });

  test('63 characters is the longest slug accepted', () => {
    const slug = `a${'b'.repeat(61)}c`;
    expect(parsePortalHost(`${slug}.localhost`, dev)).toEqual({ kind: 'school', slug });
  });
});

describe('requireSchoolPortal (AUTH-TC-103)', () => {
  const school = { id: 1, slug: 'greenfield' };

  test('a school portal goes on to the next handler', () => {
    const next = jest.fn();
    requireSchoolPortal({ portal: { kind: 'school', school } }, {}, next);
    expect(next).toHaveBeenCalledWith();
  });

  test.each([
    ['the platform portal', { kind: 'platform', school: null }],
    ['no school (unknown, inactive, bad host)', { kind: 'none', school: null }],
    ['a school portal without a row', { kind: 'school', school: null }],
    ['no req.portal (resolvePortal not run)', undefined],
  ])('%s -> 404 SCHOOL_NOT_FOUND, next not called', (_label, portal) => {
    const next = jest.fn();
    let thrown;
    try {
      requireSchoolPortal({ portal }, {}, next);
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toMatchObject({ code: 'SCHOOL_NOT_FOUND', status: 404 });
    expect(next).not.toHaveBeenCalled();
  });
});
