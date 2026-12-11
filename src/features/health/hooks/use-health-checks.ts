import { useQueries } from '@tanstack/react-query'
import { env, isApiConfigured } from '@/config/env'
import { getPublicErrorMessage } from '@/lib/error-message'
import { getHealth, HealthReportedFailureError } from '../api/get-health'
import type { HealthCheckResult, HealthCheckTarget } from '../types'

export const healthCheckTargets: HealthCheckTarget[] = [
  { label: 'Backend (Python / FastAPI on Cloud Run)', path: '/health' },
  // DB の利用可能状態のみを確認する（バージョン等の情報は返らない）
  { label: 'Database (Cloud SQL for PostgreSQL)', path: '/health/db' },
  // Gemini は設定状態のみを確認する。実際の推論・文章生成は行わず、その成功も保証しない
  {
    label: 'Gemini設定確認（Vertex AI）',
    path: '/health/gemini',
    note: '設定状態のみ確認します。実際のAI推論の動作確認ではありません。',
  },
]

export function useHealthChecks() {
  const queries = useQueries({
    queries: healthCheckTargets.map((target) => ({
      queryKey: ['health', target.path],
      queryFn: ({ signal }: { signal: AbortSignal }) => getHealth(target.path, signal),
      enabled: isApiConfigured,
      retry: false,
      staleTime: 0,
    })),
  })

  const results: HealthCheckResult[] = healthCheckTargets.map((target, i) => {
    const query = queries[i]
    if (!isApiConfigured) {
      return { ...target, state: 'skipped', message: 'VITE_API_BASE_URL が未設定です' }
    }
    // オフライン等で待機中（実際には通信していない）
    if (query.fetchStatus === 'paused') {
      return { ...target, state: 'paused', message: 'ネットワークの接続を待っています' }
    }
    if (query.fetchStatus === 'fetching') return { ...target, state: 'loading' }
    if (query.isError) {
      const message =
        query.error instanceof HealthReportedFailureError
          ? 'サーバーが異常を報告しました'
          : getPublicErrorMessage(query.error)
      return { ...target, state: 'ng', message }
    }
    if (query.isSuccess) {
      // バックエンドの補足情報（detail）は公開画面に表示しない方針のため、開発時のみ表示する
      return { ...target, state: 'ok', message: env.isDevelopment ? query.data.detail : undefined }
    }
    return { ...target, state: 'loading' }
  })

  const refetchAll = () => {
    // 未設定時は手動の再チェックも行わない（ボタン側の disabled に依存しない）
    if (!isApiConfigured) return
    for (const query of queries) void query.refetch()
  }

  return {
    results,
    refetchAll,
    canRefetch: isApiConfigured,
    isFetching: queries.some((q) => q.fetchStatus === 'fetching'),
  }
}
