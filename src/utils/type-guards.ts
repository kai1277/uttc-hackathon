/** null でないオブジェクト（配列を除く）かどうか。unknown なレスポンスの絞り込みに使う。 */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
