import { render, screen, within } from '@testing-library/react';
import { ProgressSteps } from '../ProgressSteps.jsx';

const STEPS = ['Student', 'Parents', 'Address', 'Documents'];

// The texts here stand in for the page's own words; the component has no default wording.
const renderSteps = (current) =>
  render(
    <ProgressSteps steps={STEPS} current={current} label="Registration steps" doneLabel="done" />,
  );

describe('ProgressSteps', () => {
  test('is a list named by the label, with one item per step in order', () => {
    renderSteps(2);
    const list = screen.getByRole('list', { name: 'Registration steps' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(4);
    expect(items[0]).toHaveTextContent('Student');
    expect(items[3]).toHaveTextContent('Documents');
  });

  test('only the current step has aria-current="step"', () => {
    renderSteps(3);
    const items = screen.getAllByRole('listitem');
    expect(items.map((item) => item.getAttribute('aria-current'))).toEqual([
      null,
      null,
      'step',
      null,
    ]);
  });

  test('a finished step says so in words, and the others do not', () => {
    renderSteps(3);
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Student done');
    expect(items[1]).toHaveTextContent('Parents done');
    expect(items[2]).not.toHaveTextContent('done');
    expect(items[3]).not.toHaveTextContent('done');
  });

  test('the number or check picture is hidden from screen readers', () => {
    renderSteps(2);
    const item = screen.getAllByRole('listitem')[1];
    expect(item.querySelector('[aria-hidden="true"]')).toHaveTextContent('2');
  });

  test('without a doneLabel nothing is added to a finished step', () => {
    render(<ProgressSteps steps={STEPS} current={3} label="Registration steps" />);
    expect(screen.getAllByRole('listitem')[0]).toHaveTextContent(/^Student$/);
  });

  test('the list role is written out, as Safari drops it from a list without bullets', () => {
    renderSteps(1);
    expect(screen.getByRole('list')).toHaveAttribute('role', 'list');
  });
});
