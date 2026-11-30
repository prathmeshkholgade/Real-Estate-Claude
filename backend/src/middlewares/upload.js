import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { commonMessages } from '@real-estate/shared';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

// Allowed MIME type -> stored file extension. Pass a subset per route with allowedTypes.
export const MIME_EXTENSIONS = Object.freeze({
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
});

export const IMAGE_TYPES = Object.freeze(['image/jpeg', 'image/png', 'image/webp']);

const MULTER_MESSAGES = {
  LIMIT_FILE_SIZE: commonMessages.file.tooLarge,
  LIMIT_FILE_COUNT: commonMessages.file.tooMany,
  LIMIT_UNEXPECTED_FILE: commonMessages.file.tooMany,
};

/**
 * upload({ field, maxCount, allowedTypes, subdir }) -> middleware.
 * Files go to UPLOAD_DIR/<subdir> (outside src/, never served statically) under a random name.
 * The extension comes from the allowed MIME type, never from the user's file name.
 * Errors become 422 VALIDATION_ERROR with the shared message on the file field.
 */
export const upload = ({ field, maxCount = 1, allowedTypes = IMAGE_TYPES, subdir = '' }) => {
  const dir = path.join(env.UPLOAD_PATH, subdir);
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => fs.mkdir(dir, { recursive: true }, (err) => cb(err, dir)),
    filename: (_req, file, cb) =>
      cb(null, `${crypto.randomUUID()}${MIME_EXTENSIONS[file.mimetype]}`),
  });
  const handler = multer({
    storage,
    limits: { fileSize: env.UPLOAD_MAX_FILE_SIZE_MB * 1024 * 1024, files: maxCount },
    fileFilter: (_req, file, cb) => {
      if (allowedTypes.includes(file.mimetype) && MIME_EXTENSIONS[file.mimetype])
        return cb(null, true);
      return cb(
        new AppError('VALIDATION_ERROR', {
          fields: { [field]: [commonMessages.file.invalidType] },
        }),
      );
    },
  })[maxCount === 1 ? 'single' : 'array'](field, maxCount);

  return (req, res, next) =>
    handler(req, res, (err) => {
      if (!err) return next();
      if (err instanceof multer.MulterError) {
        const message = MULTER_MESSAGES[err.code] ?? commonMessages.invalidInput;
        return next(
          new AppError('VALIDATION_ERROR', { fields: { [err.field ?? field]: [message] } }),
        );
      }
      return next(err);
    });
};
