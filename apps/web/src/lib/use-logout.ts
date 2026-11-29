import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { logout } from '../api/auth.js';
import { clearOffline, setOfflineEnabled } from './offline.js';

/** Signs out, forgets all cached data and goes to the login page (even if the call fails). */
export function useLogout() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: logout,
    onSettled: async () => {
      queryClient.clear();
      // Articles kept for offline reading belong to this account.
      setOfflineEnabled(false);
      await clearOffline();
      await navigate({ to: '/login' });
    },
  });
}
