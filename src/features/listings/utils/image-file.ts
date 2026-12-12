// ブラウザ側の画像ファイルの事前確認（利用者に早めに分かりやすいエラーを出すためのもの）。
// 安全性の保証ではない: 形式の最終判定・総画素数・アニメーション拒否・再エンコード・メタデータ除去はバックエンドの責務。
import { IMAGE_CONTENT_TYPES } from '../types'

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024 // 5 MiB（5,242,880 バイト）
/** サーバーの総画素数の上限（参考として事前に確認する）。 */
export const MAX_IMAGE_PIXELS = 20_000_000
export const ACCEPT_IMAGE_TYPES = IMAGE_CONTENT_TYPES.join(',')

type Sniffed = (typeof IMAGE_CONTENT_TYPES)[number] | null

/** 先頭バイトから形式を判定する（拡張子・MIME の申告だけを信用しない）。 */
async function sniff(file: Blob): Promise<Sniffed> {
  const b = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  if (b.length >= 8 && png.every((v, i) => b[i] === v)) return 'image/png'
  const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to))
  if (b.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'
  return null
}

/** object URL の画像を実際にデコードし、寸法を返す。デコードできなければ null。 */
async function decode(objectUrl: string): Promise<{ width: number; height: number } | null> {
  const img = new Image()
  img.src = objectUrl
  try {
    await img.decode()
  } catch {
    return null
  }
  if (img.naturalWidth === 0 || img.naturalHeight === 0) return null
  return { width: img.naturalWidth, height: img.naturalHeight }
}

/**
 * 画像ファイルを確認し、問題があれば利用者向けの文言を返す（問題なければ null）。
 * objectUrl は呼び出し側が作成・解放する（プレビューと同じ URL を使ってデコードを確認する）。
 */
export async function checkImageFile(file: File, objectUrl: string): Promise<string | null> {
  if (!IMAGE_CONTENT_TYPES.some((t) => t === file.type)) return '対応していない形式です（JPEG・PNG・WebP のみ）'
  if (file.size === 0) return 'ファイルが空です'
  if (file.size > MAX_IMAGE_BYTES) return 'ファイルサイズが大きすぎます（1枚5MiBまで）'
  let sniffed: Sniffed
  try {
    sniffed = await sniff(file)
  } catch {
    return 'ファイルを読み込めませんでした'
  }
  if (!sniffed) return '画像ファイルとして認識できません（JPEG・PNG・WebP のみ）'
  if (sniffed !== file.type) return 'ファイルの内容と形式（拡張子）が一致しません'
  const size = await decode(objectUrl)
  if (!size) return '画像を読み込めません（ファイルが壊れている可能性があります）'
  if (size.width * size.height > MAX_IMAGE_PIXELS) return '画像の画素数が大きすぎます（2,000万画素まで）'
  return null
}
