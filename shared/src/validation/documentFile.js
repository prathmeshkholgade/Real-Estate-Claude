// What a document file must be (STU-BR-50). The screen checks the chosen file with it before the
// upload, and the API checks the received one, so both say the same words.
import { LIMITS } from '../limits.js';
import { DOCUMENT_FILE_TYPES } from '../constants/students.js';
import { studentMessages } from '../messages/students.messages.js';

const L = LIMITS.students;
const m = studentMessages.file;

/** The file type a name suggests: 'photo.JPEG' -> 'jpg'. The API reads the first bytes instead. */
export const fileTypeFromName = (fileName) => {
  const extension = /\.([a-z0-9]+)$/i.exec(fileName)?.[1].toLowerCase();
  const type = extension === 'jpeg' ? 'jpg' : extension;
  return DOCUMENT_FILE_TYPES.includes(type) ? type : null;
};

/** The message for the field `file`, or null when it is fine. `fileType`: pdf, jpg, png or null. */
export const documentFileError = ({ documentType, fileName, fileType, sizeBytes }) => {
  if (sizeBytes < 1) return m.empty;
  const isPhoto = documentType === 'photo';
  if (!DOCUMENT_FILE_TYPES.includes(fileType) || (isPhoto && fileType === 'pdf')) {
    return isPhoto ? m.photoType : m.type;
  }
  if (sizeBytes > L.documentMaxBytes) return m.tooLarge;
  return fileName.length > L.fileNameMax ? m.nameTooLong : null;
};
