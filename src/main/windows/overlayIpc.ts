import { screen, type BrowserWindow } from 'electron'
import { IPC } from '../../shared/ipc-channels.js'
import { handleIpc } from '../ipc/guard.js'
import { clampOverlayPosition, fitOverlayWidth, type Point, type Rect } from './overlayBounds.js'
import { startOverlayDrag, stopOverlayDrag, updateOverlayDragHeight } from './overlayDrag.js'
import { createOverlayExpansion } from './overlayExpand.js'
import { expandedOverlayBounds, fitOverlayHeight } from './overlayHeight.js'

/**
 * Height, expand and drag requests for the overlay window. While a code block
 * is expanded the window is sized by main alone, so content-height and drag
 * requests are ignored until it is restored.
 */
export function registerOverlayWindowIpc(
  getWindow: () => BrowserWindow | null,
  onDragStop: (position: Point) => void
): { watch(win: BrowserWindow): void; isDocked(): boolean } {
  let floating: Rect | null = null
  const expansion = createOverlayExpansion()

  const liveWindow = (): BrowserWindow | null => {
    const win = getWindow()
    return win && !win.isDestroyed() ? win : null
  }

  function dock(win: BrowserWindow) {
    const { workArea } = screen.getDisplayMatching(win.getBounds())
    const width = Math.min(
      workArea.width,
      Math.max(440, Math.min(620, Math.round(workArea.width * 0.3)))
    )
    win.setBounds({
      x: workArea.x + workArea.width - width,
      width,
      ...expandedOverlayBounds(workArea)
    })
  }
  handleIpc(IPC.overlay.setSidePanel, (_e, active: boolean) => {
    const win = liveWindow()
    if (!win || typeof active !== 'boolean' || active === !!floating) return
    stopOverlayDrag()
    const expanded = expansion.isExpanded()
    if (expanded) expansion.set(win, false)
    if (active) {
      floating = win.getBounds()
      dock(win)
    } else if (floating) {
      const area = screen.getDisplayMatching(floating).workArea
      const { x, y } = clampOverlayPosition(floating, floating.width, [area])
      win.setBounds({
        x,
        y,
        width: fitOverlayWidth(floating.width, x, area),
        height: fitOverlayHeight(floating.height, y, area)
      })
      floating = null
    }
    if (expanded) expansion.set(win, true)
  })

  // Renderer measures the visible glass panel and asks us to resize the
  // window to match. We clamp to the current display's work area so a long
  // streamed answer never drives the window off-screen — anything beyond the
  // cap falls back to the inner pane scrolling.
  handleIpc(IPC.overlay.setContentHeight, (_e, requested: number) => {
    const win = liveWindow()
    if (!win || floating || expansion.isExpanded()) return
    const bounds = win.getBounds()
    const display = screen.getDisplayMatching(bounds)
    const next = fitOverlayHeight(requested, bounds.y, display.workArea)
    const [curW = 0, curH = 0] = win.getContentSize()
    if (Math.abs(curH - next) < 2) return
    win.setContentSize(curW, next, false)
    updateOverlayDragHeight(next)
  })

  handleIpc(IPC.overlay.setExpanded, (_e, expanded: boolean) => {
    const win = liveWindow()
    if (!win) return
    // A drag tick would re-apply the pre-expand height.
    if (expanded === true) stopOverlayDrag()
    expansion.set(win, expanded === true)
  })

  handleIpc(IPC.overlay.dragStart, (_e, origin?: Point) => {
    const win = liveWindow()
    if (!win) return
    if (floating || expansion.isExpanded()) {
      if (!origin || !Number.isFinite(origin.x) || !Number.isFinite(origin.y)) return
      const bounds = win.getBounds()
      if (origin.x < 0 || origin.y < 0 || origin.x > bounds.width || origin.y > bounds.height)
        return
      // Detach under the pointer instead of returning to the old floating position.
      if (expansion.isExpanded()) {
        expansion.set(win, false)
        win.setBounds(bounds)
      }
      floating = null
      startOverlayDrag(win, onDragStop, origin)
      return
    }
    startOverlayDrag(win, onDragStop)
  })

  return {
    isDocked: () => !!floating,
    watch(win) {
      win.on('show', () => {
        if (floating) dock(win)
      })
      win.on('closed', () => {
        floating = null
      })
      win.on('hide', () => expansion.set(win, false))
    }
  }
}
