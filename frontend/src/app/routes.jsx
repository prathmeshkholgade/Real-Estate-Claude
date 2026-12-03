import ProtectedRoute from '../components/routing/ProtectedRoute.jsx';
import Home from '../pages/Home/Home.jsx';
import NotFound from '../pages/NotFound/NotFound.jsx';
import Login from '../modules/auth/pages/Login/Login.jsx';
import TwoStepVerification from '../modules/auth/pages/TwoStepVerification/TwoStepVerification.jsx';

// Shared file: modules add their routes here. Protected pages are wrapped in <ProtectedRoute />,
// with roles={[ROLE_CODES...]} and/or permissions={[PERMISSIONS...]} from @real-estate/shared
// (AUTH-006). Home: any signed-in staff member (the API refuses non-staff accounts).
export const routes = [
  {
    path: '/',
    element: (
      <ProtectedRoute>
        <Home />
      </ProtectedRoute>
    ),
  },
  { path: '/login', element: <Login /> },
  { path: '/login/verify', element: <TwoStepVerification /> },
  { path: '*', element: <NotFound /> },
];
