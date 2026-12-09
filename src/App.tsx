import { useEffect, useState } from 'react'

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')

type CheckState = 'loading' | 'ok' | 'ng' | 'skipped'

type Check = {
  label: string
  path: string
  state: CheckState
  detail?: string
}

const initialChecks: Check[] = [
  { label: 'Backend (Python / FastAPI on Cloud Run)', path: '/health', state: 'loading' },
  { label: 'Database (Cloud SQL for PostgreSQL)', path: '/health/db', state: 'loading' },
  { label: 'AI (Gemini API via Vertex AI)', path: '/health/gemini', state: 'loading' },
]

const stack = [
  ['フロントエンド', 'React + TypeScript (Vite)', 'Vercel'],
  ['バックエンド', 'Python 3.12 + FastAPI', 'Google Cloud Run'],
  ['データベース', 'PostgreSQL 16', 'Google Cloud SQL'],
  ['AI API', 'Google Gemini API', 'Vertex AI（Gemini Enterprise Agent Platform）'],
  ['機械学習', 'scikit-learn（教師あり: 価格予測 / 教師なし: クラスタリング）', 'Cloud Run 上で推論'],
  ['CI', 'GitHub Actions', 'lint / build / test'],
]

const requirements = [
  ['ユーザー登録・認証', '実装中'],
  ['商品出品', '実装中'],
  ['商品購入', '実装中'],
  ['教師あり学習（価格予測）', '実装中'],
  ['教師なし学習（商品クラスタリング）', '実装中'],
  ['Gemini API 連携', '疎通確認エンドポイントあり'],
  ['デプロイ（Cloud Run / Vercel / Cloud SQL）', '構成済み'],
]

function App() {
  const [checks, setChecks] = useState<Check[]>(() =>
    API_BASE_URL
      ? initialChecks
      : initialChecks.map((c) => ({ ...c, state: 'skipped', detail: 'VITE_API_BASE_URL が未設定です' })),
  )

  useEffect(() => {
    if (!API_BASE_URL) return
    initialChecks.forEach((check, i) => {
      fetch(`${API_BASE_URL}${check.path}`)
        .then(async (res) => {
          const body = await res.json().catch(() => ({}))
          return { ok: res.ok, detail: body.detail ?? body.status ?? res.statusText }
        })
        .catch((e: unknown) => ({ ok: false, detail: String(e) }))
        .then(({ ok, detail }) =>
          setChecks((cs) =>
            cs.map((c, j) => (j === i ? { ...c, state: ok ? 'ok' : 'ng', detail } : c)),
          ),
        )
    })
  }, [])

  return (
    <main className="container">
      <header>
        <p className="badge">UTTC Hackathon 2026 / AIコース</p>
        <h1>次世代フリマアプリ</h1>
        <p className="sub">現在開発中です（Demo Day: 12/12）</p>
      </header>

      <section className="card apology">
        <h2>🙇 レビュアーの皆さまへ</h2>
        <p>
          ご確認いただきありがとうございます。そして、申し訳ありません。
          現時点ではアプリ本体の機能はまだ完成しておらず、このページだけが表示されています。
        </p>
        <p>
          ただし、<strong>指定された技術スタックとデプロイ構成（React → Vercel、
          Python → Cloud Run、DB → Cloud SQL、Gemini API）はすべて揃えており</strong>、
          下の「疎通チェック」で実際に各サービスと通信できていることを確認できます。
        </p>
        <p>
          ユーザー登録・出品・購入、そして機械学習機能（教師あり・教師なし）は
          <strong>Demo Day（12/12）までに必ず完成させて</strong>発表します。
          当日はぜひ触ってみてください。よろしくお願いいたします。
        </p>
      </section>

      <section className="card">
        <h2>疎通チェック</h2>
        <ul className="checks">
          {checks.map((c) => (
            <li key={c.path}>
              <span className={`dot ${c.state}`} />
              <span className="label">{c.label}</span>
              <span className="state">
                {{ loading: '確認中…', ok: 'OK', ng: 'NG', skipped: '未設定' }[c.state]}
              </span>
              {c.detail && <span className="detail">{c.detail}</span>}
            </li>
          ))}
        </ul>
        <p className="muted">API: {API_BASE_URL || '(未設定)'}</p>
      </section>

      <section className="card">
        <h2>技術スタック / インフラ</h2>
        <table>
          <thead>
            <tr>
              <th>レイヤー</th>
              <th>言語・ツール</th>
              <th>デプロイ先</th>
            </tr>
          </thead>
          <tbody>
            {stack.map(([layer, tech, where]) => (
              <tr key={layer}>
                <td>{layer}</td>
                <td>{tech}</td>
                <td>{where}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h2>必須要件の対応状況</h2>
        <table>
          <tbody>
            {requirements.map(([req, status]) => (
              <tr key={req}>
                <td>{req}</td>
                <td>{status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </main>
  )
}

export default App
