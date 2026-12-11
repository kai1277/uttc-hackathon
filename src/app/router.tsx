import { createBrowserRouter, RouterProvider } from 'react-router'
import { RouteErrorBoundary } from '@/components/errors/RouteErrorBoundary'
import { MainLayout } from '@/components/layout/MainLayout'
import { paths } from '@/config/paths'
import { DevHealthRoute } from './routes/dev/health'
import { HomeRoute } from './routes/home'
import { LoginRoute } from './routes/login'
import { MypageRoute } from './routes/mypage'
import { NotFoundRoute } from './routes/not-found'
import { ProductDetailRoute } from './routes/product-detail'
import { ProductNewRoute } from './routes/product-new'
import { RegisterRoute } from './routes/register'
import { TransactionRoute } from './routes/transaction'

// 画面を追加する場合: config/paths.ts にパスを追加 → app/routes/ にルートコンポーネントを追加 → ここに 1 行追加。
const router = createBrowserRouter([
  {
    element: <MainLayout />,
    errorElement: <RouteErrorBoundary />,
    children: [
      { path: paths.home.path, element: <HomeRoute /> },
      { path: paths.productDetail.path, element: <ProductDetailRoute /> },
      { path: paths.productNew.path, element: <ProductNewRoute /> },
      { path: paths.login.path, element: <LoginRoute /> },
      { path: paths.register.path, element: <RegisterRoute /> },
      { path: paths.mypage.path, element: <MypageRoute /> },
      { path: paths.transaction.path, element: <TransactionRoute /> },
      { path: paths.devHealth.path, element: <DevHealthRoute /> },
      { path: '*', element: <NotFoundRoute /> },
    ],
  },
])

export function AppRouter() {
  return <RouterProvider router={router} />
}
