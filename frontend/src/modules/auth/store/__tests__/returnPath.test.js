// AUTH-006 review: the page to return to after sign-in, from location.state.from. Only a same-app
// path (no open redirect), only { pathname, search }, Home by default.
import { HOME_PAGE, returnFromOf, returnPathOf } from '../returnPath.js';

describe('returnFromOf / returnPathOf (AUTH-006 review)', () => {
  test('a same-app path keeps only pathname and search', () => {
    const location = {
      pathname: '/students',
      search: '?page=2',
      hash: '#top',
      state: { secret: 1 },
      key: 'abc',
    };
    expect(returnFromOf(location)).toEqual({ pathname: '/students', search: '?page=2' });
    expect(returnPathOf(location)).toBe('/students?page=2');
    expect(returnPathOf({ pathname: '/students' })).toBe('/students');
  });

  test.each([
    ['protocol-relative', { pathname: '//evil.example' }],
    ['protocol-relative with a path', { pathname: '//evil.example/login' }],
    ['backslash', { pathname: '/\\evil.example' }],
    ['tab (browsers drop it: //)', { pathname: '/\t/evil.example' }],
    ['newline', { pathname: '/\n/evil.example' }],
    ['absolute URL', { pathname: 'https://evil.example/' }],
    ['javascript:', { pathname: 'javascript:alert(1)' }],
    ['relative', { pathname: 'students' }],
    ['empty', { pathname: '' }],
    ['not a string', { pathname: ['/students'] }],
    ['search not starting with ?', { pathname: '/students', search: '//evil.example' }],
    ['search with a newline', { pathname: '/students', search: '?a=\n' }],
    ['a public auth page (/login)', { pathname: '/login' }],
    ['a public auth page (/login/verify)', { pathname: '/login/verify' }],
  ])('%s: refused -> Home', (_name, from) => {
    expect(returnFromOf(from)).toBeNull();
    expect(returnPathOf(from)).toBe(HOME_PAGE);
  });

  test('nothing given -> Home', () => {
    expect(returnFromOf(undefined)).toBeNull();
    expect(returnFromOf(null)).toBeNull();
    expect(returnFromOf('/students')).toBeNull(); // a string is not a location
    expect(returnPathOf(undefined)).toBe('/');
  });
});
