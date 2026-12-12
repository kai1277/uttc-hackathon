// U2 GET /api/me — 自分の情報。【暫定】BE-02 接続前のため transactions feature のモック API を使う。
import { marketplaceRequest } from '@/features/transactions'
import type { UserMe } from '../types'
import { parseUserMe } from './parse'

const PATH = '/api/me'

export async function getMe(options: { actorUid: string; signal?: AbortSignal }): Promise<UserMe> {
  return parseUserMe(await marketplaceRequest(PATH, { signal: options.signal, actorUid: options.actorUid }), PATH)
}
