// The new fields inside a real react-hook-form, checked against the shared schema of the student
// details step (STU-002): shared messages, the date as YYYY-MM-DD, and server errors.
import { jest } from '@jest/globals';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { joiResolver } from '@hookform/resolvers/joi';
import {
  NATIONALITIES,
  VALIDATION_OPTIONS,
  commonMessages,
  studentDetailsSchema,
  studentMessages,
} from '@real-estate/shared';
import { applyServerErrors } from '../../../lib/applyServerErrors.js';
import { Button } from '../Button/Button.jsx';
import { DateInput } from '../DateInput/DateInput.jsx';
import { TextInput } from '../Input/TextInput.jsx';
import { RadioGroup } from '../Radio/RadioGroup.jsx';
import { Select } from '../Select/Select.jsx';

// The school's date, as the page gets it from the API (never the browser's clock).
const TODAY = '2014-03-15';

// Labels, placeholders and calendar names stand in for the page's own words.
const CALENDAR_LABELS = {
  calendar: 'Choose a date',
  openCalendar: 'Open calendar',
  previousMonth: 'Previous month',
  nextMonth: 'Next month',
  chooseYear: 'Choose a year',
  previousYears: 'Previous years',
  nextYears: 'Next years',
};
const GENDER_OPTIONS = [
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
  { value: 'other', label: 'Other' },
];
const NATIONALITY_OPTIONS = NATIONALITIES.map(([value, label]) => ({ value, label }));

const EMPTY = { fullName: '', dateOfBirth: '', gender: '', nationality: '' };
// A saved draft, as the API sends it.
const DRAFT = {
  fullName: 'Asha Rao',
  dateOfBirth: '2012-03-14',
  gender: 'male',
  nationality: 'IN',
};

function StudentDetailsForm({ onValid, submitError, defaultValues = EMPTY }) {
  const [formError, setFormError] = useState(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    reset,
    formState: { errors },
  } = useForm({
    resolver: joiResolver(studentDetailsSchema, VALIDATION_OPTIONS),
    context: { today: TODAY },
    defaultValues,
  });
  const onSubmit = (values) => {
    onValid?.(values);
    if (submitError) setFormError(applyServerErrors(submitError, setError));
  };
  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate>
      {formError && <div role="alert">{formError}</div>}
      <TextInput label="Full name" error={errors.fullName?.message} {...register('fullName')} />
      <Controller
        name="dateOfBirth"
        control={control}
        render={({ field }) => (
          <DateInput
            label="Date of birth"
            today={TODAY}
            labels={CALENDAR_LABELS}
            error={errors.dateOfBirth?.message}
            {...field}
          />
        )}
      />
      <RadioGroup
        legend="Gender"
        options={GENDER_OPTIONS}
        error={errors.gender?.message}
        {...register('gender')}
      />
      <Controller
        name="nationality"
        control={control}
        render={({ field }) => (
          <Select
            label="Nationality"
            options={NATIONALITY_OPTIONS}
            error={errors.nationality?.message}
            {...field}
          />
        )}
      />
      <Button type="submit">Save</Button>
      <button type="button" onClick={() => reset(DRAFT)}>
        Load draft
      </button>
      <button type="button" onClick={() => reset(EMPTY)}>
        Start over
      </button>
    </form>
  );
}

const fullName = () => screen.getByRole('textbox', { name: 'Full name' });
const dateOfBirth = () => screen.getByRole('textbox', { name: 'Date of birth' });
const nationality = () => screen.getByRole('combobox', { name: 'Nationality' });
const save = () => userEvent.click(screen.getByRole('button', { name: 'Save' }));

async function fillValidForm({ date = '14 Mar 2012' } = {}) {
  await userEvent.type(fullName(), 'Asha Rao');
  if (date) await userEvent.type(dateOfBirth(), date);
  await userEvent.click(screen.getByRole('radio', { name: 'Male' }));
  await userEvent.click(nationality());
  await userEvent.keyboard('ind{Enter}');
}

