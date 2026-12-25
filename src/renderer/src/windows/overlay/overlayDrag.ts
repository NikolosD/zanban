import { useCallback } from 'react'

const NOT_DRAGGABLE =
  'button,a,input,textarea,select,label,[contenteditable="true"],[data-no-drag],' +
  '[role="separator"],[role="menu"],[role="menuitem"],[role="dialog"],' +
  '[data-radix-popper-content-wrapper]'

/** Left button on bare chrome; controls, text to select and resize handles keep their own mouse. */
export function shouldStartOverlayDrag(e: { button: number; target: EventTarget | null }): boolean {
  if (e.button !== 0) return false
  return e.target instanceof Element && !e.target.closest(NOT_DRAGGABLE)
}

export function useOverlayDrag(detach?: () => void): (e: React.MouseEvent<HTMLElement>) => void {
  return useCallback(
    (e) => {
      if (!e.currentTarget.contains(e.target as Node) || !shouldStartOverlayDrag(e)) return
      e.preventDefault()
      const origin = { x: e.clientX, y: e.clientY }
      let dragging = !detach
      const move = (event: MouseEvent): void => {
        if (!(event.buttons & 1)) return end()
        if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) < 4) return
        window.removeEventListener('mousemove', move)
        dragging = true
        void window.zanban.overlay.dragStart(origin)
        detach?.()
      }
      const end = (): void => {
        window.removeEventListener('mousemove', move)
        window.removeEventListener('mouseup', end)
        window.removeEventListener('blur', end)
        if (dragging) void window.zanban.overlay.dragEnd()
      }
      if (detach) window.addEventListener('mousemove', move)
      else void window.zanban.overlay.dragStart()
      window.addEventListener('mouseup', end)
      window.addEventListener('blur', end)
    },
    [detach]
  )
}
