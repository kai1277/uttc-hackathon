import { useEffect, useRef, useState } from 'react'

/**
 * 送信・取り下げ等の二重実行防止と、画面を離れた後の state 更新防止。
 * run の実行中は再実行せず（同期的に ref で判定）、busy が true になる。
 */
export function useBusyGuard() {
  const [busy, setBusy] = useState(false)
  const runningRef = useRef(false)
  const mountedRef = useRef(false)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const isMounted = () => mountedRef.current
  const isBusy = () => runningRef.current

  const run = async (task: () => Promise<void>) => {
    if (runningRef.current) return
    runningRef.current = true
    setBusy(true)
    try {
      await task()
    } finally {
      runningRef.current = false
      if (mountedRef.current) setBusy(false)
    }
  }

  return { busy, run, isMounted, isBusy }
}

export type BusyGuard = ReturnType<typeof useBusyGuard>
