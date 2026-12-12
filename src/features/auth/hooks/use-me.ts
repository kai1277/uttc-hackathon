import { useQuery } from '@tanstack/react-query'
import { getMe } from '../api/me'
import { useAuth } from './use-auth'
export const meKey = (uid: string) => ['users', 'me', uid] as const
export function useMe() {
  const { user, status } = useAuth()
  return useQuery({
    queryKey: meKey(user?.uid ?? ''),
    enabled: status === 'signed-in',
    queryFn: ({ signal }) => getMe(signal),
    retry: false,
    retryOnMount: false,
    staleTime: Infinity,
  })
}
