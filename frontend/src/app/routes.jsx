import AppShell from '../components/layout/AppShell.jsx';
import ProtectedRoute from '../components/routing/ProtectedRoute.jsx';
import Home from '../pages/Home/Home.jsx';
import NotFound from '../pages/NotFound/NotFound.jsx';
import Login from '../modules/auth/pages/Login/Login.jsx';
import TwoStepVerification from '../modules/auth/pages/TwoStepVerification/TwoStepVerification.jsx';

// Shared file: modules add their routes here. Protected pages are wrapped in <ProtectedRoute />,
// with roles={[ROLE_CODES...]} and/or permissions={[PERMISSIONS...]} from @real-estate/shared
// (AUTH-006). Home: any signed-in staff member (the API refuses non-staff accounts).
// A signed-in page gets the sidebar, top bar and user menu by being a child of the ONE AppShell
// route below (see components/layout/AppShell.jsx); the login pages stay outside it. Never add a
// second AppShell or put a signed-in page outside ProtectedRoute. A page that needs a permission
// goes into the children of the AppShell route behind its own ProtectedRoute, for example:
//   { element: <ProtectedRoute permissions={[PERMISSIONS.PARENTS_VIEW]} />,
//     children: [{ path: '/parents', element: <Parents /> }] },
export const routes = [
  {
    element: <ProtectedRoute />,
    children: [
      {
        element: <AppShell />,
        children: [{ path: '/', element: <Home /> }],
      },
    ],
  },
  { path: '/login', element: <Login /> },
  { path: '/login/verify', element: <TwoStepVerification /> },
  { path: '*', element: <NotFound /> },
];
