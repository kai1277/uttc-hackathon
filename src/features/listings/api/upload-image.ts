import { mockUploadImage } from '../mocks/mock-backend'
import type { ImageUpload } from '../types'
import { parseImageUpload } from './parsers'

/**
 * I7. POST /api/images（認証必須）。multipart/form-data のフィールド file で 1 枚ずつ送る。
 * レスポンス（ImageUpload）に画像の URL は含まれない（プレビューはローカルの object URL を使う）。
 * 形式・総画素数・アニメーション・デコード可否の最終判定、再エンコード、メタデータ除去はサーバーの責務。
 * 【暫定モック】正式 API 接続時: 認証付きで form を送信し、firebaseUid 引数を削除する。
 * 注意: 現在の共通 API クライアント（lib/api-client.ts）は body を常に JSON.stringify し Content-Type を
 * application/json にするため、FormData を送れない。multipart 対応は共通 API クライアントの変更としてユーザーに相談する。
 */
export async function uploadImage(firebaseUid: string, file: File): Promise<ImageUpload> {
  const form = new FormData()
  form.append('file', file)
  return parseImageUpload(await mockUploadImage(firebaseUid, form))
}
