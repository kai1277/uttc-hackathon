// 購入確認画面の購入処理と、購入結果が不明な場合の確認（api-contract.md §6.1）。
//
// - 購入（T1）は利用者の明示操作（purchase）でだけ送る。自動再送しない。送信中・確認中は購入できない
// - expected_price には画面に表示している商品の価格を渡す
// - 409 price_changed: 商品を再取得して最新価格を表示し、利用者の再確認を待つ
// - 通信障害・タイムアウト・5xx・409 item_not_purchasable: 「購入状況を確認中」にして T2 → I2 → T2 で確認する
// - recheck（購入状況を再確認）は T2・I2 の取得だけで、購入はしない
// - 認証セッション: 操作の時点で captureSession() し、通信・状態更新・キャッシュ更新・画面遷移の直前と await の後に
//   isCurrentSession() で照合する。失効していれば何もしない（表示も変えない）。画面の破棄時も確認処理を中断する
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { paths } from '@/config/paths'
import { type AuthSessionRef, useAuth } from '@/features/auth'
import { getPurchaseItem } from '../api/get-item'
import { getTransactions } from '../api/get-transactions'
import type { PurchaseItem, Transaction } from '../types'
import { classifyPurchaseError } from '../utils/classify-purchase-error'
import { checkPurchaseOutcome } from '../utils/purchase-outcome'
import { buildPurchaseMutationOptions, type PurchaseVariables } from './purchase-mutation'
import { transactionKeys } from './query-keys'

export type PurchaseFlowState =
  /** 購入を確認できる状態。notice が price-changed なら価格が変わったため再確認を求めている */
  | { phase: 'idle'; notice: 'price-changed' | null }
  | { phase: 'submitting' }
  /** 価格の変更を受けて商品を再取得中 */
  | { phase: 'refreshing' }
  /** 再取得に失敗（購入はされていない） */
  | { phase: 'refresh-failed' }
  /** 購入状況を確認中 */
  | { phase: 'checking' }
  /** 確認のための取得に失敗。「購入状況を確認中」のまま再確認を促す */
  | { phase: 'check-failed' }
  /** 商品は販売中のまま。最初の購入が未完了の可能性があるため「未確定」として最新価格と再確認・再購入を提示 */
  | { phase: 'unconfirmed' }
  | { phase: 'sold-to-other' }
  | { phase: 'withdrawn' }
  | { phase: 'own-item' }
  /** 購入が行われていないことが確定している失敗（4xx 等） */
  | { phase: 'failed'; error: unknown }

/** 購入ボタンを押せる状態か（送信中・確認中は押せない）。 */
export const canSubmitInPhase = (state: PurchaseFlowState) =>
  state.phase === 'idle' || state.phase === 'unconfirmed' || state.phase === 'failed'

const RECOVERY_LIST_LIMIT = 100

