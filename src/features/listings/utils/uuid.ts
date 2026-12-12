// ID は UUID 文字列（確定済みの共通仕様）。バージョンは限定しない。
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID_PATTERN.test(value)

/** ルートパラメータ等を商品 ID として検証する。UUID なら小文字に正規化して返し、それ以外は null。 */
export function parseItemId(value: string | undefined | null): string | null {
  return isUuid(value) ? value.toLowerCase() : null
}
