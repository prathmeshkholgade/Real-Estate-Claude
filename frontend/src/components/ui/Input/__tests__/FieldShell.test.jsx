import { render, screen } from '@testing-library/react';
import { TextInput } from '../TextInput.jsx';

// Figma draws the helper text of a disabled Input / Text in text-disabled, not text-secondary.
describe('FieldShell helper text', () => {
  test('is the secondary colour while the field is enabled', () => {
    render(<TextInput label="Name" helperText="As on the certificate" />);
    expect(screen.getByText('As on the certificate')).toHaveClass('helper');
    expect(screen.getByText('As on the certificate')).not.toHaveClass('helperDisabled');
  });

  test('is the disabled colour while the field is disabled', () => {
    render(<TextInput label="Name" helperText="As on the certificate" disabled />);
    expect(screen.getByText('As on the certificate')).toHaveClass('helper', 'helperDisabled');
  });

  test('the field size M is 40 px and L stays the default', () => {
    const { container, rerender } = render(<TextInput label="Name" size="M" />);
    expect(container.querySelector('.field')).toHaveClass('fieldM');
    rerender(<TextInput label="Name" />);
    expect(container.querySelector('.field')).not.toHaveClass('fieldM');
  });
});
