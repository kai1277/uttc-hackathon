// 検証専用のフィクスチャ（transactions-ui.verify.mjs が Vite dev server 経由で読み込む。本番ビルドには含まれない）。
// 購入確認画面（/products/:productId/purchase）は router.tsx に未登録（統合作業で登録）のため、
// アプリと同じ Provider・レイアウト・認証ガードで検証用のルーターを組み立てる（ハッシュルーター）。
// 認証基盤は Vite プラグインで fixtures/fake-firebase-adapter.ts に差し替える（Firebase には接続しない）。
// window.__mock でモック API の障害注入・状態変更・呼び出し回数の確認を、window.__mockRequest で取引相手の操作の再現を行う。
// ※ 検証のため feature の内部ファイル（モック）を直接 import している（アプリのコードでは index.ts 経由とすること）。
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createHashRouter, RouterProvider } from 'react-router'
import { AppProvider } from '@/app/provider'
import { LoginRoute } from '@/app/routes/login'
import { MypageRoute } from '@/app/routes/mypage'
import { NotFoundRoute } from '@/app/routes/not-found'
import { ProductDetailRoute } from '@/app/routes/product-detail'
import { ProductPurchaseRoute } from '@/app/routes/product-purchase'
import { TransactionRoute } from '@/app/routes/transaction'
import { MainLayout } from '@/components/layout/MainLayout'
import { AuthNav, RequireAuth } from '@/features/auth'
import { mockControl, mockRequest } from '@/features/transactions/mocks/marketplace-mock'
import '@/index.css'

import {marketplaceFetch} from './marketplace-fetch.mjs'
const market=marketplaceFetch(mockRequest,()=>JSON.parse(localStorage.getItem('fake-auth:user')||'{}').uid)
import { ProductNewRoute } from '@/app/routes/product-new'
import { ProductEditRoute } from '@/app/routes/product-edit'
import { categories } from './catalog.mjs'
import {installListingApi} from './listing-fetch.mjs'
installListingApi(market,categories)
const router = createHashRouter([
  {
    element: <MainLayout actions={<AuthNav />} />,
    children: [
      { path: '/', element: <p>home</p> },
      {path:'/products/new',element:<RequireAuth><ProductNewRoute/></RequireAuth>},
      {path:'/products/:productId/edit',element:<RequireAuth><ProductEditRoute/></RequireAuth>},
      { path: '/products/:productId', element: <ProductDetailRoute /> },
      { path: '/products/:productId/purchase', element: <RequireAuth><ProductPurchaseRoute /></RequireAuth> },
      { path: '/login', element: <LoginRoute /> },
      { path: '/mypage', element: <RequireAuth><MypageRoute /></RequireAuth> },
      { path: '/transactions/:transactionId', element: <RequireAuth><TransactionRoute /></RequireAuth> },
      { path: '*', element: <NotFoundRoute /> },
    ],
  },
])

Object.assign(window, { __mock: mockControl, __mockRequest: mockRequest })

const rootElement = document.getElementById('root')
if (rootElement) {
  createRoot(rootElement).render(
    <StrictMode>
      <AppProvider>
        <RouterProvider router={router} />
      </AppProvider>
    </StrictMode>,
  )
}
