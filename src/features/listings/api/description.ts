import { apiClient, ApiResponseFormatError } from '@/lib/api-client'
import { isRecord } from '@/utils/type-guards'
import type { ListingFormValues } from '../utils/validation'
export function descriptionInput({ name, brand, categoryId, condition }: ListingFormValues, notes: string) {
  return {
    name: name.trim(),
    brand: brand.trim() || undefined,
    category_id: categoryId || undefined,
    condition: condition || undefined,
    notes: notes.trim() || undefined,
  }
}
export async function generateDescription(input: ReturnType<typeof descriptionInput>) {
  const url = '/api/ai/description'
  const data = await apiClient.post(url, input, { auth: true })
  if (
    !isRecord(data) ||
    typeof data.description !== 'string' ||
    !data.description.trim() ||
    [...data.description].length > 2000
  )
    throw new ApiResponseFormatError({ url, status: 200, problem: 'invalid-json' })
  return data.description
}
export function retryDeadline(header: string | null, now = Date.now()) {
  if (!header) return 0
  const value = header.trim()
  const end = /^\d+$/.test(value)
    ? now + Number(value) * 1000
    : /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(value)
      ? Date.parse(value)
      : NaN
  if (!Number.isSafeInteger(end) || end <= now || end > 8640000000000000) return 0
  return value.endsWith('GMT') && new Date(end).toUTCString() !== value ? 0 : end
}
