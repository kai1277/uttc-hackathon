import { useEffect, useRef, useState } from 'react'

/**
 * フォーム送信の二重実行防止と、画面を離れた後の state 更新防止。
 * run に渡した処理の実行中は再実行せず、submitting が true になる。
 * isMounted() が false になった後は、呼び出し側で state 更新・遷移をしないこと。
 */
export function useSubmitGuard() {
  const [submitting, setSubmitting] = useState(false)
  const runningRef = useRef(false)
  const mountedRef = useRef(false)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const isMounted = () => mountedRef.current

  const run = async (task: () => Promise<void>) => {
    if (runningRef.current) return
    runningRef.current = true
    setSubmitting(true)
    try {
      await task()
    } finally {
      runningRef.current = false
      if (mountedRef.current) setSubmitting(false)
    }
  }

  return { submitting, run, isMounted }
}
