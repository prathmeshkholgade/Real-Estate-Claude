import { jest } from '@jest/globals';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { SearchInput } from '../SearchInput.jsx';

// The labels stand in for the page's own words; the component has no default wording.
function Harness({ initial = '', onChange, onKeyDown, error }) {
  const [value, setValue] = useState(initial);
  return (
    <div onKeyDown={onKeyDown}>
      <SearchInput
        label="Search students"
        clearLabel="Clear search"
        value={value}
        error={error}
        onChange={(text) => {
          setValue(text);
          onChange?.(text);
        }}
      />
    </div>
  );
}

describe('SearchInput', () => {
  test('is a search box named by its label, and reports each keystroke', async () => {
    const onChange = jest.fn();
    render(<Harness onChange={onChange} />);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search students' }), 'ana');
    expect(onChange.mock.calls.map(([text]) => text)).toEqual(['a', 'an', 'ana']);
  });

  test('has no clear button while it is empty', () => {
    render(<Harness />);
    expect(screen.queryByRole('button', { name: 'Clear search' })).not.toBeInTheDocument();
  });

  test('the clear button empties the field and keeps the focus in it', async () => {
    const onChange = jest.fn();
    render(<Harness initial="ana" onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    const input = screen.getByRole('searchbox');
    expect(onChange).toHaveBeenLastCalledWith('');
    expect(input).toHaveValue('');
    expect(input).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Clear search' })).not.toBeInTheDocument();
  });

  test('Escape clears a field that has text and does not reach a dialog around it', async () => {
    const onOuterKeyDown = jest.fn();
    render(<Harness initial="ana" onKeyDown={onOuterKeyDown} />);
    screen.getByRole('searchbox').focus();
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(screen.getByRole('searchbox')).toHaveFocus();
    expect(onOuterKeyDown).not.toHaveBeenCalled();
  });

  test('Escape in an empty field is left to the page', async () => {
    const onOuterKeyDown = jest.fn();
    render(<Harness onKeyDown={onOuterKeyDown} />);
    screen.getByRole('searchbox').focus();
    await userEvent.keyboard('{Escape}');
    expect(onOuterKeyDown).toHaveBeenCalledTimes(1);
  });

  test('an error is shown and linked to the field', () => {
    render(<Harness error="Enter at least 2 characters" />);
    const input = screen.getByRole('searchbox');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Enter at least 2 characters');
  });

  test('a disabled field has no clear button', () => {
    render(<SearchInput label="Search students" clearLabel="Clear search" value="ana" disabled />);
    expect(screen.getByRole('searchbox')).toBeDisabled();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
