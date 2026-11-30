import Home from '../pages/Home/Home.jsx';
import NotFound from '../pages/NotFound/NotFound.jsx';

// Shared file: modules add their routes here (wrap protected ones in <ProtectedRoute roles={[...]} />).
export const routes = [
  { path: '/', element: <Home /> },
  { path: '*', element: <NotFound /> },
];
