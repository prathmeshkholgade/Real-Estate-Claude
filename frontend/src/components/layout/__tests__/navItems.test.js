import { PERMISSION_CODES } from '@real-estate/shared';
import { initialsOf } from '../../ui/Avatar/Avatar.jsx';
import { NAV_ITEMS, visibleNavItems } from '../navItems.js';

describe('visibleNavItems', () => {
  const items = [
    { label: 'A', path: '/a', permission: 'students.view' },
    { label: 'B', path: '/b', permission: 'fees.view' },
    { label: 'C', path: '/c' },
  ];

  test('keeps only the entries whose permission the person holds', () => {
    expect(visibleNavItems(items, ['students.view']).map((item) => item.label)).toEqual(['A']);
  });

  test('no permissions (or none known yet) shows nothing; an entry without a permission is never shown', () => {
    expect(visibleNavItems(items, [])).toEqual([]);
    expect(visibleNavItems(items, undefined)).toEqual([]);
  });
});

// Lasting rules of the real list, whatever the modules add to it (students, parents, ...).
describe('NAV_ITEMS', () => {
  test('every entry has a label, an icon, a path starting with "/" and a known permission', () => {
    for (const item of NAV_ITEMS) {
      expect(typeof item.label).toBe('string');
      expect(item.label.trim()).not.toBe('');
      expect(item.icon).toBeTruthy();
      expect(item.path.startsWith('/')).toBe(true);
      expect(PERMISSION_CODES).toContain(item.permission);
    }
  });

  test('the paths are unique', () => {
    const paths = NAV_ITEMS.map((item) => item.path);
    expect(new Set(paths).size).toBe(paths.length);
  });
});

describe('initialsOf', () => {
  test.each([
    ['Meera Nair', 'MN'],
    ['  rohan   kumar verma ', 'RV'],
    ['Madonna', 'M'],
    ['', ''],
    [undefined, ''],
  ])('%j gives %j', (name, expected) => {
    expect(initialsOf(name)).toBe(expected);
  });
});
