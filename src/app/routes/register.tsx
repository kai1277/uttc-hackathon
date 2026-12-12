import { GuestOnly, RegisterForm } from '@/features/auth'

// ユーザー登録（Firebase アカウントの作成まで。アプリ側ユーザーの登録は ARCH-01 確定後）。
export function RegisterRoute() {
  return (
    <section>
      <div className="page-header">
        <h1>ユーザー登録</h1>
      </div>
      <GuestOnly>
        <RegisterForm />
      </GuestOnly>
    </section>
  )
}
