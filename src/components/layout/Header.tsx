import type { ReactNode } from 'react'
import { Link, NavLink } from 'react-router'
import { paths } from '@/config/paths'

const navItems = [
  { to: paths.home.getHref(), label: 'ホーム' },
  { to: paths.productNew.getHref(), label: '出品' },
  { to: paths.mypage.getHref(), label: 'マイページ' },
  { to: paths.devHealth.getHref(), label: '疎通確認' },
]

type HeaderProps = {
  /** ナビの右側に表示する要素（ログイン・ログアウト等）。app/router.tsx から MainLayout 経由で渡す。 */
  actions?: ReactNode
}

export function Header({ actions }: HeaderProps) {
  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link to={paths.home.getHref()} className="site-title">
          次世代フリマアプリ
        </Link>
        <nav aria-label="メインナビゲーション">
          <ul className="nav-list">
            {navItems.map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} end={item.to === paths.home.getHref()}>
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        {actions}
      </div>
    </header>
  )
}
