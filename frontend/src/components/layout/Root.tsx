import { Outlet } from 'react-router';
import { AuthProvider } from '../../auth/AuthProvider';

/** Top of the route tree: everything below can use useAuth(). */
export function Root() {
  return (
    <AuthProvider>
      <Outlet />
    </AuthProvider>
  );
}
