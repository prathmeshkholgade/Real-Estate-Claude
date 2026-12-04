import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useMergedRef } from '../../../lib/mergeRefs.js';
import styles from './Popover.module.css';

const EDGE = 8; // px kept free between the popover and the window edge (token --space-2)
const GAP = 4; // px between the field and the popover (token --space-1)
const MIN_HEIGHT = 120; // px; a popover is never squeezed below this, it scrolls instead

// The part of the window that is really visible: on a phone the on-screen keyboard shrinks the
// visual viewport and not the layout viewport (which position: fixed follows).
const visibleArea = () => {
  const view = window.visualViewport;
  if (view) {
    return { top: view.offsetTop, left: view.offsetLeft, width: view.width, height: view.height };
  }
  return {
    top: 0,
    left: 0,
    width: document.documentElement.clientWidth,
    height: window.innerHeight,
  };
};

// Setting maxHeight to 'none' for the measurement resets what was scrolled inside the popover
// (the popover itself or a descendant that scrolls); it is put back afterwards.
const scrolledParts = (popover) =>
  [popover, ...popover.querySelectorAll('*')]
    .filter((part) => part.scrollTop > 0)
    .map((part) => [part, part.scrollTop]);

const place = (anchor, popover, matchWidth) => {
  const box = anchor.getBoundingClientRect();
  const area = visibleArea();
  const scrolled = scrolledParts(popover);
  popover.style.maxHeight = 'none';
  popover.style.width = matchWidth ? `${box.width}px` : '';
  const natural = popover.offsetHeight;
  const width = popover.offsetWidth;
  const below = area.top + area.height - box.bottom - GAP - EDGE;
  const above = box.top - area.top - GAP - EDGE;
  const placeBelow = natural <= below || below >= above;
  const space = Math.max(placeBelow ? below : above, MIN_HEIGHT);
  popover.style.maxHeight = `${space}px`;
  const height = Math.min(natural, space);
  popover.style.top = `${placeBelow ? box.bottom + GAP : box.top - GAP - height}px`;
  const rightLimit = area.left + area.width - EDGE - width;
  popover.style.left = `${Math.max(area.left + EDGE, Math.min(box.left, rightLimit))}px`;
  for (const [part, top] of scrolled) part.scrollTop = top;
};

/**
 * A floating layer under a field (the open list of a Select, the calendar of a Date field).
 * - It is drawn in a portal with position: fixed, so no card or dialog with overflow can cut it
 *   off. Inside a <dialog> it is drawn in that dialog, because everything outside a modal dialog
 *   is inert.
 * - It opens below the field, or above when there is more room there, and keeps 8 px from the
 *   edges of the visible area (the visual viewport, so a phone keyboard does not cover it), so it
 *   also fits a 375 px phone. It follows the field on scroll (not on scrolling inside itself) and
 *   resize, keeps what was scrolled inside it, and keeps its place when its content changes size.
 *   A popover taller than the room scrolls: give the part that should scroll
 *   `min-height: 0; overflow: auto`.
 * - A press outside the popover and the field calls onOutsidePress. With keepFocus (the default) a
 *   press inside does not take the focus away from the field, so a field that keeps the focus
 *   (Select) keeps it; the calendar sets keepFocus={false}, because its buttons take the focus.
 * anchor: the element it opens under (the bordered box of the field, from a callback ref kept in
 * state). popoverRef: gets the popover element.
 */
export function Popover({
  anchor,
  open,
  onOutsidePress,
  matchWidth = false,
  keepFocus = true,
  popoverRef,
  className,
  children,
  ...divProps
}) {
  const ownRef = useRef(null);
  const outsideRef = useRef(onOutsidePress);
  const setRefs = useMergedRef(ownRef, popoverRef);
  const shown = open && Boolean(anchor);

  useEffect(() => {
    outsideRef.current = onOutsidePress;
  });

  useLayoutEffect(() => {
    const popover = ownRef.current;
    if (!shown || !popover) return undefined;
    const update = () => place(anchor, popover, matchWidth);
    // Scrolling inside the popover (a long list, the calendar) does not move the field.
    const onScroll = (event) => {
      if (!popover.contains(event.target)) update();
    };
    update();
    const view = window.visualViewport;
    window.addEventListener('resize', update);
    window.addEventListener('scroll', onScroll, true);
    view?.addEventListener('resize', update);
    view?.addEventListener('scroll', update);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(popover);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', onScroll, true);
      view?.removeEventListener('resize', update);
      view?.removeEventListener('scroll', update);
      observer?.disconnect();
    };
  }, [shown, anchor, matchWidth]);

  useEffect(() => {
    if (!shown) return undefined;
    const onPress = (event) => {
      if (ownRef.current?.contains(event.target) || anchor.contains(event.target)) return;
      outsideRef.current?.(event);
    };
    document.addEventListener('pointerdown', onPress);
    return () => document.removeEventListener('pointerdown', onPress);
  }, [shown, anchor]);

  if (!shown) return null;
  return createPortal(
    <div
      ref={setRefs}
      className={[styles.popover, className].filter(Boolean).join(' ')}
      onMouseDown={keepFocus ? (event) => event.preventDefault() : undefined}
      {...divProps}
    >
      {children}
    </div>,
    anchor.closest('dialog') ?? document.body,
  );
}
