// mypage feature の Query Key。すべて 'mypage' から始め、ユーザー固有のため Firebase UID を含める。
import type { MyItemsFilter } from '../types'

import { meKey } from '@/features/auth'
export const mypageKeys = {
  all: (uid: string) => ['mypage', uid] as const,
  me: meKey,
  items: (uid: string, userId: string, filter: MyItemsFilter, offset: number) =>
    [...mypageKeys.all(uid), 'items', userId, filter, offset] as const,
}
