import { jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LIMITS, studentMessages } from '@real-estate/shared';
import { FileUpload } from '../FileUpload.jsx';

// These texts stand in for the page's own words; the component has no default wording.
const TEXTS = {
  label: 'Birth certificate',
  promptText: 'Drag a file here or',
  browseText: 'browse files',
  removeLabel: 'Remove file',
};

const pdf = (name = 'birth.pdf') => new File(['%PDF-1.4'], name, { type: 'application/pdf' });
const sized = (file, size) => Object.defineProperty(file, 'size', { value: size });

// The file dialog's own filter is not what is tested here, so user-event must not apply it.
const user = userEvent.setup({ applyAccept: false });

const renderUpload = (props = {}) => {
  const onSelect = jest.fn();
  const onReject = jest.fn();
  const onRemove = jest.fn();
  const result = render(
    <FileUpload
      documentType="birth_certificate"
      onSelect={onSelect}
      onReject={onReject}
      onRemove={onRemove}
      {...TEXTS}
      {...props}
    />,
  );
  return { ...result, onSelect, onReject, onRemove };
};

const input = () => screen.getByLabelText('Birth certificate');
const box = (container) => container.querySelector('.box');

describe('FileUpload, choosing a file', () => {
  test('shows the page texts and a file input named by the label', () => {
    renderUpload();
    expect(screen.getByText('Drag a file here or')).toBeInTheDocument();
    expect(screen.getByText('browse files')).toBeInTheDocument();
    expect(input()).toHaveAttribute('type', 'file');
  });

  test('the file dialog offers PDF, JPG and PNG, and a photo only JPG and PNG', () => {
    const { unmount } = renderUpload();
    expect(input()).toHaveAttribute('accept', '.pdf,.jpg,.jpeg,.png');
    unmount();
    renderUpload({ documentType: 'photo' });
    expect(input()).toHaveAttribute('accept', '.jpg,.jpeg,.png');
  });

  test('a good file goes to onSelect and nothing is rejected', async () => {
    const { onSelect, onReject } = renderUpload();
    const file = pdf();
    await user.upload(input(), file);
    expect(onSelect).toHaveBeenCalledWith(file);
    expect(onReject).not.toHaveBeenCalled();
  });

  test.each([
    ['a wrong type', () => new File(['x'], 'notes.txt'), 'birth_certificate', 'type'],
    ['a PDF as a photo', () => pdf('photo.pdf'), 'photo', 'photoType'],
    ['an empty file', () => new File([], 'empty.pdf'), 'birth_certificate', 'empty'],
    [
      'a file over 5 MB',
      () => sized(pdf('big.pdf'), LIMITS.students.documentMaxBytes + 1),
      'birth_certificate',
      'tooLarge',
    ],
    [
      'a name over 255 characters',
      () => pdf(`${'a'.repeat(252)}.pdf`),
      'birth_certificate',
      'nameTooLong',
    ],
  ])('%s is rejected with the shared message, before onSelect', async (_, make, type, key) => {
    const { onSelect, onReject } = renderUpload({ documentType: type });
    const file = make();
    await user.upload(input(), file);
    expect(onReject).toHaveBeenCalledWith(studentMessages.file[key], file);
    expect(onSelect).not.toHaveBeenCalled();
  });

  test('the input is emptied after each choice, so the same file can be chosen again', async () => {
    const { onSelect, onReject } = renderUpload();
    const bad = new File(['x'], 'notes.txt');
    await user.upload(input(), bad);
    expect(input().value).toBe('');
    await user.upload(input(), bad);
    expect(onReject).toHaveBeenCalledTimes(2);
    const good = pdf();
    await user.upload(input(), good);
    expect(input().value).toBe('');
    expect(onSelect).toHaveBeenCalledWith(good);
  });

  test('the error is shown as given and linked to the input', () => {
    renderUpload({ error: 'Choose a PDF, JPG or PNG file' });
    expect(input()).toHaveAttribute('aria-invalid', 'true');
    expect(input()).toHaveAccessibleDescription(/Choose a PDF, JPG or PNG file/);
  });

  test('the helper text describes the input when there is no error', () => {
    renderUpload({ helperText: 'PDF, JPG or PNG, up to 5 MB' });
    expect(input()).toHaveAccessibleDescription(/PDF, JPG or PNG, up to 5 MB/);
  });
});

