import { GuestOnly, LoginForm } from '@/features/auth'

// ログイン。ログイン済みなら GuestOnly が戻り先（なければホーム）へ移動する。
export function LoginRoute() {
  return (
    <section>
      <div className="page-header">
        <h1>ログイン</h1>
      </div>
      <GuestOnly>
        <LoginForm />
      </GuestOnly>
    </section>
  )
}
