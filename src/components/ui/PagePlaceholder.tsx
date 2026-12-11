import type { ReactNode } from 'react'

type PagePlaceholderProps = {
  title: string
  children?: ReactNode
}

/** 未実装画面の仮表示。各 feature の実装時に置き換える。 */
export function PagePlaceholder({ title, children }: PagePlaceholderProps) {
  return (
    <section className="card">
      <h1>{title}</h1>
      <p className="muted">この画面は未実装です。</p>
      {children}
    </section>
  )
}
