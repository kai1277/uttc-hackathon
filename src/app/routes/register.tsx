import { GuestOnly, RegisterForm } from '@/features/auth'

// Firebase アカウント作成後の内部登録は GuestOnly で扱う。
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
