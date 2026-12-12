// U3 PATCH /api/me — 表示名の変更。値の検証は utils/display-name.ts（サーバーでも検証される）。
import { marketplaceRequest } from '@/features/transactions'
import type { UserMe } from '../types'
import { parseUserMe } from './parse'

const PATH = '/api/me'

/** options.isSessionActive は【暫定・モック専用】開始時のセッションの照合。正式 API 接続時は削除する。 */
export async function updateMe(
  input: { display_name: string },
  options: { actorUid: string; isSessionActive?: () => boolean },
): Promise<UserMe> {
  const body = await marketplaceRequest(PATH, {
    method: 'PATCH',
    body: { display_name: input.display_name },
    actorUid: options.actorUid,
    isSessionActive: options.isSessionActive,
  })
  return parseUserMe(body, PATH)
}
