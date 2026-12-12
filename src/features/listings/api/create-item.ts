import { mockCreateItem } from '../mocks/mock-backend'
import type { ItemCreate, ItemDetail } from '../types'
import { parseItemDetail } from './parsers'

/**
 * I3. POST /api/items（認証必須）。成功時 201 ItemDetail。
 * 【暫定モック】正式 API 接続時: `apiClient.post('/api/items', input, { auth: true })` に置き換え、firebaseUid 引数を削除する。
 * 呼び出し側（mutationFn）は、セッションの照合とこの関数の呼び出しの間に await を挟まないこと。
 */
export async function createItem(firebaseUid: string, input: ItemCreate): Promise<ItemDetail> {
  return parseItemDetail(await mockCreateItem(firebaseUid, input))
}
