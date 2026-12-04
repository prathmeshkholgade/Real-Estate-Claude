import { jest } from '@jest/globals';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Calendar } from '../Calendar.jsx';

// These texts stand in for the page's own words; the component has no default wording.
const LABELS = {
  calendar: 'Choose a date',
  previousMonth: 'Previous month',
  nextMonth: 'Next month',
  chooseYear: 'Choose a year',
  previousYears: 'Previous years',
  nextYears: 'Next years',
};

// "today" is given on purpose far from the real clock: the calendar must use the prop.
const renderCalendar = (props = {}) => {
  const onSelect = jest.fn();
  const onClose = jest.fn();
  const outerKeyDown = jest.fn();
  render(
    <div onKeyDown={outerKeyDown}>
      <Calendar
        initialDate="2014-03-14"
        today="2014-03-15"
        labels={LABELS}
        onSelect={onSelect}
        onClose={onClose}
        {...props}
      />
    </div>,
  );
  return { onSelect, onClose, outerKeyDown };
};

const day = (name) => screen.getByRole('button', { name });
const days = () => screen.getAllByRole('gridcell').map((cell) => within(cell).getByRole('button'));

describe('Calendar, the month', () => {
  test('is a dialog with a grid named by the month, six weeks of days', () => {
    renderCalendar();
    expect(screen.getByRole('dialog', { name: 'Choose a date' })).toBeInTheDocument();
    expect(screen.getByRole('grid', { name: 'March 2014' })).toBeInTheDocument();
    expect(days()).toHaveLength(42);
    expect(screen.getAllByRole('row')).toHaveLength(7);
  });

  test('the columns are Monday to Sunday, written as in Figma', () => {
    renderCalendar();
    const headings = screen.getAllByRole('columnheader');
    expect(headings.map((heading) => heading.textContent)).toEqual([
      'Mo',
      'Tu',
      'We',
      'Th',
      'Fr',
      'Sa',
      'Su',
    ]);
    expect(screen.getByRole('columnheader', { name: 'Monday' })).toBeInTheDocument();
    // 1 March 2014 was a Saturday: the sixth cell of the first row.
    expect(days()[5]).toHaveAccessibleName('1 Mar 2014');
  });

  test('a day is named as the date field shows it; the first focus is on the initial day', () => {
    renderCalendar();
    expect(day('14 Mar 2014')).toHaveFocus();
  });

  test('only one day is a tab stop', () => {
    renderCalendar();
    expect(days().filter((button) => button.tabIndex === 0)).toEqual([day('14 Mar 2014')]);
  });

  test('marks the chosen day and the given today, not the real one', () => {
    renderCalendar({ selected: '2014-03-20' });
    expect(
      screen.getByRole('button', { name: '20 Mar 2014' }).closest('[role="gridcell"]'),
    ).toHaveAttribute('aria-selected', 'true');
    expect(
      screen.getByRole('button', { name: '14 Mar 2014' }).closest('[role="gridcell"]'),
    ).toHaveAttribute('aria-selected', 'false');
    expect(day('15 Mar 2014')).toHaveAttribute('aria-current', 'date');
    expect(days().filter((button) => button.hasAttribute('aria-current'))).toHaveLength(1);
  });

  test('a click on a day gives its date', async () => {
    const { onSelect } = renderCalendar();
    await userEvent.click(day('20 Mar 2014'));
    expect(onSelect).toHaveBeenCalledWith('2014-03-20');
  });

  test('Enter and Space choose the day that has the focus', async () => {
    const { onSelect } = renderCalendar();
    await userEvent.keyboard('{Enter}');
    expect(onSelect).toHaveBeenLastCalledWith('2014-03-14');
    await userEvent.keyboard(' ');
    expect(onSelect).toHaveBeenCalledTimes(2);
  });

  test('the next and previous month buttons change the month and keep their focus', async () => {
    renderCalendar();
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByRole('grid', { name: 'April 2014' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next month' })).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(screen.getByRole('grid', { name: 'February 2014' })).toBeInTheDocument();
  });
});

describe('Calendar, the keyboard', () => {
  test.each([
    ['{ArrowRight}', '15 Mar 2014'],
    ['{ArrowLeft}', '13 Mar 2014'],
    ['{ArrowDown}', '21 Mar 2014'],
    ['{ArrowUp}', '7 Mar 2014'],
    ['{Home}', '10 Mar 2014'],
    ['{End}', '16 Mar 2014'],
    ['{PageDown}', '14 Apr 2014'],
    ['{PageUp}', '14 Feb 2014'],
    ['{Shift>}{PageDown}{/Shift}', '14 Mar 2015'],
    ['{Shift>}{PageUp}{/Shift}', '14 Mar 2013'],
  ])('%s moves the focus to %s', async (keys, expected) => {
    renderCalendar();
    await userEvent.keyboard(keys);
    expect(day(expected)).toHaveFocus();
  });

  test('a move across the end of the month shows the next month', async () => {
    renderCalendar({ initialDate: '2014-03-31' });
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('grid', { name: 'April 2014' })).toBeInTheDocument();
    expect(day('1 Apr 2014')).toHaveFocus();
  });

  test('a month with fewer days keeps the last day: 31 Jan, Page Down, 28 Feb', async () => {
    renderCalendar({ initialDate: '2014-01-31' });
    await userEvent.keyboard('{PageDown}');
    expect(day('28 Feb 2014')).toHaveFocus();
  });

  test('Escape closes with the focus to be restored and does not reach the page', async () => {
    const { onClose, outerKeyDown } = renderCalendar();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledWith({ restoreFocus: true });
    expect(outerKeyDown).not.toHaveBeenCalled();
  });

  test('Tab out of the last button and Shift+Tab out of the first button close it', async () => {
    const { onClose } = renderCalendar();
    await userEvent.tab();
    expect(onClose).toHaveBeenCalledTimes(1);
    onClose.mockClear();
    screen.getByRole('button', { name: 'Previous month' }).focus();
    await userEvent.tab({ shift: true });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('Tab between the buttons inside the calendar does not close it', async () => {
    const { onClose } = renderCalendar();
    screen.getByRole('button', { name: 'Previous month' }).focus();
    await userEvent.tab();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('Calendar, min and max', () => {
  const range = { min: '2014-03-10', max: '2014-03-20' };

  test('days outside the range are disabled and cannot be chosen', async () => {
    const { onSelect } = renderCalendar(range);
    expect(day('9 Mar 2014')).toHaveAttribute('aria-disabled', 'true');
    expect(day('21 Mar 2014')).toHaveAttribute('aria-disabled', 'true');
    expect(day('10 Mar 2014')).not.toHaveAttribute('aria-disabled');
    await userEvent.click(day('9 Mar 2014'));
    await userEvent.click(day('21 Mar 2014'));
    expect(onSelect).not.toHaveBeenCalled();
    await userEvent.click(day('20 Mar 2014'));
    expect(onSelect).toHaveBeenCalledWith('2014-03-20');
  });

  test('the focus never moves to a day outside the range', async () => {
    renderCalendar(range);
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}');
    expect(day('10 Mar 2014')).toHaveFocus();
    await userEvent.keyboard('{PageDown}');
    expect(day('20 Mar 2014')).toHaveFocus();
  });

  test('a month button with nothing behind it does nothing but keeps the focus', async () => {
    renderCalendar(range);
    const previous = screen.getByRole('button', { name: 'Previous month' });
    expect(previous).toHaveAttribute('aria-disabled', 'true');
    previous.focus();
    await userEvent.click(previous);
    expect(screen.getByRole('grid', { name: 'March 2014' })).toBeInTheDocument();
    expect(previous).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Next month' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });
});

describe('Calendar, the year page', () => {
  const openYears = () => userEvent.click(screen.getByRole('button', { name: 'March 2014' }));

  test('the title opens twelve years, with the year of the focus on the page', async () => {
    renderCalendar();
    await openYears();
    const group = screen.getByRole('group', { name: 'Choose a year' });
    expect(within(group).getAllByRole('button')).toHaveLength(12);
    expect(screen.getByRole('button', { name: '2004–2015' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(within(group).getByRole('button', { name: '2014' })).toHaveFocus();
  });

  test('Page Up and Page Down go twelve years, the arrows go one year or one row', async () => {
    renderCalendar();
    await openYears();
    await userEvent.keyboard('{PageUp}');
    expect(screen.getByRole('button', { name: '2002' })).toHaveFocus();
    expect(screen.getByRole('button', { name: '1992–2003' })).toBeInTheDocument();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('button', { name: '2003' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('button', { name: '2007' })).toHaveFocus();
  });

  test('choosing a year goes back to the days of that year, same month and day', async () => {
    renderCalendar();
    await openYears();
    await userEvent.click(screen.getByRole('button', { name: '2010' }));
    expect(screen.getByRole('grid', { name: 'March 2010' })).toBeInTheDocument();
    expect(day('14 Mar 2010')).toHaveFocus();
  });

  test('Escape leaves the year page first and only then closes the calendar', async () => {
    const { onClose } = renderCalendar();
    await openYears();
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('grid', { name: 'March 2014' })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledWith({ restoreFocus: true });
  });

  test('years outside min and max are disabled', async () => {
    const { onSelect } = renderCalendar({ min: '2010-01-01', max: '2014-03-20' });
    await openYears();
    expect(screen.getByRole('button', { name: '2009' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: '2015' })).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(screen.getByRole('button', { name: '2015' }));
    expect(screen.getByRole('button', { name: '2004–2015' })).toBeInTheDocument();
    expect(onSelect).not.toHaveBeenCalled();
  });

  test('the page buttons are named for years while the year page is open', async () => {
    renderCalendar();
    await openYears();
    await userEvent.click(screen.getByRole('button', { name: 'Previous years' }));
    expect(screen.getByRole('button', { name: '1992–2003' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next years' })).toBeInTheDocument();
  });
});

describe('Calendar, focus and announcements', () => {
  test('a press on an empty part of the calendar keeps the focus; Escape closes', async () => {
    const { onClose } = renderCalendar();
    await userEvent.click(screen.getByRole('dialog'));
    expect(screen.getByRole('dialog')).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledWith({ restoreFocus: true });
  });

  test('after a click on a disabled day, Tab still leaves and closes the calendar', async () => {
    const { onClose, onSelect } = renderCalendar({ min: '2014-03-10', max: '2014-03-20' });
    await userEvent.click(day('9 Mar 2014'));
    expect(day('9 Mar 2014')).toHaveFocus();
    expect(onSelect).not.toHaveBeenCalled();
    await userEvent.tab();
    expect(onClose).toHaveBeenCalledWith({ restoreFocus: true });
  });

  test('a month button announces the new month in the status region, once', async () => {
    renderCalendar();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByRole('status')).toHaveTextContent('April 2014');
    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(screen.getByRole('status')).toHaveTextContent('March 2014');
  });

  test('the keyboard does not announce the month: the focused day is read instead', async () => {
    renderCalendar();
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
    day('14 Apr 2014').focus();
    await userEvent.keyboard('{PageDown}');
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(day('14 May 2014')).toHaveFocus();
  });

  test('the years buttons announce the new range of years', async () => {
    renderCalendar();
    await userEvent.click(screen.getByRole('button', { name: 'March 2014' }));
    await userEvent.click(screen.getByRole('button', { name: 'Previous years' }));
    expect(screen.getByRole('status')).toHaveTextContent('1992–2003');
  });
});

describe('Calendar, focus rules that were wrong once', () => {
  test('an arrow key that changes nothing at max leaves Previous month its focus', async () => {
    renderCalendar({ max: '2014-03-14' });
    await userEvent.keyboard('{ArrowRight}');
    expect(day('14 Mar 2014')).toHaveFocus();
    const previous = screen.getByRole('button', { name: 'Previous month' });
    await userEvent.click(previous);
    expect(screen.getByRole('grid', { name: 'February 2014' })).toBeInTheDocument();
    expect(previous).toHaveFocus();
  });

  test('the same at min, with Next month', async () => {
    renderCalendar({ min: '2014-03-14' });
    await userEvent.keyboard('{ArrowLeft}');
    const next = screen.getByRole('button', { name: 'Next month' });
    await userEvent.click(next);
    expect(next).toHaveFocus();
  });

  test('Shift+Tab from the calendar box (focused by a press on an empty part) closes', async () => {
    const { onClose } = renderCalendar();
    await userEvent.click(screen.getByRole('dialog'));
    expect(screen.getByRole('dialog')).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(onClose).toHaveBeenCalledWith({ restoreFocus: true });
  });

  test('Tab from the calendar box goes on to the first button and does not close it', async () => {
    const { onClose } = renderCalendar();
    await userEvent.click(screen.getByRole('dialog'));
    await userEvent.tab();
    expect(onClose).not.toHaveBeenCalled();
  });
});
