// listings の Query Key。feature 名から始め、ユーザー固有のものには Firebase UID を含める。
export const listingKeys = {
  all: ['listings'] as const,
  categories: () => ['listings', 'categories'] as const,
  /** 自分の情報（内部ユーザー UUID の取得用）。uid は Firebase UID。 */
  me: (uid: string) => ['listings', 'me', uid] as const,
  /** 商品詳細（withdrawn は出品者本人のみ閲覧できるためユーザー固有として扱う）。 */
  item: (uid: string, itemId: string) => ['listings', 'item', uid, itemId] as const,
}
