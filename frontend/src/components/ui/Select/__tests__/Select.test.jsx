import { jest } from '@jest/globals';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { NATIONALITIES } from '@real-estate/shared';
import { Select } from '../Select.jsx';

// All texts here stand in for the page's own words; the component has no default wording.
const GRADES = [
  { value: 1, label: 'Grade 1' },
  { value: 2, label: 'Grade 2', disabled: true, disabledReason: 'No seats left' },
  { value: 3, label: 'Grade 3' },
];
const GENDERS = [
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
  { value: 'other', label: 'Other' },
];
const COUNTRIES = NATIONALITIES.map(([code, label]) => ({ value: code, label }));

// A page keeps the value, as it does with react-hook-form's Controller.
function Harness({ initial = '', onChange, outerKeyDown, ...props }) {
  const [value, setValue] = useState(initial);
  return (
    <div onKeyDown={outerKeyDown}>
      <Select
        label="Grade"
        value={value}
        onChange={(next) => {
          setValue(next);
          onChange?.(next);
        }}
        {...props}
      />
      <button type="button">Next field</button>
    </div>
  );
}

const combobox = () => screen.getByRole('combobox', { name: 'Grade' });
const activeOption = (input) =>
  document.getElementById(input.getAttribute('aria-activedescendant'));