export function usePurchaseFlow(itemId: string) {
  const { captureSession, isCurrentSession } = useAuth()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [state, setState] = useState<PurchaseFlowState>({ phase: 'idle', notice: null })
  const mutation = useMutation(buildPurchaseMutationOptions({ queryClient, auth: { isCurrentSession } }))
  const { mutate } = mutation

  /** 同じ描画中の連打も防ぐため、状態とは別に同期的なフラグを持つ。 */
  const busyRef = useRef(false)
  /**
   * mounted: 画面が表示中か / runId: 実行中の確認・再取得の世代（新しい処理を始めると古い処理は結果を反映しない）/
   * controller: 実行中の確認・再取得の通信を中断する
   */
  const ctlRef = useRef({ mounted: false, runId: 0, controller: null as AbortController | null })

  useEffect(() => {
    const ctl = ctlRef.current
    ctl.mounted = true
    return () => {
      ctl.mounted = false
      ctl.runId++
      ctl.controller?.abort()
    }
  }, [])

  /** 非同期処理を 1 つ開始する。返す isActive は、セッション・画面・世代がすべて開始時のままのときだけ true。 */
  const beginRun = useCallback(
    (session: AuthSessionRef) => {
      const ctl = ctlRef.current
      const runId = ++ctl.runId
      ctl.controller?.abort()
      const controller = new AbortController()
      ctl.controller = controller
      const isActive = () => ctl.mounted && ctl.runId === runId && isCurrentSession(session)
      return { isActive, signal: controller.signal }
    },
    [isCurrentSession],
  )

  /** 利用者が操作できる状態に戻す（購入ボタン等を再び有効にする）。 */
  const settle = useCallback((next: PurchaseFlowState) => {
    busyRef.current = false
    setState(next)
  }, [])

  const goToTransaction = useCallback(
    (session: AuthSessionRef, transaction: Transaction) => {
      queryClient.setQueryData(transactionKeys.detail(session.uid, transaction.id), transaction)
      void queryClient.invalidateQueries({ queryKey: transactionKeys.lists(session.uid) })
      void navigate(paths.transaction.getHref(transaction.id), { replace: true })
    },
    [navigate, queryClient],
  )

  /** §6.1 の確認処理。購入 API は呼ばない。 */
  const runCheck = useCallback(
    async (session: AuthSessionRef) => {
      const { isActive, signal } = beginRun(session)
      if (!isActive()) return
      busyRef.current = true
      setState({ phase: 'checking' })
      const outcome = await checkPurchaseOutcome(itemId, {
        isActive,
        listMyPurchases: (id) =>
          getTransactions({ item_id: id, role: 'buyer', limit: RECOVERY_LIST_LIMIT }, { actorUid: session.uid, signal }),
        getItem: (id) => getPurchaseItem(id, { actorUid: session.uid, signal }),
      })
      if (outcome.kind === 'aborted' || !isActive()) return
      const itemKey = transactionKeys.purchaseItem(session.uid, itemId)
      switch (outcome.kind) {
        case 'purchased':
          goToTransaction(session, outcome.transaction)
          return
        case 'unconfirmed':
          // 最新価格を表示する（「この価格で購入する」はこの価格を expected_price として送る）
          queryClient.setQueryData<PurchaseItem | null>(itemKey, outcome.item)
          settle({ phase: 'unconfirmed' })
          return
        case 'sold-to-other':
          queryClient.setQueryData<PurchaseItem | null>(itemKey, outcome.item)
          settle({ phase: 'sold-to-other' })
          return
        case 'withdrawn':
          settle({ phase: 'withdrawn' })
          return
        case 'check-failed':
          settle({ phase: 'check-failed' })
          return
      }
    },
    [beginRun, goToTransaction, itemId, queryClient, settle],
  )

  /** 409 price_changed の後に商品を再取得し、最新価格で再確認を求める。 */
  const refreshAfterPriceChange = useCallback(
    async (session: AuthSessionRef) => {
      const { isActive, signal } = beginRun(session)
      if (!isActive()) return
      busyRef.current = true
      setState({ phase: 'refreshing' })
      let item: PurchaseItem | null
      try {
        item = await getPurchaseItem(itemId, { actorUid: session.uid, signal })
      } catch {
        if (isActive()) settle({ phase: 'refresh-failed' })
        return
      }
      if (!isActive()) return
      if (item === null) {
        settle({ phase: 'withdrawn' })
        return
      }
      queryClient.setQueryData<PurchaseItem | null>(transactionKeys.purchaseItem(session.uid, itemId), item)
      settle({ phase: 'idle', notice: 'price-changed' })
    },
    [beginRun, itemId, queryClient, settle],
  )

  /**
   * 表示している商品を、表示している価格で購入する（利用者の明示操作でだけ呼ぶ）。
   * 送信中・確認中・セッションがない場合は何もしない。
   */
  const purchase = useCallback(
    (item: PurchaseItem) => {
      if (busyRef.current || !canSubmitInPhase(state)) return
      const session = captureSession() // 操作の時点のセッション
      if (!session) return
      busyRef.current = true
      ctlRef.current.runId++ // 実行中の確認処理があれば結果を反映しない
      ctlRef.current.controller?.abort()
      setState({ phase: 'submitting' })
      const variables: PurchaseVariables = { session, itemId: item.id, expectedPrice: item.price }
      const active = () => ctlRef.current.mounted && isCurrentSession(session)
      mutate(variables, {
        onSuccess: (transaction) => {
          if (!active()) return
          goToTransaction(session, transaction)
        },
        onError: (error) => {
          if (!active()) return
          switch (classifyPurchaseError(error)) {
            case 'aborted':
              return
            case 'price-changed':
              void refreshAfterPriceChange(session)
              return
            case 'unknown-outcome':
              void runCheck(session)
              return
            case 'withdrawn':
              settle({ phase: 'withdrawn' })
              return
            case 'own-item':
              settle({ phase: 'own-item' })
              return
            case 'failed':
              settle({ phase: 'failed', error })
              return
          }
        },
      })
    },
    [captureSession, goToTransaction, isCurrentSession, mutate, refreshAfterPriceChange, runCheck, settle, state],
  )

  /** 「購入状況を再確認」。T2・I2 の取得だけで、購入はしない。 */
  const recheck = useCallback(() => {
    if (busyRef.current) return
    const session = captureSession()
    if (!session) return
    void runCheck(session)
  }, [captureSession, runCheck])

  /** 価格変更後の再取得をやり直す。 */
  const retryRefresh = useCallback(() => {
    if (busyRef.current) return
    const session = captureSession()
    if (!session) return
    void refreshAfterPriceChange(session)
  }, [captureSession, refreshAfterPriceChange])

  return { state, purchase, recheck, retryRefresh }
}
