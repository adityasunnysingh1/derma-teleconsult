import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { hasAdminSession } from '../lib/admin-api';

export function AdminRoute({ children }: { children: ReactNode }) {
  const location = useLocation();
  if (!hasAdminSession()) {
    return <Navigate to="/admin/login" state={{ from: location.pathname }} replace />;
  }
  return <>{children}</>;
}