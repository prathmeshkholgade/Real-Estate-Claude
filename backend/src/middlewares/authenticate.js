import { AppError } from '../utils/AppError.js';
import { verifyAccessToken } from '../utils/jwt.js';

// Requires a valid access token in "Authorization: Bearer <token>". Sets req.user = { id, schoolId, roles }
// (schoolId is null for a super admin). requirePermission(...) is added by the auth module (stage 5).
export const authenticate = (req, _res, next) => {
  const [scheme, token] = (req.get('authorization') ?? '').split(' ');
  if (scheme !== 'Bearer' || !token) return next(new AppError('UNAUTHORIZED'));
  try {
    const payload = verifyAccessToken(token);
    req.user = {
      id: Number(payload.sub),
      schoolId: Number.isInteger(payload.schoolId) ? payload.schoolId : null,
      roles: Array.isArray(payload.roles) ? payload.roles : [],
    };
    return next();
  } catch {
    return next(new AppError('UNAUTHORIZED'));
  }
};

// Use after authenticate: authorize('admin', 'agent'). With no roles, any logged-in user passes.
// Permission checks (per action) are added by the auth module.
export const authorize =
  (...roles) =>
  (req, _res, next) => {
    if (!req.user) return next(new AppError('UNAUTHORIZED'));
    if (roles.length && !req.user.roles.some((role) => roles.includes(role))) {
      return next(new AppError('FORBIDDEN'));
    }
    return next();
  };
