import { MotionConfig } from 'motion/react';
import { Outlet } from 'react-router';
import { AuthProvider } from '../../auth/AuthProvider';

/**
 * Top of the route tree: everything below can use useAuth(). Motion follows the visitor's
 * "reduce motion" setting everywhere (transforms are skipped, fades kept).
 */
export function Root() {
  return (
    <MotionConfig reducedMotion="user">
      <AuthProvider>
        <Outlet />
      </AuthProvider>
    </MotionConfig>
  );
}
