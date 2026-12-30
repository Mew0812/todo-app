import { useState } from 'react'
import type { Item } from '../data/model'

// Keep only the fading rows in the DOM briefly. Completion is saved immediately.
export function useSubtasks(items: Item[]) {
  const [leaving, setLeaving] = useState<string[]>([])
  function fade(id: string) {
    setLeaving(ids => [...ids, id])
    window.setTimeout(() => setLeaving(ids => ids.filter(key => key !== id)), 200)
  }
  return { pending: items.filter(item => !item.deletedAt && (!item.checked || leaving.includes(item.id))), fade }
}
