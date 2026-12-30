import { useLayoutEffect, useRef, type RefObject } from 'react'

type ScrollPosition = { y: number; anchor?: HTMLElement; top: number; addedId?: string }

export function useAddScroll(open: boolean, list: RefObject<HTMLDivElement | null>) {
  const position = useRef<ScrollPosition | null>(null)

  function capture(anchor?: HTMLElement) {
    position.current = {
      y: list.current?.scrollTop ?? 0, anchor, top: anchor ? anchor.getBoundingClientRect().top - (list.current?.getBoundingClientRect().top ?? 0) : 0,
    }
  }

  useLayoutEffect(() => {
    const saved = position.current
    const pane = list.current
    if (open || !saved || !pane) return
    position.current = null
    if (!saved.anchor?.isConnected) {
      pane.scrollTop = saved.y
      return
    }
    // Anchor the selected day even if rows above it changed while the sheet was open.
    const anchor = saved.anchor.getBoundingClientRect()
    let offset = anchor.top - pane.getBoundingClientRect().top - saved.top
    if (saved.addedId) {
      const card = document.getElementById('task-card-' + saved.addedId)?.getBoundingClientRect()
      const bottom = pane.getBoundingClientRect().bottom
      if (card && card.bottom - offset > bottom && card.bottom - anchor.top < pane.clientHeight) {
        offset = card.bottom - bottom
      }
    }
    pane.scrollTop += offset
  }, [open, list])

  return {
    capture,
    reveal(id: string) { if (position.current) position.current.addedId = id },
  }
}
