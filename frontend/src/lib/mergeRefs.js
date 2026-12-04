import { useMemo } from 'react';

/**
 * One ref callback that fills two refs (object or function). react-hook-form hands out a function
 * ref; the component keeps its own object ref for the same element.
 */
export const mergeRefs = (first, second) => (node) => {
  for (const ref of [first, second]) {
    if (typeof ref === 'function') ref(node);
    else if (ref) ref.current = node;
  }
};

/** mergeRefs with one function for all renders, so React does not detach and attach the refs. */
export const useMergedRef = (first, second) =>
  useMemo(() => mergeRefs(first, second), [first, second]);
