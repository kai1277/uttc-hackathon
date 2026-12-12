# products feature（商品一覧・検索・商品詳細）

FE-03 の先行実装です。**正式な商品 API（ARCH-01）が未確定のため、モックデータを表示しています。**

| ディレクトリ | 責務 |
| --- | --- |
| `api/` | 取得関数 `getProducts` / `getProduct`（取得処理の境界。現在はモックを非同期に返す） |
| `mocks/` | 先行実装用のモックデータとローカル SVG 画像。`api/` 以外から import しない |
| `hooks/` | TanStack Query の hooks（`useProducts` / `useProduct`）、Query Key（`productKeys`）、URL の絞り込み条件（`useProductListFilters`） |
| `components/` | 一覧・カード・検索フォーム・詳細・画像表示と、feature 専用 CSS（クラス名は `product-` で始める） |
| `types/` | 画面表示用の暫定モデル（`ProductSummary` / `ProductDetail`）。API の DTO ではない |
| `utils/` | 検索・絞り込み・並び替え、URL Search Params、商品 ID の検証、価格表示（純粋関数） |
| `index.ts` | 外部公開（`ProductListView` / `ProductDetailView`） |

## 画面状態

- 一覧の条件は URL Search Params（`q` / `category` / `sort`）で管理する。これは画面状態であり、バックエンドの検索 API のパラメータではない。
- 一覧は全件を 1 回取得し（Query Key `['products', 'list']`）、検索・絞り込み・並び替えはクライアント側で行う。
- 詳細は `['products', 'detail', <小文字の UUID>]`。UUID でない ID は取得せず「商品が見つかりません」を表示する。
- 一覧 → 詳細の遷移時に一覧の search を `location.state` で渡し、「商品一覧に戻る」で条件を復元する（直接アクセス時は通常の一覧）。

## 正式 API への移行（ARCH-01 確定後）

1. `api/get-products.ts` / `api/get-product.ts` の中身を `apiClient` 経由の取得に置き換え、snake_case の DTO を型ガードで検証して UI モデルに変換する。商品不存在の応答は `getProduct` で `null` に変換する。
2. サーバー側で検索・絞り込み・ページネーションを行う場合は、取得関数の引数と `productKeys.list(...)` に条件を追加する。
3. `mocks/` を削除し、`app/routes/home.tsx`・`product-detail.tsx` の「サンプルデータ」注記を削除する。
4. `scripts/verify/products-*.verify.mjs` のモック前提の検証を、モック API サーバー（`scripts/verify/mock-api.mjs`）を使う形に更新する。

**注意:** モックデータ（画像を含む）は本番ビルドの JS に含まれる。本番公開前に正式 API への置き換えとあわせて除去すること。
