// 検証スクリプト用の後処理管理。リソースを作成した直後に defer で解放処理を登録し、
// finally で run() を呼ぶと、初期化の途中で失敗した場合も作成済みのリソースだけを逆順に解放する。
export function createCleanup() {
  const tasks = []
  return {
    defer(task) {
      tasks.push(task)
    },
    async run() {
      while (tasks.length > 0) {
        const task = tasks.pop()
        try {
          await task()
        } catch (error) {
          console.error(`  後処理に失敗: ${error instanceof Error ? error.message : String(error)}`)
        }
      }
    },
  }
}
