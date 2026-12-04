import { useId, useRef, useState } from 'react';
import { DOCUMENT_FILE_TYPES, documentFileError, fileTypeFromName } from '@real-estate/shared';
import fileTextIcon from '../../../assets/forms/icon-file-text.svg';
import uploadIcon from '../../../assets/forms/icon-upload.svg';
import removeIcon from '../../../assets/forms/icon-x-small.svg';
import { useMergedRef } from '../../../lib/mergeRefs.js';
import { Button, GhostIconButton } from '../Button/Button.jsx';
import { Icon } from '../Icon/Icon.jsx';
import { FieldShell } from '../Input/FieldShell.jsx';
import styles from './FileUpload.module.css';

// The file name extensions a document may have (a photo is never a PDF), for the file dialog.
const acceptFor = (documentType) =>
  DOCUMENT_FILE_TYPES.filter((type) => !(documentType === 'photo' && type === 'pdf'))
    .flatMap((type) => (type === 'jpg' ? ['.jpg', '.jpeg'] : [`.${type}`]))
    .join(',');

/**
 * Figma "Input / FileUpload": a drop zone (click, keyboard or drag a file onto it) that becomes a
 * file card while a file is uploading or is uploaded. It sends nothing itself: the page uploads.
 * - Controlled by props. status: 'idle' (the drop zone), 'uploading' (the card with `statusText`
 *   and a progress bar for screen readers at `percent`, 0 to 100) or 'done' (the card with
 *   `statusText`). `fileName` and `statusText` ("1.2 MB · Uploaded") are the page's texts.
 * - A chosen or dropped file is checked first. The default check is documentFileError (shared) for
 *   `documentType` (birth_certificate, photo, ...). Another kind of file (the CSV import) gives
 *   `validate(file)`, which returns the message to show or null, and its own `accept`. A file that
 *   passes goes to onSelect(file); one that does not goes to onReject(message, file) and nothing
 *   else happens: the page shows the message in
 *   `error` (shown as given, under the field, in the Figma error colours). The same file can be
 *   chosen again after a failure. Only the first of several dropped files is used. While uploading,
 *   a new file is ignored and the file dialog does not open.
 * - A visually hidden status region (always there, so its changes are announced) says every
 *   refusal (the same message twice in a row too) and `statusText` when the file starts uploading
 *   or is uploaded. An `error` that the page sets is said too, unless it was just said.
 * - The card has a remove button (onRemove; the focus moves to the field first, so it is not lost
 *   when the card goes) and, only when `replaceLabel` is given and status is 'done', a Replace
 *   button that opens the file dialog.
 * - `ref` is the (visually hidden) file input, so a failed submit focuses the field. `name` is its
 *   name. promptText ("Drag a file here or"), browseText ("browse files"), removeLabel,
 *   replaceLabel, helperText and error are the screen's texts: there is no default wording.
 * - accept: the file dialog's filter, from the shared document file types by default.
 */
