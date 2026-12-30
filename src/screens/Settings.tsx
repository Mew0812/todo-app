import { useRef, useState, type ReactNode } from 'react'
import { ChevronRight, Download, Upload } from 'lucide-react'
import { Sheet } from '../components/Sheet'
import { formatDate, localDate, type Data, type Task } from '../data/model'
import { Card, type Actions } from './Todo'
import { AppIcon } from './AppIcon'

type Props = {
  data: Data; onClose: () => void; trash: Task[]
  undated: Task[]; taskActions: Actions
  restore: (task: Task, trash?: boolean) => void; purge: (task: Task) => void
  onExport: () => void; onRecovery: () => void; onImport: (file: File) => void
  cloudBackup: ReactNode
}

export function Settings(props: Props) {
  const { data } = props
  const input = useRef<HTMLInputElement>(null)
  const [editingIcon, setEditingIcon] = useState(false)
  if (editingIcon) return <AppIcon key="app-icon" onBack={() => setEditingIcon(false)} />
  return <Sheet title="設定" onClose={props.onClose}>
    <div className="settings-sections">
      <button className="soft icon-settings-link" onClick={() => setEditingIcon(true)}>
        アプリアイコン <ChevronRight size={18} />
      </button>
      {props.undated.length > 0 && <details>
        <summary>日付未設定（{props.undated.length}件）</summary>
        <div className="task-list disclosure-body">
          {props.undated.map(task => <Card key={task.id} task={task} actions={props.taskActions} />)}
        </div>
      </details>}
      <details><summary>ゴミ箱（{props.trash.length}件）</summary>
        {props.trash.length ? props.trash.map(task => <div key={task.id} className="history-row">
          <span className="trash-name">{task.title}<time dateTime={task.deletedAt!}>{localDate(new Date(task.deletedAt!))}</time></span>
          <button className="soft" onClick={() => props.restore(task, true)}>戻す</button>
          <button className="danger" onClick={() => {
            if (confirm('このタスクを完全に削除しますか？')) props.purge(task)
          }}>完全削除</button>
        </div>) : <p className="muted">ゴミ箱は空です</p>}
      </details>
      <section>
        <h3>バックアップ</h3>
        <p className="muted">Safariのウェブサイトデータを消去すると、タスクが失われる場合があります。JSONを定期的に保存してください。</p>
        {data.settings.lastBackup && <p className="muted">前回 {formatDate(localDate(new Date(data.settings.lastBackup)))}</p>}
        <div className="backup-buttons">
          <button className="soft" onClick={props.onExport}><Download size={17} />エクスポート</button>
          <button className="soft" onClick={() => input.current?.click()}><Upload size={17} />インポート</button>
          <button className="soft" onClick={props.onRecovery}><Download size={17} />JSON復元前のデータを保存</button>
          <input ref={input} hidden type="file" accept=".json,application/json" onChange={event => {
            const file = event.target.files?.[0]
            if (file) props.onImport(file)
            event.target.value = ''
          }} />
        </div>
      </section>
      {props.cloudBackup}
    </div>
  </Sheet>
}
