// products feature の Query Key。すべて 'products' から始め、この定義を経由して使う。
// 一覧は取得済みデータに対してクライアント側で絞り込むため、検索条件はキーに含めない。
// 正式 API でサーバー側の検索・ページネーションを行う場合は list(条件) のようにキーへ反映する。
export const productKeys = {
  all: ['products'] as const,
  list: () => [...productKeys.all, 'list'] as const,
  detail: (productId: string) => [...productKeys.all, 'detail', productId] as const,
}