describe('FileUpload, dropping a file', () => {
  const drop = (target, files) => fireEvent.drop(target, { dataTransfer: { files } });

  test('a dropped good file goes to onSelect', () => {
    const { container, onSelect } = renderUpload();
    const file = pdf();
    drop(box(container), [file]);
    expect(onSelect).toHaveBeenCalledWith(file);
  });

  test('a dropped bad file is rejected with the same message as a chosen one', () => {
    const { container, onSelect, onReject } = renderUpload();
    const file = new File(['x'], 'notes.txt');
    drop(box(container), [file]);
    expect(onReject).toHaveBeenCalledWith(studentMessages.file.type, file);
    expect(onSelect).not.toHaveBeenCalled();
  });

  test('of several dropped files only the first is used', () => {
    const { container, onSelect } = renderUpload();
    const first = pdf('first.pdf');
    drop(box(container), [first, pdf('second.pdf')]);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(first);
  });

  test('a drag over the zone is allowed to drop, and the drop never opens the file', () => {
    const { container } = renderUpload();
    // fireEvent gives false when the page called preventDefault.
    expect(fireEvent.dragOver(box(container))).toBe(false);
    expect(drop(box(container), [pdf()])).toBe(false);
  });

  test('a disabled field takes no file, and a file dropped on it does not open either', () => {
    const { container, onSelect } = renderUpload({ disabled: true });
    expect(fireEvent.dragOver(box(container))).toBe(false);
    drop(box(container), [pdf()]);
    expect(onSelect).not.toHaveBeenCalled();
  });
});

describe('FileUpload, the file card', () => {
  const done = {
    status: 'done',
    fileName: 'birth.pdf',
    statusText: '1.2 MB · Uploaded',
  };

  test('shows the file name and the status text instead of the drop zone', () => {
    renderUpload(done);
    expect(screen.getByText('birth.pdf')).toBeInTheDocument();
    expect(screen.getByText('1.2 MB · Uploaded')).toBeInTheDocument();
    expect(screen.queryByText('Drag a file here or')).not.toBeInTheDocument();
    expect(input()).toHaveAccessibleDescription(/birth\.pdf/);
  });

  test('Remove calls onRemove, with the focus already moved to the field', async () => {
    const focusedOnRemove = [];
    renderUpload({
      ...done,
      onRemove: () => focusedOnRemove.push(document.activeElement === input()),
    });
    await user.click(screen.getByRole('button', { name: 'Remove file' }));
    expect(focusedOnRemove).toEqual([true]);
  });

  test('Replace is there only when its label is given, and opens the file dialog', async () => {
    const { unmount } = renderUpload(done);
    expect(screen.queryByRole('button', { name: 'Replace file' })).not.toBeInTheDocument();
    unmount();
    renderUpload({ ...done, replaceLabel: 'Replace file' });
    const click = jest.fn();
    input().click = click;
    await user.click(screen.getByRole('button', { name: 'Replace file' }));
    expect(click).toHaveBeenCalledTimes(1);
  });

  test('a file chosen through Replace goes to onSelect', async () => {
    const { onSelect } = renderUpload({ ...done, replaceLabel: 'Replace file' });
    const file = pdf('new.pdf');
    await user.upload(input(), file);
    expect(onSelect).toHaveBeenCalledWith(file);
  });

  test('uploading: a progress bar for screen readers, no Replace, new files ignored', async () => {
    const { container, onSelect } = renderUpload({
      status: 'uploading',
      fileName: 'birth.pdf',
      statusText: 'Uploading… 0.6 of 1.1 MB (55%)',
      percent: 55,
      replaceLabel: 'Replace file',
    });
    const bar = screen.getByRole('progressbar', { name: 'birth.pdf' });
    expect(bar).toHaveAttribute('aria-valuenow', '55');
    expect(bar).toHaveAttribute('aria-valuemin', '0');
    expect(bar).toHaveAttribute('aria-valuemax', '100');
    expect(screen.getByText('Uploading… 0.6 of 1.1 MB (55%)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Replace file' })).not.toBeInTheDocument();
    await user.upload(input(), pdf());
    fireEvent.drop(box(container), { dataTransfer: { files: [pdf()] } });
    expect(onSelect).not.toHaveBeenCalled();
  });

  test('the percent is kept between 0 and 100', () => {
    renderUpload({ status: 'uploading', fileName: 'birth.pdf', percent: 140 });
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
  });

  test('a disabled field cannot remove its file', () => {
    renderUpload({ ...done, disabled: true });
    expect(screen.getByRole('button', { name: 'Remove file' })).toBeDisabled();
  });
});

describe('FileUpload, the form', () => {
  test('onBlur is called when the focus leaves the field, not when it moves in it', async () => {
    const onBlur = jest.fn();
    render(
      <>
        <FileUpload
          documentType="birth_certificate"
          status="done"
          fileName="birth.pdf"
          statusText="1.2 MB · Uploaded"
          onBlur={onBlur}
          {...TEXTS}
        />
        <button type="button">Next field</button>
      </>,
    );
    input().focus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Remove file' })).toHaveFocus();
    expect(onBlur).not.toHaveBeenCalled();
    await user.tab();
    expect(onBlur).toHaveBeenCalledTimes(1);
  });

  test('the ref is the file input and the name is its name', () => {
    const ref = jest.fn();
    renderUpload({ ref, name: 'birthCertificate' });
    expect(ref).toHaveBeenCalledWith(input());
    expect(input()).toHaveAttribute('name', 'birthCertificate');
  });
});

