import { QueryClient } from '@tanstack/react-query'
import { ApiError, ApiNetworkError } from '@/lib/api-client'

const MAX_RETRIES = 2

// 一時的な失敗（ネットワークエラー・5xx）のみリトライする。
// 4xx・応答形式エラー・設定エラーはリトライしても結果が変わらないため即失敗させる。
const isRetryable = (error: unknown) =>
  error instanceof ApiNetworkError || (error instanceof ApiError && error.status >= 500)

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => isRetryable(error) && failureCount < MAX_RETRIES,
    },
    mutations: {
      retry: false,
    },
  },
})
