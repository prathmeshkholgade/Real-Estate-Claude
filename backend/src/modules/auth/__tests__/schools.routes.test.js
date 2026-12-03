// GET /api/schools/current/branding (AUTH-001, AUTH-BR-29..31) and the portal middleware against the
// *_test database. Each test creates its own schools (slugs prefixed "tc-") and deletes them after,
// so it never depends on, or collides with, the sample seed data. AUTH-TC-070..073, 075.
import express, { Router } from 'express';
import request from 'supertest';
import { afterAll, afterEach, describe, expect, test } from '@jest/globals';
import { ERROR_CODES } from '@real-estate/shared';
import { createApp } from '../../../app.js';
import { env } from '../../../config/env.js';
import { models, sequelize } from '../../../models/index.js';
import { createPortalResolver } from '../portal.middleware.js';

const { School, AcademicSession } = models;
const app = createApp();
const BRANDING = '/api/schools/current/branding';
const hostOf = (slug) => `${slug}.${env.APP_BASE_DOMAIN}`;

const created = [];
let n = 0;
const makeSchool = async (fields = {}) => {
  n += 1;
  const letters = String.fromCharCode(65 + Math.floor(n / 26), 65 + (n % 26));
  const school = await School.create({
    slug: `tc-brand-${Date.now().toString(36)}-${n}`,
    code: `TCB${letters}`,
    name: 'Test Branding School',
    shortName: 'Test Branding',
    ...fields,
  });
  created.push(school.id);
  return school;
};
const addSession = (schoolId, name, isCurrent) =>
  AcademicSession.create({
    schoolId,
    name,
    startsOn: `${name.slice(0, 4)}-04-01`,
    endsOn: `${name.slice(5)}-03-31`,
    isCurrent,
  });

afterEach(async () => {
  if (!created.length) return;
  const ids = created.splice(0);
  await AcademicSession.destroy({ where: { schoolId: ids } });
  await School.destroy({ where: { id: ids } });
});
afterAll(() => sequelize.close());

const schoolNotFound = {
  success: false,
  error: { code: 'SCHOOL_NOT_FOUND', message: ERROR_CODES.SCHOOL_NOT_FOUND.message },
};

describe('GET /api/schools/current/branding (AUTH-TC-071)', () => {
  test('returns exactly the public branding of the host school, with its current session', async () => {
    const school = await makeSchool({
      primaryColor: '#0A5C36',
      portalDescription: 'School administration portal.',
      accessNote: 'Need access? Ask your administrator.',
      timeZone: 'Asia/Kolkata',
    });
    await addSession(school.id, '2025–2026', false);
    await addSession(school.id, '2026–2027', true);

    const res = await request(app).get(BRANDING).set('Host', hostOf(school.slug));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: {
        slug: school.slug,
        name: 'Test Branding School',
        shortName: 'Test Branding',
        logoUrl: null,
        primaryColor: '#0A5C36',
        portalDescription: 'School administration portal.',
        accessNote: 'Need access? Ask your administrator.',
        currentSession: { name: '2026–2027' },
      },
    });
  });

  test('a school without a current session (or texts) gets nulls, never a session label', async () => {
    const school = await makeSchool();
    await addSession(school.id, '2025–2026', false);

    const res = await request(app)
      .get(BRANDING)
      .set('Host', `${hostOf(school.slug)}:5173`);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      slug: school.slug,
      name: 'Test Branding School',
      shortName: 'Test Branding',
      logoUrl: null,
      primaryColor: '#1F6FEB',
      portalDescription: null,
      accessNote: null,
      currentSession: null,
    });
  });

  test('a stored logo path gives logoUrl null until uploads are served, never the path field', async () => {
    const school = await makeSchool({ logoPath: 'schools/logo-1.png' });
    const res = await request(app).get(BRANDING).set('Host', hostOf(school.slug));
    expect(res.status).toBe(200);
    expect(res.body.data.logoUrl).toBeNull();
    expect(res.body.data).not.toHaveProperty('logoPath');
  });

  test('an inactive school answers 404 SCHOOL_NOT_FOUND', async () => {
    const school = await makeSchool({ status: 'inactive' });
    const res = await request(app).get(BRANDING).set('Host', hostOf(school.slug));
    expect(res.status).toBe(404);
    expect(res.body).toEqual(schoolNotFound);
  });

  test.each([
    ['an unknown slug', () => hostOf('tc-no-such-school')],
    ['the platform portal', () => hostOf('admin')],
    ['a reserved slug', () => hostOf('www')],
    ['a malformed slug', () => hostOf('bad_slug')],
    ['an IP address', () => '127.0.0.1:5000'],
    ['another domain', () => 'greenfield.example.org'],
  ])('%s answers 404 SCHOOL_NOT_FOUND', async (_label, host) => {
    const res = await request(app).get(BRANDING).set('Host', host());
    expect(res.status).toBe(404);
    expect(res.body).toEqual(schoolNotFound);
  });

  test('X-Forwarded-Host is ignored: the Host header decides the school', async () => {
    const school = await makeSchool();
    const res = await request(app)
      .get(BRANDING)
      .set('Host', hostOf('tc-no-such-school'))
      .set('X-Forwarded-Host', hostOf(school.slug));
    expect(res.status).toBe(404);
  });

  test('is public: no token or cookie needed, and none is set', async () => {
    const school = await makeSchool();
    const res = await request(app).get(BRANDING).set('Host', hostOf(school.slug));
    expect(res.status).toBe(200);
    expect(res.headers['set-cookie']).toBeUndefined();
  });
});