describe('FileUpload, another kind of file', () => {
  const csv = (name = 'students.csv') => new File(['a,b'], name, { type: 'text/csv' });

  test('validate replaces the document check: its message goes to onReject', async () => {
    const validate = jest.fn((file) => (file.name.endsWith('.csv') ? null : 'Choose a CSV file'));
    const { onSelect, onReject } = renderUpload({ validate, accept: '.csv' });
    expect(input()).toHaveAttribute('accept', '.csv');
    const good = csv();
    await user.upload(input(), good);
    expect(validate).toHaveBeenCalledWith(good);
    expect(onSelect).toHaveBeenCalledWith(good);
    const bad = pdf();
    await user.upload(input(), bad);
    expect(onReject).toHaveBeenCalledWith('Choose a CSV file', bad);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  test('with validate, the document rules are not applied to a CSV', async () => {
    const { onSelect, onReject } = renderUpload({ validate: () => null });
    await user.upload(input(), csv());
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onReject).not.toHaveBeenCalled();
  });

  test('a dropped file goes through validate too', () => {
    const { container, onReject } = renderUpload({ validate: () => 'Not this one' });
    const file = csv();
    fireEvent.drop(box(container), { dataTransfer: { files: [file] } });
    expect(onReject).toHaveBeenCalledWith('Not this one', file);
  });
});

describe('FileUpload, while uploading and for screen readers', () => {
  const uploading = { status: 'uploading', fileName: 'birth.pdf', percent: 10 };

  test('a click on the input (from its label or Space too) does not open the dialog', () => {
    const { rerender } = renderUpload(uploading);
    // fireEvent gives false when the page called preventDefault.
    expect(fireEvent.click(input())).toBe(false);
    rerender(<FileUpload documentType="birth_certificate" {...TEXTS} />);
    expect(fireEvent.click(input())).toBe(true);
  });

  test('the focus stays where it is when a click is refused', async () => {
    renderUpload(uploading);
    input().focus();
    await user.click(input());
    expect(input()).toHaveFocus();
  });

  test('has a status region from the start, empty', () => {
    renderUpload();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  test('the region says the status text once when the upload starts and when it is done', () => {
    const { rerender } = renderUpload();
    const props = { documentType: 'birth_certificate', fileName: 'birth.pdf', ...TEXTS };
    rerender(<FileUpload {...props} status="uploading" statusText="Uploading… 0% of 1.1 MB" />);
    expect(screen.getByRole('status')).toHaveTextContent('Uploading… 0% of 1.1 MB');
    // The percent changes all the time: that is not said again.
    rerender(<FileUpload {...props} status="uploading" statusText="Uploading… 55%" percent={55} />);
    expect(screen.getByRole('status')).toHaveTextContent('Uploading… 0% of 1.1 MB');
    rerender(<FileUpload {...props} status="done" statusText="1.2 MB · Uploaded" />);
    expect(screen.getByRole('status')).toHaveTextContent('1.2 MB · Uploaded');
  });

  test('the region says a refusal when the error appears', () => {
    const { rerender } = renderUpload();
    const message = 'Choose a PDF, JPG or PNG file';
    rerender(<FileUpload documentType="birth_certificate" {...TEXTS} error={message} />);
    expect(screen.getByRole('status')).toHaveTextContent(message);
    rerender(<FileUpload documentType="birth_certificate" {...TEXTS} />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });
});

describe('FileUpload, the same refusal twice', () => {
  const region = () => screen.getByRole('status');

  test('is announced each time: the text node is replaced', async () => {
    renderUpload();
    await user.upload(input(), new File(['x'], 'notes.txt'));
    const first = region().firstElementChild;
    expect(first).toHaveTextContent(studentMessages.file.type);
    await user.upload(input(), new File(['x'], 'other.txt'));
    const second = region().firstElementChild;
    expect(second).toHaveTextContent(studentMessages.file.type);
    expect(second).not.toBe(first);
  });

  test('is not announced again when the page then sets the same text as error', async () => {
    const { rerender } = renderUpload();
    await user.upload(input(), new File(['x'], 'notes.txt'));
    const announced = region().firstElementChild;
    rerender(
      <FileUpload
        documentType="birth_certificate"
        {...TEXTS}
        error={studentMessages.file.type}
      />,
    );
    expect(region().firstElementChild).toBe(announced);
  });

  test('a different error set by the page is announced', async () => {
    const { rerender } = renderUpload();
    await user.upload(input(), new File(['x'], 'notes.txt'));
    rerender(<FileUpload documentType="birth_certificate" {...TEXTS} error="Upload failed" />);
    expect(region()).toHaveTextContent('Upload failed');
  });
});