export function FileUpload({
  label,
  id: idProp,
  name,
  helperText,
  error,
  disabled,
  documentType,
  validate,
  accept,
  status = 'idle',
  fileName,
  statusText,
  percent = 0,
  promptText,
  browseText,
  removeLabel,
  replaceLabel,
  onSelect,
  onReject,
  onRemove,
  onBlur,
  className,
  ref,
}) {
  const autoId = useId();
  const id = idProp ?? autoId;
  const inputRef = useRef(null);
  const setInputRef = useMergedRef(inputRef, ref);
  const [dragging, setDragging] = useState(false);
  // What the status region says. `count` changes with every message, so the same refusal twice in
  // a row is read out twice (the text node is replaced).
  const [live, setLive] = useState({ text: '', count: 0 });
  const isIdle = status === 'idle';
  const isUploading = status === 'uploading';
  const canTakeFile = !disabled && !isUploading;

  const take = (file) => {
    if (!file || !canTakeFile) return;
    const message = validate
      ? validate(file)
      : documentFileError({
          documentType,
          fileName: file.name,
          fileType: fileTypeFromName(file.name),
          sizeBytes: file.size,
        });
    if (message) {
      setLive((current) => ({ text: message, count: current.count + 1 }));
      onReject?.(message, file);
    } else onSelect?.(file);
  };
  // While a file is uploading, a click (also from the label or the Space key) must not open the
  // file dialog: the file chosen there would be dropped. The focus stays where it is.
  const onInputClick = (event) => {
    if (isUploading) event.preventDefault();
  };
  const onInputChange = (event) => {
    const input = event.target;
    take(input.files?.[0]);
    // Empty again, so choosing the same file once more (after a failure) still gives a change.
    input.value = '';
  };
  // Always prevented: a file dropped on a zone that cannot take it must not open in the browser.
  const onDragOver = (event) => {
    event.preventDefault();
    if (canTakeFile) setDragging(true);
  };
  const onDragLeave = (event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false);
  };
  const onDrop = (event) => {
    event.preventDefault();
    setDragging(false);
    take(event.dataTransfer?.files?.[0]);
  };
  // The focus moves between the file input and the buttons without leaving the field.
  const onFieldBlur = (event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) onBlur?.(event);
  };
  const remove = () => {
    // The card is about to leave the page: the focus goes to the field first.
    inputRef.current?.focus();
    onRemove?.();
  };

  const boxClasses = [
    styles.box,
    !isIdle && styles.boxFile,
    dragging && styles.boxDragging,
    error && styles.boxError,
  ]
    .filter(Boolean)
    .join(' ');
  const describedBy = [
    isIdle ? `${id}-prompt` : `${id}-file`,
    error ? `${id}-error` : helperText ? `${id}-helper` : null,
  ]
    .filter(Boolean)
    .join(' ');
  const progress = Math.min(Math.max(percent, 0), 100);
  // The status region also says an error that the page sets (unless it is the refusal that was just
  // said) and the status text from the moment the status changes (not on every percent).
  const [seen, setSeen] = useState({ status, error });
  if (seen.status !== status || seen.error !== error) {
    setSeen({ status, error });
    const text = error || (isIdle ? '' : (statusText ?? ''));
    if (text !== live.text) setLive({ text, count: live.count + 1 });
  }
  return (
    <FieldShell
      id={id}
      label={label}
      helperText={helperText}
      error={error}
      disabled={disabled}
      size="auto"
      className={className}
      fieldClassName={boxClasses}
      fieldProps={{ onDragOver, onDragLeave, onDrop, onBlur: onFieldBlur }}
    >
      <input
        ref={setInputRef}
        id={id}
        name={name}
        type="file"
        className={isIdle ? styles.inputOverZone : 'visually-hidden'}
        accept={accept ?? acceptFor(documentType)}
        disabled={disabled}
        tabIndex={isUploading ? -1 : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        onClick={onInputClick}
        onChange={onInputChange}
      />
      <span role="status" className="visually-hidden">
        {live.text && <span key={live.count}>{live.text}</span>}
      </span>
      {isIdle ? (
        <div className={styles.zone}>
          <Icon src={uploadIcon} size="lg" className={styles.uploadIcon} />
          <p id={`${id}-prompt`} className={styles.prompt}>
            <span>{promptText}</span>
            <span className={styles.browse}>{browseText}</span>
          </p>
        </div>
      ) : (
        <div className={styles.file}>
          <Icon src={fileTextIcon} size="lg" className={styles.fileIcon} />
          <div id={`${id}-file`} className={styles.details}>
            <p className={styles.fileName} title={fileName}>
              {fileName}
            </p>
            <p className={styles.fileStatus}>{statusText}</p>
          </div>
          {isUploading && (
            <span
              role="progressbar"
              className="visually-hidden"
              aria-label={fileName}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress}
            />
          )}
          {status === 'done' && replaceLabel && !disabled && (
            <Button
              variant="tertiary"
              size="S"
              className={styles.replace}
              onClick={() => inputRef.current?.click()}
            >
              {replaceLabel}
            </Button>
          )}
          <GhostIconButton
            size="S"
            icon={removeIcon}
            label={removeLabel}
            disabled={disabled}
            onClick={remove}
          />
        </div>
      )}
    </FieldShell>
  );
}
