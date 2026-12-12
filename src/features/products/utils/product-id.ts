// 商品 ID は UUID を前提とする（確定済みの共通仕様）。バージョンは限定しない。
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * ルートパラメータ等の値を商品 ID として検証する。
 * UUID 形式なら小文字に正規化して返し、それ以外（未指定・不正な形式）は null を返す。
 */
export function parseProductId(value: string | undefined | null): string | null {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) return null
  return value.toLowerCase()
}