describe('Select, a short list', () => {
  test('is a closed combobox named by its label', () => {
    render(<Harness options={GRADES} />);
    expect(combobox()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  test('a click opens the list, a click on an option chooses it and closes the list', async () => {
    const onChange = jest.fn();
    render(<Harness options={GRADES} onChange={onChange} />);
    await userEvent.click(combobox());
    expect(combobox()).toHaveAttribute('aria-expanded', 'true');
    const listbox = screen.getByRole('listbox', { name: 'Grade' });
    expect(within(listbox).getAllByRole('option')).toHaveLength(3);
    await userEvent.click(screen.getByRole('option', { name: 'Grade 3' }));
    expect(onChange).toHaveBeenCalledWith(3);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(combobox()).toHaveValue('Grade 3');
    expect(combobox()).toHaveFocus();
  });

  test('the arrow keys move the active option and Enter chooses it', async () => {
    const onChange = jest.fn();
    render(<Harness options={GENDERS} onChange={onChange} label="Gender" />);
    screen.getByRole('combobox', { name: 'Gender' }).focus();
    await userEvent.keyboard('{ArrowDown}');
    const input = screen.getByRole('combobox', { name: 'Gender' });
    expect(activeOption(input)).toHaveTextContent('Female');
    await userEvent.keyboard('{ArrowDown}');
    expect(activeOption(input)).toHaveTextContent('Male');
    await userEvent.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledWith('male');
    expect(input).toHaveValue('Male');
  });

  test('Home and End jump to the first and the last option', async () => {
    render(<Harness options={GENDERS} label="Gender" />);
    screen.getByRole('combobox', { name: 'Gender' }).focus();
    await userEvent.keyboard('{End}');
    expect(activeOption(screen.getByRole('combobox'))).toHaveTextContent('Other');
    await userEvent.keyboard('{Home}');
    expect(activeOption(screen.getByRole('combobox'))).toHaveTextContent('Female');
  });

  test('typing the first letters jumps to the option that starts with them', async () => {
    render(<Harness options={GENDERS} label="Gender" />);
    screen.getByRole('combobox', { name: 'Gender' }).focus();
    await userEvent.keyboard('o');
    expect(activeOption(screen.getByRole('combobox'))).toHaveTextContent('Other');
  });

  test('Enter opens the list and never submits the form', async () => {
    const onSubmit = jest.fn((event) => event.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <Select label="Grade" value="" onChange={() => {}} options={GRADES} />
        <button type="submit">Save</button>
      </form>,
    );
    combobox().focus();
    await userEvent.keyboard('{Enter}');
    expect(onSubmit).not.toHaveBeenCalled();
    expect(combobox()).toHaveAttribute('aria-expanded', 'true');
  });

  test('the chosen option is marked selected when the list opens', async () => {
    render(<Harness options={GRADES} initial={3} />);
    await userEvent.click(combobox());
    const selected = (name) => screen.getByRole('option', { name }).getAttribute('aria-selected');
    expect(selected('Grade 3')).toBe('true');
    expect(selected('Grade 1')).toBe('false');
  });

  test('Escape closes the list and stays in the field; closed, it reaches the page', async () => {
    const outerKeyDown = jest.fn();
    render(<Harness options={GRADES} outerKeyDown={outerKeyDown} />);
    await userEvent.click(combobox());
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(outerKeyDown).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
    expect(outerKeyDown).toHaveBeenCalledTimes(1);
  });

  test('Tab closes the list without choosing; onBlur follows once the focus has left', async () => {
    const onChange = jest.fn();
    const onBlur = jest.fn();
    render(<Harness options={GRADES} onChange={onChange} onBlur={onBlur} />);
    await userEvent.click(combobox());
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.tab();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
    expect(onBlur).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Next field' })).toHaveFocus();
  });

  test('choosing with the mouse does not blur the field', async () => {
    const onBlur = jest.fn();
    render(<Harness options={GRADES} onBlur={onBlur} />);
    await userEvent.click(combobox());
    await userEvent.click(screen.getByRole('option', { name: 'Grade 1' }));
    expect(onBlur).not.toHaveBeenCalled();
  });
});

describe('Select, disabled options', () => {
  test('the reason is in the option and is part of its name, apart from the label', async () => {
    render(<Harness options={GRADES} />);
    await userEvent.click(combobox());
    const disabled = screen.getByRole('option', { name: 'Grade 2 No seats left' });
    expect(disabled).toHaveAttribute('aria-disabled', 'true');
    expect(within(disabled).getByText('No seats left')).toBeVisible();
    expect(screen.getByRole('option', { name: 'Grade 1' })).toBeInTheDocument();
  });

  test('the arrow keys reach it, so its reason is heard, but nothing chooses it', async () => {
    const onChange = jest.fn();
    render(<Harness options={GRADES} onChange={onChange} />);
    await userEvent.click(combobox());
    await userEvent.keyboard('{ArrowDown}');
    expect(activeOption(combobox())).toHaveTextContent('Grade 2');
    await userEvent.keyboard('{Enter}');
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    await userEvent.keyboard('{ArrowDown}');
    expect(activeOption(combobox())).toHaveTextContent('Grade 3');
  });

  test('Space and a click do not choose it either', async () => {
    const onChange = jest.fn();
    render(<Harness options={GRADES} onChange={onChange} />);
    await userEvent.click(combobox());
    await userEvent.keyboard('{ArrowDown} ');
    await userEvent.click(screen.getByRole('option', { name: /Grade 2/ }));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('listbox')).toBeInTheDocument();
  });

  test('Tab leaves without choosing the option that has the focus', async () => {
    const onChange = jest.fn();
    render(<Harness options={GRADES} onChange={onChange} />);
    await userEvent.click(combobox());
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.tab();
    expect(onChange).not.toHaveBeenCalled();
  });

  test('typing does not jump to it', async () => {
    render(<Harness options={GRADES} />);
    combobox().focus();
    await userEvent.keyboard('gg');
    expect(activeOption(combobox())).toHaveTextContent('Grade 3');
  });
});

describe('Select, typing on a short list', () => {
  const OPEN_GRADES = [
    { value: 1, label: 'Grade 1' },
    { value: 2, label: 'Grade 2' },
    { value: 3, label: 'Grade 3' },
  ];

  test('"g" with nothing chosen goes to the first Grade', async () => {
    render(<Harness options={OPEN_GRADES} />);
    combobox().focus();
    await userEvent.keyboard('g');
    expect(activeOption(combobox())).toHaveTextContent('Grade 1');
  });

  test('"grade 2" goes to Grade 2; the space is part of the text and chooses nothing', async () => {
    const onChange = jest.fn();
    render(<Harness options={OPEN_GRADES} onChange={onChange} />);
    combobox().focus();
    await userEvent.keyboard('grade 2');
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(activeOption(combobox())).toHaveTextContent('Grade 2');
    await userEvent.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledWith(2);
  });

  test('the same letter again and again goes through the matches and starts over', async () => {
    render(<Harness options={OPEN_GRADES} />);
    combobox().focus();
    const typed = [];
    for (const key of ['g', 'g', 'g', 'g']) {
      await userEvent.keyboard(key);
      typed.push(activeOption(combobox()).textContent);
    }
    expect(typed).toEqual(['Grade 1', 'Grade 2', 'Grade 3', 'Grade 1']);
  });

  test('a letter that nothing starts with changes nothing', async () => {
    render(<Harness options={OPEN_GRADES} />);
    combobox().focus();
    await userEvent.keyboard('x');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  test('Space opens the list; with no letters typed just before, it chooses', async () => {
    const onChange = jest.fn();
    render(<Harness options={OPEN_GRADES} onChange={onChange} />);
    combobox().focus();
    await userEvent.keyboard(' ');
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    await userEvent.keyboard(' ');
    expect(onChange).toHaveBeenCalledWith(1);
  });
});

describe('Select, clearable', () => {
  test('the clear button sets an empty value and keeps the focus in the field', async () => {
    const onChange = jest.fn();
    render(
      <Harness
        options={GRADES}
        initial={3}
        clearable
        clearLabel="Clear grade"
        onChange={onChange}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Clear grade' }));
    expect(onChange).toHaveBeenCalledWith('');
    expect(combobox()).toHaveValue('');
    expect(combobox()).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Clear grade' })).not.toBeInTheDocument();
  });

  test.each([
    ['nothing is chosen', { value: '', clearable: true }],
    ['it is not clearable', { value: 3, clearable: false }],
    ['it is disabled', { value: 3, clearable: true, disabled: true }],
  ])('no clear button when %s', (_, props) => {
    render(<Select label="Grade" options={GRADES} clearLabel="Clear grade" {...props} />);
    expect(screen.queryByRole('button', { name: 'Clear grade' })).not.toBeInTheDocument();
  });

  test('moving the focus to the clear button does not count as leaving the field', async () => {
    const onBlur = jest.fn();
    render(
      <Harness options={GRADES} initial={3} clearable clearLabel="Clear grade" onBlur={onBlur} />,
    );
    combobox().focus();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Clear grade' })).toHaveFocus();
    expect(onBlur).not.toHaveBeenCalled();
  });
});

describe('Select, the nationalities', () => {
  test('lists all of them, as a searchable list', async () => {
    render(<Harness options={COUNTRIES} label="Nationality" />);
    const input = screen.getByRole('combobox', { name: 'Nationality' });
    expect(input).toHaveAttribute('aria-autocomplete', 'list');
    await userEvent.click(input);
    expect(screen.getAllByRole('option')).toHaveLength(NATIONALITIES.length);
  });

  test('typing narrows the list to the labels that contain the text, in any case', async () => {
    render(<Harness options={COUNTRIES} label="Nationality" />);
    const input = screen.getByRole('combobox', { name: 'Nationality' });
    await userEvent.click(input);
    await userEvent.keyboard('IND');
    const expected = NATIONALITIES.filter(([, label]) => label.toLowerCase().includes('ind')).map(
      ([, label]) => label,
    );
    expect(expected).toContain('Indian');
    expect(expected.length).toBeLessThan(NATIONALITIES.length);
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(expected);
  });

  test('Enter chooses the first match and the field then shows its label', async () => {
    const onChange = jest.fn();
    render(<Harness options={COUNTRIES} label="Nationality" onChange={onChange} />);
    await userEvent.click(screen.getByRole('combobox', { name: 'Nationality' }));
    await userEvent.keyboard('ind{Enter}');
    expect(onChange).toHaveBeenCalledWith('IN');
    expect(screen.getByRole('combobox', { name: 'Nationality' })).toHaveValue('Indian');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  test('a text that matches nothing shows the no-results text, given by the page', async () => {
    render(
      <Harness options={COUNTRIES} label="Nationality" noResultsText="No nationality found" />,
    );
    const input = screen.getByRole('combobox', { name: 'Nationality' });
    await userEvent.click(input);
    await userEvent.keyboard('zzzz');
    expect(screen.queryByRole('option')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('No nationality found');
    expect(input).not.toHaveAttribute('aria-controls');
  });

  test('Escape drops the typed text and shows the chosen value again', async () => {
    render(<Harness options={COUNTRIES} label="Nationality" initial="IN" />);
    const input = screen.getByRole('combobox', { name: 'Nationality' });
    expect(input).toHaveValue('Indian');
    await userEvent.click(input);
    await userEvent.clear(input);
    await userEvent.keyboard('fre');
    expect(input).toHaveValue('fre');
    await userEvent.keyboard('{Escape}');
    expect(input).toHaveValue('Indian');
  });
});

describe('Select, errors and states', () => {
  test('the error is shown as given and linked to the field', () => {
    render(<Harness options={GRADES} error="Choose a grade" />);
    expect(combobox()).toHaveAttribute('aria-invalid', 'true');
    expect(combobox()).toHaveAccessibleDescription('Choose a grade');
  });

  test('the helper text describes the field when there is no error', () => {
    render(<Harness options={GRADES} helperText="The grade for next year" />);
    expect(combobox()).toHaveAccessibleDescription('The grade for next year');
  });

  test('a disabled select does not open', async () => {
    render(<Harness options={GRADES} disabled />);
    expect(combobox()).toBeDisabled();
    await userEvent.click(combobox());
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  test('the ref is the input, so a failed submit can focus it', () => {
    const ref = jest.fn();
    render(<Select label="Grade" value="" onChange={() => {}} options={GRADES} ref={ref} />);
    expect(ref).toHaveBeenCalledWith(combobox());
  });
});

describe('Select, disabled while open', () => {
  test('closes the list, and does not open it again when enabled again', async () => {
    const onChange = jest.fn();
    const { rerender } = render(<Harness options={GRADES} onChange={onChange} />);
    await userEvent.click(combobox());
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    rerender(<Harness options={GRADES} onChange={onChange} disabled />);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    rerender(<Harness options={GRADES} onChange={onChange} />);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  test('a text typed to search is dropped when the field becomes disabled', async () => {
    const options = COUNTRIES;
    const { rerender } = render(<Harness options={options} label="Nationality" initial="IN" />);
    const input = screen.getByRole('combobox', { name: 'Nationality' });
    await userEvent.click(input);
    await userEvent.clear(input);
    await userEvent.keyboard('fre');
    rerender(<Harness options={options} label="Nationality" initial="IN" disabled />);
    rerender(<Harness options={options} label="Nationality" initial="IN" />);
    expect(screen.getByRole('combobox', { name: 'Nationality' })).toHaveValue('Indian');
  });
});

describe('Select, typed letters do not outlive a choice', () => {
  const focusGender = () => {
    render(<Harness options={GENDERS} label="Gender" />);
    const input = screen.getByRole('combobox', { name: 'Gender' });
    input.focus();
    return input;
  };

  test('a letter typed right after a choice starts new text', async () => {
    const input = focusGender();
    await userEvent.keyboard('o{Enter}');
    expect(input).toHaveValue('Other');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    // Without the fix the text would be "of", which no option starts with: nothing would happen.
    await userEvent.keyboard('f');
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(activeOption(input)).toHaveTextContent('Female');
  });

  test('Space right after a choice opens the list', async () => {
    const input = focusGender();
    await userEvent.keyboard('m{Enter}');
    expect(input).toHaveValue('Male');
    await userEvent.keyboard(' ');
    expect(screen.getByRole('listbox')).toBeInTheDocument();
  });

  test('Escape also ends the typing', async () => {
    const input = focusGender();
    await userEvent.keyboard('o{Escape}f');
    expect(activeOption(input)).toHaveTextContent('Female');
  });

  test('the timer of the typed letters is cleared when the field goes away', async () => {
    const set = jest.spyOn(window, 'setTimeout');
    const clear = jest.spyOn(window, 'clearTimeout');
    const { unmount } = render(<Harness options={GENDERS} label="Gender" />);
    screen.getByRole('combobox', { name: 'Gender' }).focus();
    await userEvent.keyboard('o');
    const at = set.mock.calls.findLastIndex(([, delay]) => delay === 700);
    expect(at).toBeGreaterThanOrEqual(0);
    const timer = set.mock.results[at].value;
    clear.mockClear();
    unmount();
    expect(clear).toHaveBeenCalledWith(timer);
    set.mockRestore();
    clear.mockRestore();
  });
});
