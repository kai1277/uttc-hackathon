import { apiClient } from '@/lib/api-client'

export async function withdrawItem(itemId: string): Promise<void> {
  await apiClient.delete('/api/items/' + encodeURIComponent(itemId), { auth: true, responseBody: 'none' })
}
