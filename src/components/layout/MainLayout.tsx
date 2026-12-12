import { Suspense, type ReactNode } from 'react'
import { Outlet } from 'react-router'
import { Loading } from '@/components/ui/Loading'
import { Header } from './Header'

type MainLayoutProps = {
  /** ヘッダー右側に表示する要素（認証ナビ等）。features への依存を components に持ち込まないため app から渡す。 */
  actions?: ReactNode
}

export function MainLayout({ actions }: MainLayoutProps) {
  return (
    <>
      <Header actions={actions} />
      <main className="container">
        <Suspense fallback={<Loading />}>
          <Outlet />
        </Suspense>
      </main>
    </>
  )
}
