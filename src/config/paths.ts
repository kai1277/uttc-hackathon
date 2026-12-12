// ルートのパス定義。リンク生成は必ず getHref を使い、URL 文字列をハードコードしない。
// path は React Router の定義用、getHref はリンク・遷移用。

type Id = string | number

const encode = (id: Id) => encodeURIComponent(String(id))

export const paths = {
  home: {
    path: '/',
    getHref: () => '/',
  },
  productDetail: {
    path: '/products/:productId',
    getHref: (productId: Id) => `/products/${encode(productId)}`,
  },
  productNew: {
    path: '/products/new',
    getHref: () => '/products/new',
  },
  productEdit: {
    path: '/products/:productId/edit',
    getHref: (productId: Id) => `/products/${encode(productId)}/edit`,
  },
  productPurchase: {
    path: '/products/:productId/purchase',
    getHref: (productId: Id) => `/products/${encode(productId)}/purchase`,
  },
  login: {
    path: '/login',
    getHref: () => '/login',
  },
  register: {
    path: '/register',
    getHref: () => '/register',
  },
  mypage: {
    path: '/mypage',
    getHref: () => '/mypage',
  },
  transaction: {
    path: '/transactions/:transactionId',
    getHref: (transactionId: Id) => `/transactions/${encode(transactionId)}`,
  },
  devHealth: {
    path: '/dev/health',
    getHref: () => '/dev/health',
  },
} as const
