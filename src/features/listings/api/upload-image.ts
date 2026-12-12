import { apiClient } from '@/lib/api-client'
import type { ImageUpload } from '../types'
import { parseImageUpload } from './parsers'

export async function uploadImage(file: File): Promise<ImageUpload> {
  const form = new FormData()
  form.append('file', file)
  return parseImageUpload(await apiClient.post('/api/images', form, { auth: true }))
}
