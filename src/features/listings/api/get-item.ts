import { mockGetItem } from '../mocks/mock-backend'
import type { ItemDetail } from '../types'
import { parseItemDetail } from './parsers'

/**
 * I2. GET /api/items/{item_id}（認証任意。withdrawn は出品者本人のみ閲覧可、それ以外は 404）。
 * 【暫定モック】正式 API 接続時: `apiClient.get(\`/api/items/${encodeURIComponent(itemId)}\`, { auth: true, signal })`
 * に置き換え、firebaseUid 引数を削除する。
 */
export async function getItem(
  firebaseUid: string,
  itemId: string,
  { signal }: { signal?: AbortSignal } = {},
): Promise<ItemDetail> {
  return parseItemDetail(await mockGetItem(firebaseUid, itemId, signal))
}
