import { useSelector } from 'react-redux';
import { Navigate, Outlet, useLocation } from 'react-router';
import { selectAccessToken, selectCurrentUser } from '../../modules/auth/store/authSlice.js';

export const LOGIN_PATH = '/login';

// UX only: the API enforces authorization.
// <ProtectedRoute roles={['admin']} /> as a layout route, or wrapping children.
export default function ProtectedRoute({ roles, children }) {
  const token = useSelector(selectAccessToken);
  const user = useSelector(selectCurrentUser);
  const location = useLocation();

  if (!token) return <Navigate to={LOGIN_PATH} replace state={{ from: location }} />;
  if (roles?.length && !roles.some((role) => user?.roles?.includes(role))) {
    return <Navigate to="/" replace />;
  }
  return children ?? <Outlet />;
}
