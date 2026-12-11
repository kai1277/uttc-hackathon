import { Suspense } from 'react'
import { Outlet } from 'react-router'
import { Loading } from '@/components/ui/Loading'
import { Header } from './Header'

export function MainLayout() {
  return (
    <>
      <Header />
      <main className="container">
        <Suspense fallback={<Loading />}>
          <Outlet />
        </Suspense>
      </main>
    </>
  )
}