describe('portal middleware with the database (AUTH-TC-070)', () => {
  // A tiny app that reports what the middleware resolved, with explicit settings so the default
  // school case can be tested whatever backend/.env says.
  const probe = (options) => {
    const a = express();
    a.get('/portal', createPortalResolver({ baseDomain: 'localhost', ...options }), (req, res) =>
      res.json({ kind: req.portal.kind, slug: req.portal.school?.slug ?? null }),
    );
    return a;
  };

  test('a school host resolves to the active school row', async () => {
    const school = await makeSchool();
    const res = await request(probe()).get('/portal').set('Host', `${school.slug}.localhost`);
    expect(res.body).toEqual({ kind: 'school', slug: school.slug });
  });

  test('the bare host uses DEFAULT_SCHOOL_SLUG outside production, and nothing in production', async () => {
    const school = await makeSchool();
    const dev = probe({ defaultSlug: school.slug, isProduction: false });
    const prod = probe({ defaultSlug: school.slug, isProduction: true });
    expect((await request(dev).get('/portal').set('Host', 'localhost:5000')).body).toEqual({
      kind: 'school',
      slug: school.slug,
    });
    expect((await request(prod).get('/portal').set('Host', 'localhost')).body).toEqual({
      kind: 'none',
      slug: null,
    });
  });

  test('admin host is the platform portal without a school; unknown and inactive are none', async () => {
    const inactive = await makeSchool({ status: 'inactive' });
    const app2 = probe();
    expect((await request(app2).get('/portal').set('Host', 'admin.localhost')).body).toEqual({
      kind: 'platform',
      slug: null,
    });
    expect((await request(app2).get('/portal').set('Host', 'tc-unknown-x.localhost')).body).toEqual(
      { kind: 'none', slug: null },
    );
    expect(
      (await request(app2).get('/portal').set('Host', `${inactive.slug}.localhost`)).body,
    ).toEqual({ kind: 'none', slug: null });
  });
});

describe('trust proxy setting (AUTH-TC-075)', () => {
  const ipRoute = Router().get('/__test/ip', (req, res) => res.json({ ip: req.ip }));
  const off = createApp({ extraRoutes: ipRoute });
  const on = createApp({ extraRoutes: ipRoute, trustProxy: 1 });

  test('off (the default): X-Forwarded-Host and X-Forwarded-For are ignored', async () => {
    expect(env.TRUST_PROXY).toBe(false);
    const school = await makeSchool();
    const branding = await request(off)
      .get(BRANDING)
      .set('Host', hostOf('tc-no-such-school'))
      .set('X-Forwarded-Host', hostOf(school.slug));
    expect(branding.status).toBe(404);
    const ip = await request(off).get('/api/__test/ip').set('X-Forwarded-For', '203.0.113.7');
    expect(ip.body.ip).not.toBe('203.0.113.7');
  });

  test('on (1 hop): the forwarded host picks the school and the forwarded IP is req.ip', async () => {
    const school = await makeSchool();
    const branding = await request(on)
      .get(BRANDING)
      .set('Host', 'internal-upstream:5000')
      .set('X-Forwarded-Host', hostOf(school.slug));
    expect(branding.status).toBe(200);
    expect(branding.body.data.slug).toBe(school.slug);
    const ip = await request(on).get('/api/__test/ip').set('X-Forwarded-For', '203.0.113.7');
    expect(ip.body.ip).toBe('203.0.113.7');
  });

  // Pins Express's current behaviour (AUTH-TC-102): with trust proxy on, req.host is the FIRST
  // value of X-Forwarded-Host as received. If a proxy appended its host to a client's header, the
  // client's value would win, so the proxy must overwrite the header (docs/ARCHITECTURE.md).
  test('on: a comma-separated X-Forwarded-Host uses its first value as sent', async () => {
    const first = await makeSchool();
    const second = await makeSchool();
    const res = await request(on)
      .get(BRANDING)
      .set('Host', 'internal-upstream:5000')
      .set('X-Forwarded-Host', `${hostOf(first.slug)}, ${hostOf(second.slug)}`);
    expect(res.status).toBe(200);
    expect(res.body.data.slug).toBe(first.slug);
  });

  test('on: "evil-school.localhost, real.localhost" resolves the first, unknown school -> 404', async () => {
    const real = await makeSchool();
    const res = await request(on)
      .get(BRANDING)
      .set('Host', 'internal-upstream:5000')
      .set('X-Forwarded-Host', `${hostOf('evil-school')}, ${hostOf(real.slug)}`);
    expect(res.status).toBe(404);
    expect(res.body).toEqual(schoolNotFound);
  });
});
