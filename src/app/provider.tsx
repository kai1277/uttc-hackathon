import type { ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from '@/lib/query-client'

type AppProviderProps = {
  children: ReactNode
}

/** アプリ全体の Provider をまとめる。認証 Provider 等は方式決定後にここへ追加する。 */
export function AppProvider({ children }: AppProviderProps) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}
