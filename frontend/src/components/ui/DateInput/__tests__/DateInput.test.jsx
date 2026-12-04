import { jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { DateInput } from '../DateInput.jsx';

// These texts stand in for the page's own words; the component has no default wording.
const LABELS = {
  calendar: 'Choose a date',
  openCalendar: 'Open calendar',
  previousMonth: 'Previous month',
  nextMonth: 'Next month',
  chooseYear: 'Choose a year',
  previousYears: 'Previous years',
  nextYears: 'Next years',
};

// The school's date is given, far from the real clock: the field must not read the clock itself.
const TODAY = '2014-03-15';

// A page keeps the value, as it does with react-hook-form's Controller.
function Harness({ initial = '', onChange, ...props }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <DateInput
        label="Date of birth"
        today={TODAY}
        labels={LABELS}
        value={value}
        onChange={(next) => {
          setValue(next);
          onChange?.(next);
        }}
        {...props}
      />
      <button type="button">Next field</button>
    </>
  );
}

const field = () => screen.getByRole('textbox', { name: 'Date of birth' });
const lastValue = (onChange) => onChange.mock.calls.at(-1)[0];

describe('DateInput, typing', () => {
  test.each([
    ['14 Mar 2014', '2014-03-14'],
    ['14 March 2014', '2014-03-14'],
    ['14/03/2014', '2014-03-14'],
    ['14-3-2014', '2014-03-14'],
    ['2014-03-14', '2014-03-14'],
    ['5/6/2014', '2014-06-05'],
  ])('%s gives %s', async (typed, expected) => {
    const onChange = jest.fn();
    render(<Harness onChange={onChange} />);
    await userEvent.type(field(), typed);
    expect(lastValue(onChange)).toBe(expected);
  });

  test('on leaving the field a real date is shown as 14 Mar 2014', async () => {
    const onChange = jest.fn();
    render(<Harness onChange={onChange} />);
    await userEvent.type(field(), '14/03/2014');
    expect(field()).toHaveValue('14/03/2014');
    // The first Tab goes to the calendar button, which is part of the field: still being edited.
    await userEvent.tab();
    expect(field()).toHaveValue('14/03/2014');
    await userEvent.tab();
    expect(field()).toHaveValue('14 Mar 2014');
    expect(lastValue(onChange)).toBe('2014-03-14');
  });

  test.each(['tomorrow', '31/02/2014', '14/03', '2014-13-01'])(
    'the text "%s" is passed on unchanged for the schema to judge, and not rewritten',
    async (typed) => {
      const onChange = jest.fn();
      render(<Harness onChange={onChange} />);
      await userEvent.type(field(), typed);
      expect(lastValue(onChange)).toBe(typed);
      await userEvent.tab();
      await userEvent.tab();
      expect(field()).toHaveValue(typed);
    },
  );

  test('an emptied field gives an empty text', async () => {
    const onChange = jest.fn();
    render(<Harness initial="2014-03-14" onChange={onChange} />);
    await userEvent.clear(field());
    expect(lastValue(onChange)).toBe('');
  });

  test('a value set by the form is shown as a date, also when it changes later', () => {
    const { rerender } = render(
      <DateInput label="Date of birth" today={TODAY} value="2014-03-14" onChange={() => {}} />,
    );
    expect(field()).toHaveValue('14 Mar 2014');
    rerender(
      <DateInput label="Date of birth" today={TODAY} value="2015-01-02" onChange={() => {}} />,
    );
    expect(field()).toHaveValue('2 Jan 2015');
    rerender(<DateInput label="Date of birth" today={TODAY} value="" onChange={() => {}} />);
    expect(field()).toHaveValue('');
  });

  test('a form value that is not a date is shown as it is', () => {
    render(
      <DateInput label="Date of birth" today={TODAY} value="31/02/2014" onChange={() => {}} />,
    );
    expect(field()).toHaveValue('31/02/2014');
  });

  test('onBlur is called once when the focus leaves the field', async () => {
    const onBlur = jest.fn();
    render(<Harness onBlur={onBlur} />);
    await userEvent.click(field());
    expect(onBlur).not.toHaveBeenCalled();
    // The first Tab goes to the calendar button, which is part of the field.
    await userEvent.tab();
    expect(onBlur).not.toHaveBeenCalled();
    await userEvent.tab();
    expect(onBlur).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Next field' })).toHaveFocus();
  });
});

