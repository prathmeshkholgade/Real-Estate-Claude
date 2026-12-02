import Home from '../pages/Home/Home.jsx';
import NotFound from '../pages/NotFound/NotFound.jsx';
import Login from '../modules/auth/pages/Login/Login.jsx';
import TwoStepVerification from '../modules/auth/pages/TwoStepVerification/TwoStepVerification.jsx';

// Shared file: modules add their routes here (wrap protected ones in <ProtectedRoute roles={[...]} />).
export const routes = [
  { path: '/', element: <Home /> },
  { path: '/login', element: <Login /> },
  { path: '/login/verify', element: <TwoStepVerification /> },
  { path: '*', element: <NotFound /> },
];
