import { Link } from 'react-router'
import { paths } from '@/config/paths'

export function NotFoundRoute() {
  return (
    <section className="card">
      <h1>ページが見つかりません</h1>
      <p>
        <Link to={paths.home.getHref()}>ホームに戻る</Link>
      </p>
    </section>
  )
}
