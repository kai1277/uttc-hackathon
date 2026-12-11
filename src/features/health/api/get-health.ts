import { apiClient } from '@/lib/api-client'
import { isRecord } from '@/utils/type-guards'
import type { HealthCheckData } from '../types'

// バックエンドのヘルスチェック API の契約（uttc-hackathon-backend app/routers/health.py）:
//   成功: 200 {"status": "ok", "detail": "..."}
//   失敗: 503 {"status": "ng", "detail": "..."}
// 成否は HTTP ステータスで判定する。ただし契約上の失敗表示 status: "ng" が 2xx で返った場合も失敗として扱う。
// detail / status が無いこと（204・空ボディ・{"ok":true} 等）は失敗の理由にしない。

/** 2xx だがレスポンスボディで status: "ng" が報告された。 */
export class HealthReportedFailureError extends Error {
  constructor() {
    super('Health check reported failure')
    this.name = 'HealthReportedFailureError'
  }
}

// レスポンスボディの detail → status の順で、文字列であれば補足情報として取り出す。
function extractDetail(body: Record<string, unknown>): string | undefined {
  for (const key of ['detail', 'status']) {
    const value = body[key]
    if (typeof value === 'string' && value !== '') return value
  }
  return undefined
}

/**
 * ヘルスチェック API を呼ぶ。HTTP 2xx なら常に定義済みの HealthCheckData を返す（undefined は返さない）。
 * 失敗時は api-client のエラー（ApiError / ApiNetworkError / ApiResponseFormatError / ApiAbortError）
 * または HealthReportedFailureError を throw する。
 */
export async function getHealth(path: string, signal?: AbortSignal): Promise<HealthCheckData> {
  const body = await apiClient.get(path, { signal, responseBody: 'json-optional' })
  if (!isRecord(body)) return {}
  if (body.status === 'ng') throw new HealthReportedFailureError()
  const detail = extractDetail(body)
  return detail === undefined ? {} : { detail }
}
