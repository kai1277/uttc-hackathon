import type { ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider } from '@/features/auth'
import { queryClient } from '@/lib/query-client'

type AppProviderProps = {
  children: ReactNode
}

/** アプリ全体の Provider をまとめる。AuthProvider はセッション切替時にキャッシュを除去するため QueryClientProvider の内側に置く。 */
export function AppProvider({ children }: AppProviderProps) {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>{children}</AuthProvider>
    </QueryClientProvider>
  )
}
