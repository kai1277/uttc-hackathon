// 共通エラー表示（ErrorMessage）とルートエラー境界（RouteErrorBoundary）の検証。
// 実行: node scripts/verify/error-ui.verify.mjs
//
// Vite の ssrLoadModule でコンポーネントを読み込み、react-dom/server で HTML に描画して、
// 生の例外メッセージやステータステキストが出力されないことを確認する（ブラウザ・ネットワーク不要）。
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createElement as h } from 'react'
import { renderToString } from 'react-dom/server'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { createServer } from 'vite'
import { createCleanup } from './cleanup.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const DIAG_MARKER = 'DIAG-MARKER-7f3a'

const cleanup = createCleanup()

const results = []
async function test(name, fn) {
  try {
    await fn()
    results.push({ name, ok: true })
    console.log(`  ok   ${name}`)
  } catch (error) {
    results.push({ name, ok: false })
    console.log(`  FAIL ${name}\n       ${error instanceof Error ? error.message : String(error)}`)
  }
}

const assertNoDiag = (html) => assert.ok(!html.includes(DIAG_MARKER), `診断文字列が出力されている: ${html}`)

try {
  const envDir = await mkdtemp(join(tmpdir(), 'verify-env-'))
  cleanup.defer(() => rm(envDir, { recursive: true, force: true }))
  process.env.VITE_API_BASE_URL = 'http://127.0.0.1:9' // 通信は行わない（URL 生成用のダミー）

  const vite = await createServer({
    root,
    envDir,
    logLevel: 'silent',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false },
  })
  cleanup.defer(() => vite.close())

  const { RouteErrorBoundary } = await vite.ssrLoadModule('/src/components/errors/RouteErrorBoundary.tsx')
  const { ErrorMessage } = await vite.ssrLoadModule('/src/components/ui/ErrorMessage.tsx')
  const { ApiError, ApiAbortError } = await vite.ssrLoadModule('/src/lib/api-client.ts')

  /** loader で投げた値を errorElement（RouteErrorBoundary）で描画した HTML を返す */
  async function renderRouteError(thrown, path = '/') {
    const router = createMemoryRouter(
      [
        {
          path: '/',
          loader: () => {
            throw thrown
          },
          element: h('div', null, 'should not render'),
          errorElement: h(RouteErrorBoundary),
        },
      ],
      { initialEntries: [path] },
    )
    await new Promise((resolve) => {
      if (router.state.initialized) return resolve()
      const unsubscribe = router.subscribe((state) => {
        if (state.initialized) {
          unsubscribe()
          resolve()
        }
      })
    })
    const html = renderToString(h(RouterProvider, { router }))
    router.dispose()
    return html
  }

  console.log('RouteErrorBoundary')

  await test('例外（Error）: 固定文言のみで、message・stack を出力しない', async () => {
    const html = await renderRouteError(new Error(`database password=hunter2 ${DIAG_MARKER}`))
    assert.ok(html.includes('画面の表示中にエラーが発生しました'))
    assert.ok(!html.includes('hunter2'))
    assert.ok(!html.includes('at '), 'スタックトレースらしき文字列')
    assertNoDiag(html)
  })

  await test('ルートエラーレスポンス 500: ステータスのみ表示し statusText・data を出力しない', async () => {
    const html = await renderRouteError(
      new Response(`body ${DIAG_MARKER}`, { status: 500, statusText: `Internal ${DIAG_MARKER}` }),
    )
    assert.ok(html.includes('エラーが発生しました（500）'))
    assertNoDiag(html)
  })

  await test('ルートエラーレスポンス 404: 「ページが見つかりません（404）」', async () => {
    const html = await renderRouteError(new Response(DIAG_MARKER, { status: 404, statusText: DIAG_MARKER }))
    assert.ok(html.includes('ページが見つかりません（404）'))
    assertNoDiag(html)
  })

  await test('文字列を throw: 固定文言のみ', async () => {
    const html = await renderRouteError(`raw string ${DIAG_MARKER}`)
    assert.ok(html.includes('画面の表示中にエラーが発生しました'))
    assertNoDiag(html)
  })

  console.log('ErrorMessage')

  await test('生の Error: 固定文言に置き換える', async () => {
    const html = renderToString(h(ErrorMessage, { error: new Error(`raw ${DIAG_MARKER}`) }))
    assert.ok(html.includes('予期しないエラーが発生しました'))
    assertNoDiag(html)
  })

  await test('ApiError: HTTP ステータス付きの案内文、body・url を出力しない', async () => {
    const error = new ApiError({ status: 502, url: 'http://127.0.0.1:9/x', body: { detail: DIAG_MARKER } })
    const html = renderToString(h(ErrorMessage, { error }))
    assert.ok(html.includes('サーバーがエラーを返しました（HTTP 502）'))
    assert.ok(!html.includes('127.0.0.1'))
    assertNoDiag(html)
  })

  await test('ApiAbortError: 通信エラーではなく中断として表示', async () => {
    const html = renderToString(h(ErrorMessage, { error: new ApiAbortError() }))
    assert.ok(html.includes('通信は中断されました'))
    assert.ok(!html.includes('接続できませんでした'))
  })
} catch (error) {
  results.push({ name: '初期化', ok: false })
  console.log(`  FAIL 初期化または実行に失敗: ${error instanceof Error ? error.message : String(error)}`)
} finally {
  await cleanup.run()
}

const failed = results.filter((r) => !r.ok).length
console.log(`\n${results.length - failed}/${results.length} passed`)
process.exit(failed === 0 ? 0 : 1)
