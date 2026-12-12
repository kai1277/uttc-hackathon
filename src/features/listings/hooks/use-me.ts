import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { getMe } from '../api/get-me'
import { listingKeys } from './query-keys'

/** 自分の情報（内部ユーザー UUID）。ログイン中のみ取得する。 */
export function useMe() {
  const { status, user } = useAuth()
  const uid = user?.uid ?? ''
  return useQuery({
    queryKey: listingKeys.me(uid),
    queryFn: ({ signal }) => getMe(uid, { signal }),
    enabled: status === 'signed-in' && uid !== '',
  })
}
