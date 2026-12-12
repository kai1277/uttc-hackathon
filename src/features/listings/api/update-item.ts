import { mockUpdateItem } from '../mocks/mock-backend'
import type { ItemDetail, ItemUpdate } from '../types'
import { parseItemDetail } from './parsers'

/**
 * I4. PATCH /api/items/{item_id}（認証必須・出品者のみ・listed のときだけ）。成功時 200 ItemDetail。
 * input に status を含めない。image_ids は表示順の全体置換。
 * 【暫定モック】正式 API 接続時: `apiClient.patch(\`/api/items/${encodeURIComponent(itemId)}\`, input, { auth: true })`
 * に置き換え、firebaseUid 引数を削除する。
 */
export async function updateItem(firebaseUid: string, itemId: string, input: ItemUpdate): Promise<ItemDetail> {
  return parseItemDetail(await mockUpdateItem(firebaseUid, itemId, input))
}
