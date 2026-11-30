import { commonMessages } from '@real-estate/shared';
import { AppError } from '../utils/AppError.js';

export const notFound = (_req, _res, next) =>
  next(new AppError('NOT_FOUND', { message: commonMessages.routeNotFound }));