describe('DateInput, the calendar', () => {
  const openButton = () => screen.getByRole('button', { name: 'Open calendar' });

  test('is closed until asked for', () => {
    render(<Harness />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(openButton()).toHaveAttribute('aria-expanded', 'false');
  });

  test('opens on the school date when the field is empty', async () => {
    render(<Harness />);
    await userEvent.click(openButton());
    expect(screen.getByRole('dialog', { name: 'Choose a date' })).toBeInTheDocument();
    expect(screen.getByRole('grid', { name: 'March 2014' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '15 Mar 2014' })).toHaveFocus();
  });

  test('opens on the chosen date', async () => {
    render(<Harness initial="2020-06-10" />);
    await userEvent.click(openButton());
    expect(screen.getByRole('grid', { name: 'June 2020' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '10 Jun 2020' })).toHaveFocus();
    expect(
      screen.getByRole('button', { name: '10 Jun 2020' }).closest('[role="gridcell"]'),
    ).toHaveAttribute('aria-selected', 'true');
  });

  test('Arrow Down in the field opens it', async () => {
    render(<Harness />);
    field().focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  test('a picked day is sent as a date and shown as text; focus returns to the field', async () => {
    const onChange = jest.fn();
    const onBlur = jest.fn();
    render(<Harness onChange={onChange} onBlur={onBlur} />);
    await userEvent.click(openButton());
    await userEvent.click(screen.getByRole('button', { name: '20 Mar 2014' }));
    expect(onChange).toHaveBeenCalledWith('2014-03-20');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(field()).toHaveValue('20 Mar 2014');
    expect(field()).toHaveFocus();
    expect(onBlur).not.toHaveBeenCalled();
  });

  test('Escape closes it, returns the focus to the field and does not reach the page', async () => {
    const outerKeyDown = jest.fn();
    render(
      <div onKeyDown={outerKeyDown}>
        <Harness />
      </div>,
    );
    await userEvent.click(openButton());
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(field()).toHaveFocus();
    expect(outerKeyDown).not.toHaveBeenCalled();
  });

  test('Escape in the field closes it too', async () => {
    render(<Harness />);
    field().focus();
    await userEvent.keyboard('{ArrowDown}');
    field().focus();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('a press outside closes it', async () => {
    render(
      <>
        <Harness />
        <p>Elsewhere</p>
      </>,
    );
    await userEvent.click(openButton());
    await userEvent.click(screen.getByText('Elsewhere'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('a press outside, focus in the calendar: the text is formatted, onBlur once', async () => {
    const onBlur = jest.fn();
    render(
      <>
        <Harness onBlur={onBlur} />
        <p>Elsewhere</p>
      </>,
    );
    await userEvent.type(field(), '14/03/2014');
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(onBlur).not.toHaveBeenCalled();
    await userEvent.click(screen.getByText('Elsewhere'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(field()).toHaveValue('14 Mar 2014');
    expect(onBlur).toHaveBeenCalledTimes(1);
  });

  test('a press outside while the focus is in the text does not call onBlur twice', async () => {
    const onBlur = jest.fn();
    render(
      <>
        <Harness onBlur={onBlur} />
        <p>Elsewhere</p>
      </>,
    );
    await userEvent.type(field(), '14/03/2014');
    await userEvent.keyboard('{ArrowDown}');
    field().focus();
    await userEvent.click(screen.getByText('Elsewhere'));
    expect(onBlur).toHaveBeenCalledTimes(1);
    expect(field()).toHaveValue('14 Mar 2014');
  });

  test('the calendar button closes it again', async () => {
    render(<Harness />);
    await userEvent.click(openButton());
    await userEvent.click(openButton());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('min and max disable days in the calendar; typing is not limited by them', async () => {
    const onChange = jest.fn();
    render(<Harness min="2014-03-10" max="2014-03-20" onChange={onChange} />);
    await userEvent.type(field(), '1/1/2000');
    expect(lastValue(onChange)).toBe('2000-01-01');
    await userEvent.clear(field());
    await userEvent.click(openButton());
    expect(screen.getByRole('button', { name: '9 Mar 2014' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByRole('button', { name: '21 Mar 2014' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  test('without a date to start from, the calendar button is disabled', () => {
    render(<DateInput label="Date of birth" value="" onChange={() => {}} labels={LABELS} />);
    expect(openButton()).toBeDisabled();
  });

  test('a disabled field cannot open it', async () => {
    render(<Harness disabled />);
    expect(field()).toBeDisabled();
    expect(openButton()).toBeDisabled();
  });
});

describe('DateInput, errors and the ref', () => {
  test('the error is shown as given and linked to the field', () => {
    render(<Harness error="Enter a real date, for example 14 Mar 2014" />);
    expect(field()).toHaveAttribute('aria-invalid', 'true');
    expect(field()).toHaveAccessibleDescription('Enter a real date, for example 14 Mar 2014');
  });

  test('the ref is the input, so a failed submit can focus it', () => {
    const ref = jest.fn();
    render(
      <DateInput label="Date of birth" today={TODAY} value="" onChange={() => {}} ref={ref} />,
    );
    expect(ref).toHaveBeenCalledWith(field());
  });

  test('only the calendar button says expanded; a text input does not allow it', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Open calendar' }));
    expect(screen.getByRole('button', { name: 'Open calendar' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(field()).not.toHaveAttribute('aria-expanded');
  });

  test('the placeholder is the page text', () => {
    render(<Harness placeholder="DD MMM YYYY" />);
    expect(field()).toHaveAttribute('placeholder', 'DD MMM YYYY');
  });
});

describe('DateInput, disabled while open', () => {
  test('closes the calendar and does not open it again when enabled again', async () => {
    const onBlur = jest.fn();
    const { rerender } = render(<Harness onBlur={onBlur} />);
    await userEvent.click(screen.getByRole('button', { name: 'Open calendar' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    rerender(<Harness onBlur={onBlur} disabled />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    rerender(<Harness onBlur={onBlur} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onBlur.mock.calls.length).toBeLessThanOrEqual(1);
  });
});

describe('DateInput, leaving the field calls onBlur exactly once', () => {
  const renderBetween = (onBlur) =>
    render(
      <>
        <button type="button">Previous field</button>
        <Harness onBlur={onBlur} />
      </>,
    );

  test('Tab from the calendar goes back to the field, the next Tab leaves it: once', async () => {
    const onBlur = jest.fn();
    renderBetween(onBlur);
    await userEvent.type(field(), '14/03/2014');
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.tab(); // leaves the calendar (to the calendar button of the field)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onBlur).not.toHaveBeenCalled();
    await userEvent.tab(); // leaves the field
    expect(onBlur).toHaveBeenCalledTimes(1);
    expect(field()).toHaveValue('14 Mar 2014');
    expect(screen.getByRole('button', { name: 'Next field' })).toHaveFocus();
  });

  test('Shift+Tab from the calendar leaves the field backwards: once', async () => {
    const onBlur = jest.fn();
    renderBetween(onBlur);
    await userEvent.type(field(), '14/03/2014');
    await userEvent.keyboard('{ArrowDown}');
    screen.getByRole('button', { name: 'Previous month' }).focus();
    // Shift+Tab before the first button closes the calendar and puts the focus in the field; the
    // browser then goes on from the field to the button before it.
    await userEvent.tab({ shift: true });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous field' })).toHaveFocus();
    expect(onBlur).toHaveBeenCalledTimes(1);
    expect(field()).toHaveValue('14 Mar 2014');
  });

  // jsdom does not blur a focused element that is removed, which some browsers do. This sends that
  // blur by hand: without the focusInside guard the field would be left twice.
  test('a blur after the press outside has left the field does not call onBlur again', async () => {
    const onBlur = jest.fn();
    render(
      <>
        <Harness onBlur={onBlur} />
        <p>Elsewhere</p>
      </>,
    );
    await userEvent.type(field(), '14/03/2014');
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.click(screen.getByText('Elsewhere'));
    expect(onBlur).toHaveBeenCalledTimes(1);
    fireEvent.focusOut(field(), { relatedTarget: null });
    expect(onBlur).toHaveBeenCalledTimes(1);
  });
});
