import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../lib/auth';
import { fetchUnreadCount } from '../lib/inbox-api';

export function UnreadBadge() {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: ['unread'],
    queryFn: ({ signal }) => fetchUnreadCount(signal),
    enabled: !!user,
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });

  if (!user) return null;
  const n = q.data?.unread ?? 0;
  if (n <= 0) return null;
  const label = n > 99 ? '99+' : String(n);

  return (
    <span className="badge" aria-label={`${n} unread notifications`}>
      <span className="badge-pulse" aria-hidden="true" />
      {label}
    </span>
  );
}
