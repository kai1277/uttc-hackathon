import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { getMe } from '../api/get-me'
import { mypageKeys } from './query-keys'

/** 自分の情報（U2）。ログイン中のみ取得する。 */
export function useMyProfile() {
  const { status, user } = useAuth()
  const uid = user?.uid ?? ''
  return useQuery({
    queryKey: mypageKeys.me(uid),
    queryFn: ({ signal }) => getMe({ actorUid: uid, signal }),
    enabled: status === 'signed-in',
  })
}
