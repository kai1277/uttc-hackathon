import { env } from '@/config/env'
import { useHealthChecks } from '../hooks/use-health-checks'
import type { HealthCheckState } from '../types'

const stateLabels: Record<HealthCheckState, string> = {
  loading: '確認中…',
  paused: '接続待ち',
  ok: 'OK',
  ng: 'NG',
  skipped: '未設定',
}

export function HealthCheckPanel() {
  const { results, refetchAll, canRefetch, isFetching } = useHealthChecks()

  return (
    <section className="card">
      <h2>疎通チェック</h2>
      <ul className="checks">
        {results.map((c) => (
          <li key={c.path} data-state={c.state}>
            <span className={`dot ${c.state}`} />
            <span className="label">
              {c.label}
              {c.note && (
                <>
                  <br />
                  <small className="note">{c.note}</small>
                </>
              )}
            </span>
            <span className="state">{stateLabels[c.state]}</span>
            {c.message && <span className="detail">{c.message}</span>}
          </li>
        ))}
      </ul>
      <p className="muted">API: {env.apiBaseUrl || '(未設定)'}</p>
      <button type="button" onClick={refetchAll} disabled={!canRefetch || isFetching}>
        再チェック
      </button>
    </section>
  )
}
