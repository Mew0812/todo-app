export function CompletedActions({ restore, remove, label }: {
  restore: () => void
  remove: () => void
  label?: string
}) {
  return <>
    <button type="button" className="soft" onClick={restore}>戻す</button>
    <button type="button" className="danger" aria-label={label} onClick={remove}>削除</button>
  </>
}
