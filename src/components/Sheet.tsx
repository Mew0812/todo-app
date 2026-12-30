import { useLayoutEffect, useRef, type ReactNode } from 'react'

export function Sheet({ title, onClose, children, compact = false }:
  { title: string; onClose: () => void; children: ReactNode; compact?: boolean }) {
  const panel = useRef<HTMLElement>(null)
  const gesture = useRef<{ x: number; y: number } | null>(null)
  useLayoutEffect(() => {
    panel.current?.querySelector<HTMLElement>('[data-sheet-autofocus]')?.focus({ preventScroll: true })
  }, [])
  function close() {
    if (panel.current?.contains(document.activeElement) && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur()
    }
    onClose()
  }
  const backdropPress = useRef(false)
  return <div className="sheet-backdrop" onPointerDown={event => {
    backdropPress.current = event.target === event.currentTarget
  }} onClick={event => {
    if (!backdropPress.current || event.target !== event.currentTarget) return
    if (compact) close()
    else if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }}>
    <section ref={panel} role="dialog" aria-modal="true" aria-label={title}
      className={'sheet' + (compact ? ' sheet-compact' : '')}
      onKeyDownCapture={event => {
        if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) {
          event.preventDefault()
          event.stopPropagation()
        }
      }}
      onKeyDown={event => {
        if (event.key === 'Escape') { event.stopPropagation(); close() }
        if (event.key === 'Enter' && !compact && event.target instanceof HTMLInputElement
          && event.target.type === 'text' && !event.nativeEvent.isComposing) {
          event.preventDefault()
          event.target.blur()
        }
      }}
      onPointerDown={event => {
        if (!(event.target instanceof Element) || !event.target.closest('input, textarea, select, button, label, summary')) {
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
        }
      }}
      onTouchStart={event => {
        const body = panel.current?.querySelector('.sheet-body')
        const target = event.target as Element
        gesture.current = null
        if (target.closest('.sheet-grip') || ((!body || body.scrollTop <= 0)
          && !target.closest('input,textarea,button,select,label,summary,[data-drag-row]'))) {
          const touch = event.touches[0]
          gesture.current = { x: touch.clientX, y: touch.clientY }
        }
      }}
      onTouchCancel={() => { gesture.current = null }}
      onTouchEnd={event => {
        const start = gesture.current
        gesture.current = null
        if (!start) return
        const touch = event.changedTouches[0]
        if (touch.clientY - start.y > 72 && Math.abs(touch.clientX - start.x) < 50) close()
      }}>
      <button type="button" className="sheet-grip" aria-label="シートを閉じる" onClick={close}><span /></button>
      <h2>{title}</h2>
      <div className="sheet-body">{children}</div>
    </section>
  </div>
}
