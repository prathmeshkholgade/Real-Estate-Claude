import { useSyncExternalStore } from 'react';

/**
 * True while the media query matches. `fallback` is used where matchMedia does not exist (jsdom).
 */
export function useMediaQuery(query, fallback = false) {
  const subscribe = (onChange) => {
    if (!window.matchMedia) return () => {};
    const list = window.matchMedia(query);
    list.addEventListener('change', onChange);
    return () => list.removeEventListener('change', onChange);
  };
  const getSnapshot = () => (window.matchMedia ? window.matchMedia(query).matches : fallback);
  return useSyncExternalStore(subscribe, getSnapshot, () => fallback);
}
