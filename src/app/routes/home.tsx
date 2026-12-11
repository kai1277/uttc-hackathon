import { Link } from 'react-router'
import { PagePlaceholder } from '@/components/ui/PagePlaceholder'
import { paths } from '@/config/paths'

// ホーム・商品一覧（検索を含む）。products feature 実装時に置き換える。
export function HomeRoute() {
  return (
    <PagePlaceholder title="商品一覧">
      <p>
        バックエンドとの疎通状況は <Link to={paths.devHealth.getHref()}>疎通確認ページ</Link>{' '}
        で確認できます。
      </p>
    </PagePlaceholder>
  )
}
