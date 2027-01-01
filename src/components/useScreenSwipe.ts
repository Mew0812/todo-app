import { useLayoutEffect, useRef, type MouseEvent, type RefObject, type TouchEvent } from 'react'
import { tabs, type Tab } from '../data/model'

export function useScreenSwipe(list: RefObject<HTMLDivElement | null>, tab: Tab, blocked: boolean, switchTab: (tab: Tab) => void) {
  const start = useRef<{ id: number; x: number; y: number; horizontal?: boolean } | null>(null)
  const scroll = useRef<Partial<Record<Tab, number>>>({})
  const suppressClick = useRef(false)
  const dragging = useRef(false)

  useLayoutEffect(() => {
    list.current?.scrollTo(0, scroll.current[tab] ?? 0)
  }, [tab])

  useLayoutEffect(() => {
    const pane = list.current
    if (!pane || blocked) return
    // React uses passive touch listeners. Cancel native panning only after
    // the horizontal gesture has been identified, never during a drag.
    function preventPan(event: globalThis.TouchEvent) {
      if (start.current?.horizontal && !dragging.current && event.cancelable) event.preventDefault()
    }
    pane.addEventListener('touchmove', preventPan, { passive: false })
    return () => pane.removeEventListener('touchmove', preventPan)
  }, [list, blocked])

  function select(next: Tab) {
    if (blocked || dragging.current || next === tab) return
    start.current = null
    scroll.current[tab] = list.current?.scrollTop ?? 0
    switchTab(next)
  }

  return {
    select,
    onDragState(active: boolean) {
      dragging.current = active
      if (active) start.current = null
    },
    handlers: {
      // Observe before a child stops propagation to keep its controls out of drag sensors.
      onPointerDownCapture() { suppressClick.current = false },
      onKeyDownCapture() { suppressClick.current = false },
      onClickCapture(event: MouseEvent<HTMLElement>) {
        if (!suppressClick.current) return
        event.preventDefault()
        event.stopPropagation()
      },
      onTouchStartCapture(event: TouchEvent<HTMLElement>) {
        start.current = null
        suppressClick.current = false
        if (blocked || dragging.current || event.touches.length !== 1) return
        const touch = event.touches[0]
        // Leave Safari’s system back/forward gesture at the screen edges alone.
        if (touch.clientX < 24 || touch.clientX > window.innerWidth - 24) return
        start.current = { id: touch.identifier, x: touch.clientX, y: touch.clientY }
      },
      onTouchMoveCapture(event: TouchEvent<HTMLElement>) {
        const origin = start.current
        if (event.touches.length !== 1) { start.current = null; return }
        if (!origin || origin.horizontal !== undefined) return
        const touch = event.touches[0]
        const x = Math.abs(touch.clientX - origin.x)
        const y = Math.abs(touch.clientY - origin.y)
        if (Math.max(x, y) >= 14) origin.horizontal = x > y * 1.35
      },
      onTouchCancelCapture() { start.current = null },
      onTouchEndCapture(event: TouchEvent<HTMLElement>) {
        const origin = start.current
        start.current = null
        if (blocked || dragging.current || !origin?.horizontal) return
        const touch = Array.from(event.changedTouches).find(item => item.identifier === origin.id)
        if (!touch) return
        const x = touch.clientX - origin.x
        const y = touch.clientY - origin.y
        if (Math.abs(x) < 60 || Math.abs(x) <= Math.abs(y) * 1.5) return
        suppressClick.current = true
        const next = tabs[tabs.indexOf(tab) + (x < 0 ? 1 : -1)]
        if (next) select(next)
      },
    },
  }
}