describe('the student details form', () => {
  test('an empty form shows the shared message for every field and focuses the first', async () => {
    const onValid = jest.fn();
    render(<StudentDetailsForm onValid={onValid} />);
    await save();
    expect(await screen.findByText(studentMessages.fullName.required)).toBeInTheDocument();
    expect(screen.getByText(studentMessages.dateOfBirth.required)).toBeInTheDocument();
    expect(screen.getByText(studentMessages.gender.required)).toBeInTheDocument();
    expect(screen.getByText(studentMessages.nationality.required)).toBeInTheDocument();
    expect(onValid).not.toHaveBeenCalled();
    expect(fullName()).toHaveFocus();
  });

  test('each message is linked to its own field', async () => {
    render(<StudentDetailsForm />);
    await save();
    await screen.findByText(studentMessages.fullName.required);
    expect(dateOfBirth()).toHaveAccessibleDescription(studentMessages.dateOfBirth.required);
    expect(nationality()).toHaveAccessibleDescription(studentMessages.nationality.required);
    expect(screen.getByRole('radiogroup', { name: 'Gender' })).toHaveAccessibleDescription(
      studentMessages.gender.required,
    );
  });

  test('a valid form sends the date as YYYY-MM-DD and the nationality as its code', async () => {
    const onValid = jest.fn();
    render(<StudentDetailsForm onValid={onValid} />);
    await fillValidForm();
    await save();
    await waitFor(() => expect(onValid).toHaveBeenCalledTimes(1));
    expect(onValid.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        fullName: 'Asha Rao',
        dateOfBirth: '2012-03-14',
        gender: 'male',
        nationality: 'IN',
      }),
    );
  });

  test('a date picked in the calendar is accepted the same way', async () => {
    const onValid = jest.fn();
    render(<StudentDetailsForm onValid={onValid} />);
    await fillValidForm({ date: null });
    await userEvent.click(screen.getByRole('button', { name: 'Open calendar' }));
    await userEvent.click(screen.getByRole('button', { name: '10 Mar 2014' }));
    expect(dateOfBirth()).toHaveValue('10 Mar 2014');
    await save();
    await waitFor(() => expect(onValid).toHaveBeenCalledTimes(1));
    expect(onValid.mock.calls[0][0].dateOfBirth).toBe('2014-03-10');
  });

  test('text that is not a date gets the shared message for it', async () => {
    render(<StudentDetailsForm />);
    await fillValidForm({ date: 'tomorrow' });
    await save();
    expect(await screen.findByText(studentMessages.dateOfBirth.invalid)).toBeInTheDocument();
    expect(dateOfBirth()).toHaveValue('tomorrow');
    expect(screen.queryByText(studentMessages.fullName.required)).not.toBeInTheDocument();
  });

  test('a day that does not exist gets the same message', async () => {
    render(<StudentDetailsForm />);
    await fillValidForm({ date: '31/02/2012' });
    await save();
    expect(await screen.findByText(studentMessages.dateOfBirth.invalid)).toBeInTheDocument();
  });

  test('today and later are not in the past; the day before is fine', async () => {
    const onValid = jest.fn();
    render(<StudentDetailsForm onValid={onValid} />);
    await fillValidForm({ date: '15/03/2014' });
    await save();
    expect(await screen.findByText(studentMessages.dateOfBirth.past)).toBeInTheDocument();
    expect(onValid).not.toHaveBeenCalled();
    await userEvent.clear(dateOfBirth());
    await userEvent.type(dateOfBirth(), '14/03/2014');
    await save();
    await waitFor(() => expect(onValid).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(studentMessages.dateOfBirth.past)).not.toBeInTheDocument();
    expect(onValid.mock.calls[0][0].dateOfBirth).toBe('2014-03-14');
  });
});

