import { afterEach, beforeEach, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { Popover } from '../Popover.jsx';

// The anchor is kept in state through a callback ref, as the fields do.
function Harness({ open = true, inDialog = false, onOutsidePress, popoverProps }) {
  const [anchor, setAnchor] = useState(null);
  const field = (
    <div ref={setAnchor} data-testid="anchor">
      <input aria-label="Field" />
    </div>
  );
  return (
    <>
      {inDialog ? <dialog open>{field}</dialog> : field}
      <p>Elsewhere</p>
      <Popover anchor={anchor} open={open} onOutsidePress={onOutsidePress} {...popoverProps}>
        <button type="button">Inside</button>
      </Popover>
    </>
  );
}

describe('Popover', () => {
  test('shows its content only while open', () => {
    const { rerender } = render(<Harness open={false} />);
    expect(screen.queryByRole('button', { name: 'Inside' })).not.toBeInTheDocument();
    rerender(<Harness open />);
    expect(screen.getByRole('button', { name: 'Inside' })).toBeInTheDocument();
  });

  test('is drawn outside the card that holds the field, so overflow cannot cut it off', () => {
    render(
      <div style={{ overflow: 'hidden' }} data-testid="card">
        <Harness />
      </div>,
    );
    expect(screen.getByTestId('card')).not.toContainElement(
      screen.getByRole('button', { name: 'Inside' }),
    );
  });

  test('is drawn inside a dialog when the field is in one', () => {
    const { container } = render(<Harness inDialog />);
    expect(container.querySelector('dialog')).toContainElement(
      screen.getByRole('button', { name: 'Inside' }),
    );
  });

  test('a press outside calls onOutsidePress; one inside it or on the field does not', async () => {
    const onOutsidePress = jest.fn();
    render(<Harness onOutsidePress={onOutsidePress} />);
    await userEvent.click(screen.getByRole('button', { name: 'Inside' }));
    await userEvent.click(screen.getByLabelText('Field'));
    expect(onOutsidePress).not.toHaveBeenCalled();
    await userEvent.click(screen.getByText('Elsewhere'));
    expect(onOutsidePress).toHaveBeenCalledTimes(1);
  });

  test('a press inside keeps the focus where it was, unless keepFocus is off', () => {
    const { rerender } = render(<Harness />);
    const button = screen.getByRole('button', { name: 'Inside' });
    // fireEvent gives false when the page called preventDefault.
    expect(fireEvent.mouseDown(button)).toBe(false);
    rerender(<Harness popoverProps={{ keepFocus: false }} />);
    expect(fireEvent.mouseDown(screen.getByRole('button', { name: 'Inside' }))).toBe(true);
  });

  test('the width of the field can be matched', () => {
    render(<Harness popoverProps={{ matchWidth: true, 'data-testid': 'popover' }} />);
    expect(screen.getByTestId('popover').style.width).toBe('0px');
  });
});

describe('Popover, placement', () => {
  // jsdom has no layout: the field's rectangle, the popover's size and the window are given.
  let anchorRect;
  let popoverSize;
  beforeEach(() => {
    anchorRect = { top: 100, bottom: 140, left: 20, width: 200 };
    popoverSize = { height: 200, width: 200 };
    const empty = { top: 0, bottom: 0, left: 0, width: 0 };
    jest.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function rect() {
      return this.dataset.testid === 'anchor' ? anchorRect : empty;
    });
    jest
      .spyOn(HTMLElement.prototype, 'offsetHeight', 'get')
      .mockImplementation(() => popoverSize.height);
    jest
      .spyOn(HTMLElement.prototype, 'offsetWidth', 'get')
      .mockImplementation(() => popoverSize.width);
    jest.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(800);
    window.innerHeight = 600;
  });
  afterEach(() => {
    jest.restoreAllMocks();
    window.innerHeight = 768;
    delete window.visualViewport;
  });

  const popover = () => screen.getByTestId('popover');
  const renderOpen = () => render(<Harness popoverProps={{ 'data-testid': 'popover' }} />);

  test('opens below the field, 4 px under it', () => {
    renderOpen();
    expect(popover().style.top).toBe('144px');
    expect(popover().style.left).toBe('20px');
    expect(popover().style.maxHeight).toBe('448px');
  });

  test('opens above the field when there is not enough room below and more above', () => {
    anchorRect = { top: 460, bottom: 500, left: 20, width: 200 };
    renderOpen();
    expect(popover().style.top).toBe('256px'); // 460 - 4 - 200
  });

  test('a popover taller than the room gets a maximum height and scrolls', () => {
    popoverSize = { height: 900, width: 200 };
    renderOpen();
    expect(popover().style.maxHeight).toBe('448px');
    expect(popover().style.top).toBe('144px');
  });

  test('goes above when that has more room, with the height of that room', () => {
    anchorRect = { top: 300, bottom: 340, left: 20, width: 200 };
    popoverSize = { height: 900, width: 200 };
    window.innerHeight = 400;
    renderOpen();
    expect(popover().style.maxHeight).toBe('288px'); // above: 300 - 12; below is only 48
  });

  test('is never squeezed below 120 px, it scrolls instead', () => {
    anchorRect = { top: 60, bottom: 100, left: 20, width: 200 };
    popoverSize = { height: 900, width: 200 };
    window.innerHeight = 190; // room below: 78, above: 48
    renderOpen();
    expect(popover().style.maxHeight).toBe('120px');
  });

  test('keeps 8 px from the left and right edges', () => {
    anchorRect = { top: 100, bottom: 140, left: 700, width: 200 };
    const { unmount } = renderOpen();
    expect(popover().style.left).toBe('592px'); // 800 - 8 - 200
    unmount();
    anchorRect = { top: 100, bottom: 140, left: -50, width: 200 };
    renderOpen();
    expect(popover().style.left).toBe('8px');
  });

  test('uses the visual viewport, so a phone keyboard does not cover it', () => {
    window.visualViewport = {
      offsetTop: 0,
      offsetLeft: 0,
      width: 800,
      height: 300,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    };
    renderOpen();
    expect(popover().style.maxHeight).toBe('148px'); // 300 - 140 - 4 - 8
  });

  test('follows the field when the page scrolls, but not when the popover itself scrolls', () => {
    renderOpen();
    anchorRect = { top: 300, bottom: 340, left: 20, width: 200 };
    fireEvent.scroll(screen.getByRole('button', { name: 'Inside' }));
    expect(popover().style.top).toBe('144px');
    fireEvent.scroll(document);
    expect(popover().style.top).toBe('344px');
  });

  test('what was scrolled inside it is put back after it is placed again', () => {
    renderOpen();
    const inner = screen.getByRole('button', { name: 'Inside' });
    let top = 50;
    const writes = [];
    Object.defineProperty(inner, 'scrollTop', {
      configurable: true,
      get: () => top,
      set: (value) => {
        writes.push(value);
        top = value;
      },
    });
    fireEvent(window, new Event('resize'));
    expect(writes.at(-1)).toBe(50);
    expect(top).toBe(50);
  });

  test('every listener it added to the window and the visual viewport is removed on close', () => {
    const view = {
      offsetTop: 0,
      offsetLeft: 0,
      width: 800,
      height: 600,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    };
    window.visualViewport = view;
    const added = jest.spyOn(window, 'addEventListener');
    const removed = jest.spyOn(window, 'removeEventListener');
    const { rerender } = render(<Harness popoverProps={{ 'data-testid': 'popover' }} />);
    const mine = added.mock.calls.filter(([type]) => type === 'resize' || type === 'scroll');
    expect(mine.map(([type]) => type).sort()).toEqual(['resize', 'scroll']);
    expect(view.addEventListener.mock.calls.map(([type]) => type).sort()).toEqual([
      'resize',
      'scroll',
    ]);
    rerender(<Harness open={false} />);
    for (const [type, listener] of mine) {
      expect(removed.mock.calls.some(([t, l]) => t === type && l === listener)).toBe(true);
    }
    for (const [type, listener] of view.addEventListener.mock.calls) {
      expect(view.removeEventListener).toHaveBeenCalledWith(type, listener);
    }
  });
});
