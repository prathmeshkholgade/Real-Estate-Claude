import { render, screen } from '@testing-library/react';
import { ProgressBar } from '../ProgressBar.jsx';

describe('ProgressBar', () => {
  test('is a progressbar named by its label, with its value and range', () => {
    render(<ProgressBar label="Importing students" metaText="2,170 of 3,500" value={62} />);
    const bar = screen.getByRole('progressbar', { name: 'Importing students' });
    expect(bar).toHaveAttribute('aria-valuemin', '0');
    expect(bar).toHaveAttribute('aria-valuemax', '100');
    expect(bar).toHaveAttribute('aria-valuenow', '62');
    expect(screen.getByText('2,170 of 3,500')).toBeInTheDocument();
  });

  test('the value text is the given one, or else the count shown', () => {
    const { rerender } = render(
      <ProgressBar label="Importing" metaText="2,170 of 3,500" value={62} />,
    );
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '2,170 of 3,500');
    rerender(
      <ProgressBar label="Importing" metaText="2,170 of 3,500" valueText="62 percent" value={62} />,
    );
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '62 percent');
  });

  test('the fill is value of max, kept between 0 and 100 percent', () => {
    const { container, rerender } = render(<ProgressBar label="Importing" value={1} max={4} />);
    const fill = () => container.querySelector('[role="progressbar"] > div');
    expect(fill()).toHaveStyle({ width: '25%' });
    rerender(<ProgressBar label="Importing" value={5000} max={3500} />);
    expect(fill()).toHaveStyle({ width: '100%' });
    rerender(<ProgressBar label="Importing" value={-4} max={3500} />);
    expect(fill()).toHaveStyle({ width: '0%' });
  });

  test('in the error state the error text replaces the count and describes the bar', () => {
    render(
      <ProgressBar
        label="Importing students"
        metaText="2,170 of 3,500"
        value={62}
        state="error"
        errorText="Stopped at row 2,170"
      />,
    );
    expect(screen.queryByText('2,170 of 3,500')).not.toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAccessibleDescription('Stopped at row 2,170');
  });

  test('without an error the bar has no description', () => {
    render(<ProgressBar label="Importing" metaText="1 of 2" value={50} state="complete" />);
    expect(screen.getByRole('progressbar')).not.toHaveAttribute('aria-describedby');
  });

  test('aria-valuenow is kept between 0 and max', () => {
    const { rerender } = render(<ProgressBar label="Importing" value={140} max={100} />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
    rerender(<ProgressBar label="Importing" value={-5} max={100} />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
  });
});