describe('server errors', () => {
  // The API's 422 answer, as RTK Query returns it: no request is made in these tests.
  const answer = (fields) => ({
    status: 422,
    data: {
      success: false,
      error: { code: 'VALIDATION_ERROR', message: commonMessages.invalidInput, fields },
    },
  });

  test('are shown under their fields as the API sent them; the first is focused', async () => {
    const submitError = answer({
      fullName: [studentMessages.fullName.invalid],
      dateOfBirth: [studentMessages.dateOfBirth.past],
    });
    render(<StudentDetailsForm submitError={submitError} />);
    await fillValidForm();
    await save();
    expect(await screen.findByText(studentMessages.fullName.invalid)).toBeInTheDocument();
    expect(screen.getByText(studentMessages.dateOfBirth.past)).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(commonMessages.invalidInput);
    expect(fullName()).toHaveFocus();
    expect(dateOfBirth()).toHaveAccessibleDescription(studentMessages.dateOfBirth.past);
  });

  test('on a Select the focus goes to the combobox', async () => {
    const submitError = answer({ nationality: [studentMessages.nationality.required] });
    render(<StudentDetailsForm submitError={submitError} />);
    await fillValidForm();
    await save();
    expect(await screen.findByText(studentMessages.nationality.required)).toBeInTheDocument();
    expect(nationality()).toHaveFocus();
    expect(nationality()).toHaveAttribute('aria-invalid', 'true');
  });

  test('on a date field the focus goes to the text input', async () => {
    const submitError = answer({ dateOfBirth: [studentMessages.dateOfBirth.past] });
    render(<StudentDetailsForm submitError={submitError} />);
    await fillValidForm();
    await save();
    expect(await screen.findByText(studentMessages.dateOfBirth.past)).toBeInTheDocument();
    expect(dateOfBirth()).toHaveFocus();
  });

  test('on the radio group the focus goes to a radio button', async () => {
    const submitError = answer({ gender: [studentMessages.gender.required] });
    render(<StudentDetailsForm submitError={submitError} />);
    await fillValidForm();
    await save();
    expect(await screen.findByText(studentMessages.gender.required)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Female' })).toHaveFocus();
  });
});

describe('a loaded draft and reset()', () => {
  test('a draft given as the default values is shown in the date and the select', async () => {
    const onValid = jest.fn();
    render(<StudentDetailsForm defaultValues={DRAFT} onValid={onValid} />);
    expect(dateOfBirth()).toHaveValue('14 Mar 2012');
    expect(nationality()).toHaveValue('Indian');
    expect(screen.getByRole('radio', { name: 'Male' })).toBeChecked();
    await save();
    await waitFor(() => expect(onValid).toHaveBeenCalledTimes(1));
    expect(onValid.mock.calls[0][0]).toEqual(expect.objectContaining(DRAFT));
  });

  test('reset() with a draft replaces what was typed and chosen', async () => {
    render(<StudentDetailsForm />);
    await userEvent.type(dateOfBirth(), '1/1/2000');
    await userEvent.click(nationality());
    await userEvent.keyboard('fre{Enter}');
    expect(nationality()).not.toHaveValue('Indian');
    await userEvent.click(screen.getByRole('button', { name: 'Load draft' }));
    expect(dateOfBirth()).toHaveValue('14 Mar 2012');
    expect(nationality()).toHaveValue('Indian');
  });

  test('reset() to an empty form empties the date text and the select', async () => {
    render(<StudentDetailsForm defaultValues={DRAFT} />);
    await userEvent.clear(dateOfBirth());
    await userEvent.type(dateOfBirth(), 'tomorrow');
    await userEvent.click(screen.getByRole('button', { name: 'Start over' }));
    expect(dateOfBirth()).toHaveValue('');
    expect(nationality()).toHaveValue('');
    expect(fullName()).toHaveValue('');
  });

  test('after reset() the date is still a real value that can be sent', async () => {
    const onValid = jest.fn();
    render(<StudentDetailsForm onValid={onValid} />);
    await userEvent.click(screen.getByRole('button', { name: 'Load draft' }));
    await save();
    await waitFor(() => expect(onValid).toHaveBeenCalledTimes(1));
    expect(onValid.mock.calls[0][0].dateOfBirth).toBe('2012-03-14');
    expect(onValid.mock.calls[0][0].nationality).toBe('IN');
  });
});
