import { useMutation } from '@tanstack/react-query'
import { useAuth, type AuthSessionRef } from '@/features/auth'
import { ApiAbortError } from '@/lib/api-client'
import { generateDescription } from '../api/description'
export function useDescription() {
  const { isCurrentSession } = useAuth()
  return useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async ({
      session,
      input,
    }: {
      session: AuthSessionRef
      input: Parameters<typeof generateDescription>[0]
    }) => {
      if (!isCurrentSession(session)) throw new ApiAbortError()
      const result = await generateDescription(input)
      if (!isCurrentSession(session)) throw new ApiAbortError()
      return result
    },
  })
}
