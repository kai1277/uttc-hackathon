import { mockDeleteItem } from '../mocks/mock-backend'

/**
 * I5. DELETE /api/items/{item_id}（認証必須・出品者のみ）。listed → withdrawn で 204、既に withdrawn でも 204（冪等）。
 * 【暫定モック】正式 API 接続時:
 * `apiClient.delete(\`/api/items/${encodeURIComponent(itemId)}\`, { auth: true, responseBody: 'none' })`
 * に置き換え、firebaseUid 引数を削除する。
 */
export async function withdrawItem(firebaseUid: string, itemId: string): Promise<void> {
  await mockDeleteItem(firebaseUid, itemId)
}
