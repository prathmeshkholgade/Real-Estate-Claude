import { jest } from '@jest/globals';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { RadioGroup } from '../RadioGroup.jsx';

// The option texts stand in for the page's own words.
const OPTIONS = [
  { value: 'F', label: 'Female' },
  { value: 'M', label: 'Male' },
  { value: 'O', label: 'Other', disabled: true },
];

describe('RadioGroup', () => {
  test('is a radiogroup named by its legend, with one radio per option', () => {
    render(<RadioGroup legend="Gender" name="gender" options={OPTIONS} />);
    const group = screen.getByRole('radiogroup', { name: 'Gender' });
    expect(group.tagName).toBe('FIELDSET');
    expect(screen.getAllByRole('radio')).toHaveLength(3);
    expect(screen.getByRole('radio', { name: 'Male' })).toHaveAttribute('name', 'gender');
  });

  test('onChange gets the change event, and the arrow keys move the choice', async () => {
    const onChange = jest.fn();
    render(<RadioGroup legend="Gender" name="gender" options={OPTIONS} onChange={onChange} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Female' }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].target.value).toBe('F');
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('radio', { name: 'Male' })).toBeChecked();
  });

  test('a disabled option cannot be chosen', async () => {
    const onChange = jest.fn();
    render(<RadioGroup legend="Gender" name="gender" options={OPTIONS} onChange={onChange} />);
    const other = screen.getByRole('radio', { name: 'Other' });
    expect(other).toBeDisabled();
    await userEvent.click(other);
    expect(onChange).not.toHaveBeenCalled();
  });

  test('controlled: it shows the value it is given', async () => {
    function Controlled() {
      const [value, setValue] = useState('F');
      return (
        <RadioGroup
          legend="Gender"
          name="gender"
          options={OPTIONS}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
      );
    }
    render(<Controlled />);
    expect(screen.getByRole('radio', { name: 'Female' })).toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: 'Male' }));
    expect(screen.getByRole('radio', { name: 'Male' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Female' })).not.toBeChecked();
  });

  test('the error is shown and linked to the group', () => {
    render(
      <RadioGroup legend="Gender" name="gender" options={OPTIONS} error="Choose one option" />,
    );
    const group = screen.getByRole('radiogroup', { name: 'Gender' });
    expect(group).toHaveAttribute('aria-invalid', 'true');
    expect(group).toHaveAccessibleDescription('Choose one option');
  });

  test('a disabled group disables every radio', () => {
    render(<RadioGroup legend="Gender" name="gender" options={OPTIONS} disabled />);
    for (const radio of screen.getAllByRole('radio')) expect(radio).toBeDisabled();
  });

  test('the ref reaches the radios, so a form can focus the group', () => {
    const ref = jest.fn();
    render(<RadioGroup legend="Gender" name="gender" options={OPTIONS} ref={ref} />);
    expect(ref).toHaveBeenCalledWith(screen.getByRole('radio', { name: 'Female' }));
  });
});

describe('RadioGroup with react-hook-form and numeric values', () => {
  const SECTIONS = [
    { value: 11, label: 'Section A' },
    { value: 12, label: 'Section B' },
    { value: 13, label: 'Section C', disabled: true },
  ];

  function SectionForm({ defaultValue = '', onValid }) {
    const { control, handleSubmit, reset } = useForm({
      defaultValues: { sectionId: defaultValue },
    });
    return (
      <form onSubmit={handleSubmit(onValid)}>
        <Controller
          name="sectionId"
          control={control}
          render={({ field }) => (
            <RadioGroup
              legend="Section"
              options={SECTIONS}
              name={field.name}
              value={field.value}
              onBlur={field.onBlur}
              ref={field.ref}
              onChange={(event, optionValue) => field.onChange(optionValue)}
            />
          )}
        />
        <button type="submit">Save</button>
        <button type="button" onClick={() => reset({ sectionId: 11 })}>
          Load draft
        </button>
        <button type="button" onClick={() => reset({ sectionId: '' })}>
          Empty draft
        </button>
      </form>
    );
  }

  test('a loaded value (a number) checks its radio button', () => {
    render(<SectionForm defaultValue={12} />);
    expect(screen.getByRole('radio', { name: 'Section B' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Section A' })).not.toBeChecked();
  });

  test('the choice goes back to the form as the number of the option, not as text', async () => {
    const onValid = jest.fn();
    render(<SectionForm defaultValue={12} onValid={onValid} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Section A' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onValid).toHaveBeenCalledTimes(1));
    expect(onValid.mock.calls[0][0]).toEqual({ sectionId: 11 });
  });

  test('reset() to another loaded value moves the check', async () => {
    render(<SectionForm defaultValue={12} />);
    await userEvent.click(screen.getByRole('button', { name: 'Load draft' }));
    expect(screen.getByRole('radio', { name: 'Section A' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Section B' })).not.toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Empty draft' }));
    expect(screen.getAllByRole('radio').filter((radio) => radio.checked)).toHaveLength(0);
  });

  test('the ref goes to the first radio button that is not disabled', () => {
    const ref = jest.fn();
    render(<RadioGroup legend="Section" options={SECTIONS} value="" ref={ref} />);
    expect(ref).toHaveBeenCalledTimes(1);
    expect(ref).toHaveBeenCalledWith(screen.getByRole('radio', { name: 'Section A' }));
  });

  test('the second argument of onChange is the option value as given', async () => {
    const onChange = jest.fn();
    render(<RadioGroup legend="Section" options={SECTIONS} value="" onChange={onChange} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Section B' }));
    expect(onChange.mock.calls[0][1]).toBe(12);
  });
});
