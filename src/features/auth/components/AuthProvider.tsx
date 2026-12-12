import { useEffect, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AuthContext } from '../lib/auth-context'
import { createAuthAdapter } from '../lib/firebase-adapter'
import { createAuthSessionManager } from '../lib/session-manager'

type AuthProviderProps = {
  children: ReactNode
}

/** 認証状態を提供する。QueryClientProvider の内側に置く（セッション切替時にキャッシュを除去するため）。 */
export function AuthProvider({ children }: AuthProviderProps) {
  const queryClient = useQueryClient()
  const [manager] = useState(() => createAuthSessionManager(createAuthAdapter(), queryClient))

  useEffect(() => {
    manager.start()
    return () => manager.stop()
  }, [manager])

  return <AuthContext.Provider value={manager}>{children}</AuthContext.Provider>
}
