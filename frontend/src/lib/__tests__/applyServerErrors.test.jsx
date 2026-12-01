import { jest } from '@jest/globals';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { joiResolver } from '@hookform/resolvers/joi';
import { VALIDATION_OPTIONS, commonMessages, paginationQuerySchema } from '@real-estate/shared';
import { applyServerErrors } from '../applyServerErrors.js';

// The API's 422 response for pageSize=101, as RTK Query returns it.
const serverError = {
  status: 422,
  data: {
    success: false,
    error: {
      code: 'VALIDATION_ERROR',
      message: commonMessages.invalidInput,
      fields: { pageSize: [commonMessages.pageSize.max] },
    },
  },
};

function TestForm({ submitError }) {
  const [formError, setFormError] = useState(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: joiResolver(paginationQuerySchema, VALIDATION_OPTIONS),
    defaultValues: { page: '1', pageSize: '20' },
  });
  const onSubmit = () => setFormError(applyServerErrors(submitError, setError));
  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate>
      {formError && <div role="alert">{formError}</div>}
      <label htmlFor="page">Page</label>
      <input id="page" {...register('page')} aria-describedby="page-error" />
      {errors.page && <p id="page-error">{errors.page.message}</p>}
      <label htmlFor="pageSize">Page size</label>
      <input id="pageSize" {...register('pageSize')} aria-describedby="pageSize-error" />
      {errors.pageSize && <p id="pageSize-error">{errors.pageSize.message}</p>}
      <button type="submit">Save</button>
    </form>
  );
}

describe('applyServerErrors', () => {
  test('puts the API field error on the right field with the exact shared message', async () => {
    render(<TestForm submitError={serverError} />);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    const pageSize = screen.getByLabelText('Page size');
    expect(await screen.findByText(commonMessages.pageSize.max)).toBeInTheDocument();
    expect(pageSize).toHaveAccessibleDescription(commonMessages.pageSize.max);
    expect(screen.getByLabelText('Page')).not.toHaveAccessibleDescription();
    expect(screen.getByRole('alert')).toHaveTextContent(commonMessages.invalidInput);
  });

  test('client validation shows the same shared message as the API', async () => {
    render(<TestForm submitError={serverError} />);
    const pageSize = screen.getByLabelText('Page size');
    await userEvent.clear(pageSize);
    await userEvent.type(pageSize, '101');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(commonMessages.pageSize.max)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('returns the network message when the server cannot be reached', () => {
    const setError = jest.fn();
    expect(applyServerErrors({ status: 'FETCH_ERROR' }, setError)).toBe(
      commonMessages.networkError,
    );
    expect(setError).not.toHaveBeenCalled();
  });

  test('returns the internal error message for an unknown error shape', () => {
    expect(applyServerErrors({ status: 500 }, jest.fn())).toBe(commonMessages.internalError);
  });
});
