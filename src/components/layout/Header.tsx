import { Link, NavLink } from 'react-router'
import { paths } from '@/config/paths'

const navItems = [
  { to: paths.home.getHref(), label: 'ホーム' },
  { to: paths.productNew.getHref(), label: '出品' },
  { to: paths.mypage.getHref(), label: 'マイページ' },
  { to: paths.login.getHref(), label: 'ログイン' },
  { to: paths.register.getHref(), label: '新規登録' },
  { to: paths.devHealth.getHref(), label: '疎通確認' },
]

export function Header() {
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
      </div>
    </header>
  )
}
