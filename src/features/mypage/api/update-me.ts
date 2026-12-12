import { apiClient } from '@/lib/api-client'
import { parseUserMe } from '@/features/auth'
export async function updateMe(input: { display_name: string }) {
  return parseUserMe(await apiClient.patch('/api/me', input, { auth: true }))
}
