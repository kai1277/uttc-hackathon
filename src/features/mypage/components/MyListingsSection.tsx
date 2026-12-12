import { ApiError } from '@/lib/api-client'
import { useSignedImages } from '@/hooks/use-signed-images'
import { useState } from 'react'
import { Link } from 'react-router'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Loading } from '@/components/ui/Loading'
import { paths } from '@/config/paths'
import { formatPrice, StatusBadge } from '@/features/transactions'
import { MY_ITEMS_PAGE_SIZE, useMyItems } from '../hooks/use-my-items'
import type { MyItem, MyItemsFilter } from '../types'
import './mypage.css'

/** 自分の出品一覧（U5）。通常は取り下げ済みを除き、「取り下げ済み」は status=withdrawn で取得する。 */
export function MyListingsSection({ userId }: { userId: string }) {
  const [filter, setFilter] = useState<MyItemsFilter>('active')
  const [offset, setOffset] = useState(0)
  const query = useMyItems(userId, filter, offset)

  const images = useSignedImages(filter + offset, query)
  const select = (next: MyItemsFilter) => {
    setFilter(next)
    setOffset(0)
  }

  return (
    <section onErrorCapture={images.onErrorCapture} className="card" aria-labelledby="mypage-listings">
      <h2 id="mypage-listings">出品した商品</h2>
      <div className="mypage-tabs" role="group" aria-label="表示する出品">
        <button
          type="button"
          className="mypage-button"
          aria-pressed={filter === 'active'}
          onClick={() => select('active')}
        >
          出品中・取引中・売却済み
        </button>
        <button
          type="button"
          className="mypage-button"
          aria-pressed={filter === 'withdrawn'}
          onClick={() => select('withdrawn')}
        >
          取り下げ済み
        </button>
      </div>
      {query.isError &&
      (!query.data || images.expired || (query.error instanceof ApiError && query.error.status < 500)) ? (
        <ErrorMessage
          title="出品した商品を取得できませんでした"
          error={query.error}
          onRetry={() => void query.refetch()}
        />
      ) : query.isPending || images.expired ? (
        <Loading label="出品した商品を読み込み中…" />
      ) : query.data.total === 0 ? (
        <p className="mypage-note">
          {filter === 'active' ? '出品中の商品はありません。' : '取り下げた商品はありません。'}
        </p>
      ) : (
        <>
          <ul className="mypage-items" aria-label={filter === 'active' ? '出品した商品' : '取り下げた商品'}>
            {query.data.items.map((item) => (
              <MyItemRow key={item.id} item={item} />
            ))}
          </ul>
          {query.data.total > MY_ITEMS_PAGE_SIZE && (
            <div className="mypage-pager">
              <button
                type="button"
                className="mypage-button"
                disabled={offset === 0 || query.isFetching}
                onClick={() => setOffset(Math.max(0, offset - MY_ITEMS_PAGE_SIZE))}
              >
                前へ
              </button>
              <span className="mypage-item-meta">
                {offset + 1}〜{Math.min(offset + MY_ITEMS_PAGE_SIZE, query.data.total)} 件 / 全 {query.data.total} 件
              </span>
              <button
                type="button"
                className="mypage-button"
                disabled={
                  offset + MY_ITEMS_PAGE_SIZE > 10000 ||
                  offset + MY_ITEMS_PAGE_SIZE >= query.data.total ||
                  query.isFetching
                }
                onClick={() => setOffset(offset + MY_ITEMS_PAGE_SIZE)}
              >
                次へ
              </button>
            </div>
          )}
        </>
      )}
      <p className="mypage-note">取引中・売却済みの商品の取引は「販売履歴」から確認できます。</p>
    </section>
  )
}

function MyItemRow({ item }: { item: MyItem }) {
  const [imageFailed, setImageFailed] = useState<string | null>(null)
  return (
    <li>
      {item.thumbnail_url && imageFailed !== item.thumbnail_url ? (
        <img
          className="mypage-thumb"
          src={item.thumbnail_url}
          alt=""
          onError={() => setImageFailed(item.thumbnail_url)}
        />
      ) : (
        <span className="mypage-thumb mypage-thumb--empty" aria-hidden="true">
          画像なし
        </span>
      )}
      <span className="mypage-item-body">
        <Link className="mypage-item-name" to={paths.productDetail.getHref(item.id)}>
          {item.name}
        </Link>
        {item.status === 'listed' && <Link to={paths.productEdit.getHref(item.id)}>商品を編集する</Link>}
        <span className="mypage-item-meta">{formatPrice(item.price)}</span>
      </span>
      <StatusBadge kind="item" status={item.status} />
    </li>
  )
}
