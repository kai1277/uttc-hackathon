import { useEffect, useCallback, useRef, useSyncExternalStore, type SyntheticEvent } from 'react'

const refreshAfter = 9 * 60_000
const lifetime = 10 * 60_000
export const imageQueryOptions = {
  staleTime: refreshAfter,
  gcTime: refreshAfter,
  refetchInterval: refreshAfter,
  refetchOnWindowFocus: true,
  retry: false,
}

// 非表示のタブではタイマーが遅延する。再表示時と再マウント時にも受領時刻を照合する。
function useExpired(updatedAt: number) {
  const subscribe = useCallback(
    (notify: () => void) => {
      if (!updatedAt) return () => {}
      const timer = setTimeout(notify, Math.max(0, updatedAt + lifetime - Date.now()))
      document.addEventListener('visibilitychange', notify)
      window.addEventListener('pageshow', notify)
      return () => {
        clearTimeout(timer)
        document.removeEventListener('visibilitychange', notify)
        window.removeEventListener('pageshow', notify)
      }
    },
    [updatedAt],
  )
  return useSyncExternalStore(
    subscribe,
    () => updatedAt > 0 && Date.now() >= updatedAt + lifetime,
    () => false,
  )
}

// 同じページの複数画像で再取得を共有する。URL の変更で再試行枠をリセットしない。
export function useSignedImages(
  resource: string,
  query: { dataUpdatedAt: number; refetch: (opts: { cancelRefetch: boolean }) => Promise<unknown> },
) {
  const last = useRef({ resource: '', time: 0 })
  const expired = useExpired(query.dataUpdatedAt)
  const { refetch } = query
  // 期限の途中で再マウントした場合は次の定期取得より先に期限を迎えうる。
  useEffect(() => {
    if (expired) void refetch({ cancelRefetch: false })
  }, [expired, refetch])
  function onErrorCapture(e: SyntheticEvent) {
    if (!(e.target instanceof HTMLImageElement) || e.target.src.startsWith('blob:')) return
    if (last.current.resource === resource && Date.now() - last.current.time < refreshAfter) return
    last.current = { resource, time: Date.now() }
    void query.refetch({ cancelRefetch: false })
  }
  return { expired, onErrorCapture }
}
