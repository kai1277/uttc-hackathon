// ID は UUID（契約 §1.1）。ルートパラメータ等の未検証の値を検証する。
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** UUID 形式なら小文字に正規化して返し、それ以外は null。 */
export function parseUuid(value: string | undefined | null): string | null {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) return null
  return value.toLowerCase()
}
