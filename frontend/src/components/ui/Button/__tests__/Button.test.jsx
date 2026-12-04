// STU-002: Button variants Secondary and Destructive, the loading state and Ghost-Icon.
import { jest } from '@jest/globals';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Button, GhostIconButton } from '../Button.jsx';

describe('Button variants', () => {
  test.each(['primary', 'secondary', 'destructive', 'tertiary'])(
    '%s is a button with its name',
    (variant) => {
      render(<Button variant={variant}>Export list</Button>);
      expect(screen.getByRole('button', { name: 'Export list' })).toHaveClass('button', variant);
    },
  );

  test('a click reaches onClick', async () => {
    const onClick = jest.fn();
    render(
      <Button variant="secondary" onClick={onClick}>
        Export list
      </Button>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Export list' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  test('disabled does nothing', async () => {
    const onClick = jest.fn();
    render(
      <Button variant="destructive" disabled onClick={onClick}>
        Deactivate school
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Deactivate school' });
    expect(button).toBeDisabled();
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe('Button loading', () => {
  test('primary becomes disabled and busy, and keeps its name', () => {
    render(
      <Button loading onClick={() => {}}>
        Log in
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Log in' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
  });

  test('secondary stays focusable: the focus is not lost when it starts loading', () => {
    const { rerender } = render(<Button variant="secondary">Export list</Button>);
    const button = screen.getByRole('button', { name: 'Export list' });
    button.focus();
    rerender(
      <Button variant="secondary" loading>
        Export list
      </Button>,
    );
    expect(button).toHaveFocus();
    expect(button).toBeEnabled();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAttribute('aria-busy', 'true');
  });

  test('a loading destructive button ignores clicks and does not submit its form', async () => {
    const onClick = jest.fn();
    const onSubmit = jest.fn((event) => event.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <Button variant="destructive" type="submit" loading onClick={onClick}>
          Deactivate school
        </Button>
      </form>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Deactivate school' }));
    expect(onClick).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  test('tertiary has no loading state', () => {
    render(
      <Button variant="tertiary" loading>
        Back
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Back' });
    expect(button).toBeEnabled();
    expect(button).not.toHaveAttribute('aria-busy');
  });
});

describe('GhostIconButton', () => {
  test('the label is its name and its tooltip', () => {
    render(<GhostIconButton icon="bell.svg" label="Notifications" />);
    const button = screen.getByRole('button', { name: 'Notifications' });
    expect(button).toHaveAttribute('title', 'Notifications');
    expect(button).toHaveClass('ghost', 'ghostM');
  });

  test('size S, M and L', () => {
    render(
      <>
        <GhostIconButton icon="bell.svg" label="Small" size="S" />
        <GhostIconButton icon="bell.svg" label="Large" size="L" />
      </>,
    );
    expect(screen.getByRole('button', { name: 'Small' })).toHaveClass('ghostS');
    expect(screen.getByRole('button', { name: 'Large' })).toHaveClass('ghostL');
  });

  test('a click reaches onClick', async () => {
    const onClick = jest.fn();
    render(<GhostIconButton icon="bell.svg" label="Notifications" onClick={onClick} />);
    await userEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  test('ariaDisabled and loading do nothing but keep the focus', async () => {
    const onClick = jest.fn();
    const { rerender } = render(
      <GhostIconButton icon="bell.svg" label="Notifications" onClick={onClick} />,
    );
    const button = screen.getByRole('button', { name: 'Notifications' });
    button.focus();
    rerender(<GhostIconButton icon="bell.svg" label="Notifications" onClick={onClick} loading />);
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute('aria-busy', 'true');
    await userEvent.click(button);
    rerender(
      <GhostIconButton icon="bell.svg" label="Notifications" onClick={onClick} ariaDisabled />,
    );
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(onClick).not.toHaveBeenCalled();
  });
});
