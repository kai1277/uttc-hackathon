import { CreateListingForm } from '@/features/listings'

// 商品出品。
export function ProductNewRoute() {
  return (
    <section>
      <div className="page-header">
        <h1>商品出品</h1>
      </div>
      <CreateListingForm />
    </section>
  )
}
