import { isRouteErrorResponse, Link, useRouteError } from 'react-router'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { paths } from '@/config/paths'

/**
 * ルート描画中の例外を受け止める errorElement。
 * 例外の内容（message・stack・statusText・data）は表示せず、固定文言と HTTP ステータスのみ表示する。
 */
export function RouteErrorBoundary() {
  const error = useRouteError()

  let title = '画面の表示中にエラーが発生しました'
  if (isRouteErrorResponse(error)) {
    title = error.status === 404 ? 'ページが見つかりません（404）' : `エラーが発生しました（${error.status}）`
  }

  return (
    <main className="container">
      <ErrorMessage title={title} />
      <p>
        <Link to={paths.home.getHref()}>ホームに戻る</Link>
      </p>
    </main>
  )
}
