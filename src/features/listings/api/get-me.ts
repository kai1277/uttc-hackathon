import { mockGetMe } from '../mocks/mock-backend'
import type { UserMe } from '../types'
import { parseUserMe } from './parsers'

/**
 * U2. GET /api/me（認証必須）。出品者本人の判定（ItemDetail.seller.id との比較）に内部ユーザー UUID を使う。
 * 【暫定モック】BE-02 が未完成のため、Firebase UID → 内部ユーザー UUID の対応はモックで再現する。
 * 正式 API 接続時: `apiClient.get('/api/me', { auth: true, signal })` に置き換え、firebaseUid 引数を削除する
 * （統合時に mypage 等と取得処理を共通化するかはユーザーに相談する）。
 */
export async function getMe(firebaseUid: string, { signal }: { signal?: AbortSignal } = {}): Promise<UserMe> {
  return parseUserMe(await mockGetMe(firebaseUid, signal))
}
