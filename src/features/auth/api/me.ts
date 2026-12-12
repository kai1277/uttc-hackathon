import { apiClient, ApiError, ApiResponseFormatError, errorCode } from '@/lib/api-client'
import { isRecord } from '@/utils/type-guards'
export type UserMe = { id: string; display_name: string; created_at: string; updated_at: string }
export function parseUserMe(v: unknown): UserMe {
  if (
    !isRecord(v) ||
    typeof v.id !== 'string' ||
    !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v.id) ||
    typeof v.display_name !== 'string' ||
    !v.display_name.trim() ||
    [...v.display_name].length > 50 ||
    typeof v.created_at !== 'string' ||
    !Number.isFinite(Date.parse(v.created_at)) ||
    typeof v.updated_at !== 'string' ||
    !Number.isFinite(Date.parse(v.updated_at))
  )
    throw new ApiResponseFormatError({ status: 200, url: '/api/me', problem: 'invalid-json' })
  return { id: v.id, display_name: v.display_name, created_at: v.created_at, updated_at: v.updated_at }
}
export async function getMe(signal?: AbortSignal) {
  return parseUserMe(await apiClient.get('/api/me', { auth: true, signal }))
}
export async function register(name: string, current: () => boolean) {
  try {
    return parseUserMe(await apiClient.post('/api/users', { display_name: name }, { auth: true }))
  } catch (e) {
    if (current() && e instanceof ApiError && e.status === 409 && errorCode(e) === 'user_already_exists') return getMe()
    throw e
  }
}
