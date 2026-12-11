// 検証専用のフィクスチャ（health-ui.verify.mjs が Vite dev server 経由で読み込む。本番ビルドには含まれない）。
// 実際の useHealthChecks と QueryClient を描画し、refetchAll と QueryCache の状態を window.__verify に公開する。
// API 未設定時に refetchAll の Hook 側ガードが queryFn の実行自体を防いでいることを観測するために使う。
// ※ 検証のため feature の内部ファイルを直接 import している（アプリのコードでは index.ts 経由とすること）。
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { useHealthChecks } from '@/features/health/hooks/use-health-checks'
import { queryClient } from '@/lib/query-client'

function Probe() {
  const { refetchAll, canRefetch } = useHealthChecks()
  Object.assign(window, {
    __verify: {
      refetchAll,
      canRefetch,
      queryStates: () =>
        queryClient
          .getQueryCache()
          .findAll({ queryKey: ['health'] })
          .map((q) => ({
            status: q.state.status,
            fetchStatus: q.state.fetchStatus,
            dataUpdateCount: q.state.dataUpdateCount,
            errorUpdateCount: q.state.errorUpdateCount,
            fetchFailureCount: q.state.fetchFailureCount,
          })),
    },
  })
  return <p id="ready">ready</p>
}

const rootElement = document.getElementById('root')
if (rootElement) {
  createRoot(rootElement).render(
    <QueryClientProvider client={queryClient}>
      <Probe />
    </QueryClientProvider>,
  )
}
