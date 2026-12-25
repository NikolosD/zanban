// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '@shared/locales/en.json'
import ru from '@shared/locales/ru.json'
import { ANSWER_LAST_PROMPT, ANSWER_UNANSWERED_PROMPT } from '@shared/prompts'
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type AudioChannel,
  type ScreenSnapshot
} from '@shared/types'
import { useAi } from '@renderer/features/ai/store'
import { AUTO_ANSWER_SILENCE_MS } from '@renderer/features/ai/useAutoAnswer'
import { useSettingsStore } from '@renderer/features/settings/store'
import { useTranscript } from '@renderer/features/transcript/store'
import { OverlayApp } from './OverlayApp'

vi.mock('@renderer/audio/captureController', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@renderer/audio/captureController')>()),
  wireCaptureAutostop: () => () => {}
}))

const QUESTION = 'What is your experience with React?'
const NEXT_QUESTION = 'And how long did that project take?'

interface Bridge {
  ask: ReturnType<typeof vi.fn>
  set: ReturnType<typeof vi.fn>
  dragStart: ReturnType<typeof vi.fn>
  dragEnd: ReturnType<typeof vi.fn>
  setWidth: ReturnType<typeof vi.fn>
  setIgnoreMouse: ReturnType<typeof vi.fn>
  settingsChanged(settings: AppSettings): void
  visibilityChanged(visible: boolean): void
}

let settingsListener: (settings: AppSettings) => void = () => {}
let visibilityListener: (visible: boolean) => void = () => {}
let snapshotListener: (snap: ScreenSnapshot) => void = () => {}
let answerLastListener: () => void = () => {}
let nextId = 0

function stubBridge(
  autoAnswer: boolean,
  ask: (arg: { requestId: string }) => Promise<unknown> = async ({ requestId }) => ({ requestId })
): Bridge {
  const settings: AppSettings = { ...DEFAULT_SETTINGS, autoAnswer }
  const askFn = vi.fn(ask)
  const set = vi.fn(async () => settings)
  const dragStart = vi.fn(async () => {})
  const dragEnd = vi.fn(async () => {})
  const setWidth = vi.fn(async () => {})
  const setIgnoreMouse = vi.fn(async () => {})
  const overrides: Record<string, unknown> = {
    'settings.get': async () => settings,
    'settings.set': set,
    'settings.onChanged': (cb: typeof settingsListener) => {
      settingsListener = cb
      return () => {}
    },
    'overlay.getStealth': async () => true,
    'overlay.dragStart': dragStart,
    'overlay.dragEnd': dragEnd,
    'overlay.setWidth': setWidth,
    'overlay.setIgnoreMouse': setIgnoreMouse,
    'overlay.onVisibilityChanged': (cb: typeof visibilityListener) => {
      visibilityListener = cb
      return () => {}
    },
    'overlay.onSnapshotAsk': (cb: typeof snapshotListener) => {
      snapshotListener = cb
      return () => {}
    },
    'overlay.onAnswerLast': (cb: typeof answerLastListener) => {
      answerLastListener = cb
      return () => {}
    },
    'ai.ask': askFn,
    'ai.stop': async () => {}
  }
  const namespace = (name: string) =>
    new Proxy({} as Record<string, unknown>, {
      get: (_target, method: string) =>
        overrides[`${name}.${method}`] ??
        (/^on[A-Z]/.test(method) ? () => () => {} : async () => undefined)
    })
  vi.stubGlobal(
    'zanban',
    new Proxy({} as Record<string, unknown>, { get: (_target, name: string) => namespace(name) })
  )
  return {
    ask: askFn,
    set,
    dragStart,
    dragEnd,
    setWidth,
    setIgnoreMouse,
    settingsChanged: (next) => act(() => settingsListener(next)),
    visibilityChanged: (visible) => act(() => visibilityListener(visible))
  }
}

async function mountOverlay(): Promise<void> {
  render(<OverlayApp />)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0)
  })
}

function startSession(): void {
  act(() => useTranscript.getState().setSession({ kind: 'running', sessionId: 's1', startedAt: 0 }))
}

function hear(text: string, channel: AudioChannel = 'system', isFinal = true): void {
  act(() =>
    useTranscript.getState().pushSegment({
      id: `seg-${nextId++}`,
      channel,
      speaker: 0,
      startMs: 0,
      endMs: 0,
      text,
      isFinal,
      createdAt: Date.now()
    })
  )
}

async function wait(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

beforeAll(async () => {
  await i18n.use(initReactI18next).init({
    lng: 'en',
    resources: { en: { translation: en }, ru: { translation: ru } },
    interpolation: { escapeValue: false }
  })
})

beforeEach(() => {
  vi.useFakeTimers()
  useTranscript.setState({
    finals: [],
    partials: { mic: null, system: null },
    session: { kind: 'idle' },
    lastUpdateAt: null,
    lastFinalAt: null
  })
  useAi.getState().reset()
  useSettingsStore.setState({ settings: null })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('OverlayApp auto-answer', () => {
  it('answers a detected question the way the Answer button does, and shows what it answered', async () => {
    const bridge = stubBridge(true)
    await mountOverlay()
    startSession()
    hear(QUESTION)
    await wait(AUTO_ANSWER_SILENCE_MS)

    expect(bridge.ask).toHaveBeenCalledTimes(1)
    expect(bridge.ask.mock.lastCall![0]).toMatchObject({ prompt: ANSWER_LAST_PROMPT })
    expect(useAi.getState().messages[0]).toMatchObject({
      prompt: 'Answer last question',
      question: QUESTION
    })
    expect(screen.getByText(`Q: ${QUESTION}`)).toBeTruthy()
  })

  it('shows the question it caught, not everything the other side said', async () => {
    stubBridge(true)
    await mountOverlay()
    startSession()
    hear('Thanks for joining. Why did you choose Postgres over Mongo')
    await wait(AUTO_ANSWER_SILENCE_MS * 2)

    expect(useAi.getState().messages[0]?.question).toBe('Why did you choose Postgres over Mongo')
    expect(screen.getByText('Q: Why did you choose Postgres over Mongo')).toBeTruthy()
  })

  it('lets the transcript settle first, as the Answer button does', async () => {
    const bridge = stubBridge(true)
    await mountOverlay()
    startSession()
    hear(QUESTION)
    await wait(AUTO_ANSWER_SILENCE_MS - 100)
    hear('Sure, so I would say', 'mic', false)
    await wait(100)
    expect(bridge.ask).not.toHaveBeenCalled()

    await wait(600)
    expect(bridge.ask).toHaveBeenCalledTimes(1)
  })

  it('does nothing while Auto-answer is off', async () => {
    const bridge = stubBridge(false)
    await mountOverlay()
    startSession()
    hear(QUESTION)
    await wait(AUTO_ANSWER_SILENCE_MS * 3)

    expect(bridge.ask).not.toHaveBeenCalled()
  })

  it('follows the setting as it changes, even while a question is waiting', async () => {
    const bridge = stubBridge(false)
    await mountOverlay()
    startSession()
    bridge.settingsChanged({ ...DEFAULT_SETTINGS, autoAnswer: true })
    hear(QUESTION)
    await wait(600)
    bridge.settingsChanged({ ...DEFAULT_SETTINGS, autoAnswer: false })
    await wait(AUTO_ANSWER_SILENCE_MS * 3)
    expect(bridge.ask).not.toHaveBeenCalled()

    bridge.settingsChanged({ ...DEFAULT_SETTINGS, autoAnswer: true })
    hear(NEXT_QUESTION)
    await wait(AUTO_ANSWER_SILENCE_MS)
    expect(bridge.ask).toHaveBeenCalledTimes(1)
  })

  it('does not spend on questions asked while the overlay is hidden', async () => {
    const bridge = stubBridge(true)
    await mountOverlay()
    startSession()
    bridge.visibilityChanged(false)
    hear(QUESTION)
    await wait(AUTO_ANSWER_SILENCE_MS * 3)
    expect(bridge.ask).not.toHaveBeenCalled()

    bridge.visibilityChanged(true)
    await wait(AUTO_ANSWER_SILENCE_MS * 3)
    expect(bridge.ask).not.toHaveBeenCalled()

    hear(NEXT_QUESTION)
    await wait(AUTO_ANSWER_SILENCE_MS)
    expect(bridge.ask).toHaveBeenCalledTimes(1)
    expect(useAi.getState().messages[0]?.question).toBe(NEXT_QUESTION)
  })

  it('drops a question that is waiting when the overlay is hidden', async () => {
    const bridge = stubBridge(true)
    await mountOverlay()
    startSession()
    hear(QUESTION)
    await wait(600)
    bridge.visibilityChanged(false)
    await wait(AUTO_ANSWER_SILENCE_MS * 3)

    expect(bridge.ask).not.toHaveBeenCalled()
  })

  it('does not ask again while the last ask is still being dispatched', async () => {
    const release: Array<() => void> = []
    const bridge = stubBridge(
      true,
      ({ requestId }) => new Promise((r) => release.push(() => r({ requestId })))
    )
    await mountOverlay()
    startSession()
    hear(QUESTION)
    await wait(AUTO_ANSWER_SILENCE_MS)
    expect(bridge.ask).toHaveBeenCalledTimes(1)
    act(() => useAi.getState().finishRequest(useAi.getState().messages[0]!.id, 'stop'))

    hear(NEXT_QUESTION)
    await wait(AUTO_ANSWER_SILENCE_MS)
    expect(bridge.ask).toHaveBeenCalledTimes(1)

    await act(async () => release[0]!())
    hear(NEXT_QUESTION)
    await wait(AUTO_ANSWER_SILENCE_MS)
    expect(bridge.ask).toHaveBeenCalledTimes(2)
  })

  it('holds a manually pinned answer while the next streams and remembers the reading position', async () => {
    stubBridge(true)
    await mountOverlay()
    startSession()
    hear(QUESTION)
    await wait(AUTO_ANSWER_SILENCE_MS)
    const a = useAi.getState()
    const first = a.messages[0]!.id
    act(() => {
      a.appendChunk(first, 'First response')
      a.finishRequest(first, 'stop')
    })
    const scroll = document.querySelector<HTMLElement>('[data-more-below]')!
    fireEvent.click(screen.getByText('Pin'))
    scroll.scrollTop = 90
    fireEvent.scroll(scroll)
    hear(NEXT_QUESTION)
    await wait(AUTO_ANSWER_SILENCE_MS)
    const second = useAi.getState().messages[1]!.id
    act(() => a.appendChunk(second, 'Follow up'))
    expect(screen.getByText('Q: ' + QUESTION)).toBeTruthy()
    expect(screen.queryByText('Follow up')).toBeNull()
    expect(scroll.scrollTop).toBe(90)
    fireEvent.click(screen.getByText('Next +1'))
    expect(screen.getByText('Q: ' + NEXT_QUESTION)).toBeTruthy()
    expect(scroll.scrollTop).toBe(0)
    fireEvent.click(screen.getByLabelText('Previous answer'))
    expect(scroll.scrollTop).toBe(90)
    fireEvent.click(screen.getByText('Pinned'))
    expect(screen.getByText('Q: ' + NEXT_QUESTION)).toBeTruthy()
    act(() => {
      a.finishRequest(second)
      a.newRequest(
        'third',
        'r3',
        { prompt: ANSWER_LAST_PROMPT, image: null, ocr: null },
        'Third question'
      )
    })
    expect(screen.getByText('Q: Third question')).toBeTruthy()
    fireEvent.click(screen.getByText('Pin'))
    act(() => a.reset())
    act(() => a.newRequest('Fresh session', 'r4'))
    expect(screen.getByText('Pin')).toBeTruthy()
  })

  it('folds an answered question into one line above the next', async () => {
    stubBridge(true)
    await mountOverlay()
    startSession()
    hear(QUESTION)
    await wait(AUTO_ANSWER_SILENCE_MS)
    act(() => useAi.getState().finishRequest(useAi.getState().messages[0]!.id, 'stop'))
    hear(NEXT_QUESTION)
    await wait(AUTO_ANSWER_SILENCE_MS)

    expect(screen.getByText(`Q: ${NEXT_QUESTION}`)).toBeTruthy()
    expect(screen.getByText(QUESTION)).toBeTruthy()
  })
})

describe('OverlayApp Answer', () => {
  it('keeps an in-flight answer on a double press and targets the next question', async () => {
    const b = stubBridge(false)
    await mountOverlay()
    startSession()
    hear('Почему Go?')
    act(() => answerLastListener())
    await wait(700)
    act(() => answerLastListener())
    await wait(700)
    expect(b.ask).toHaveBeenCalledTimes(1)
    expect(b.ask.mock.lastCall![0].targetQuestion).toBe('Почему Go?')
    act(() => {
      const a = useAi.getState()
      const id = a.messages[0]!.id
      a.appendChunk(id, 'One')
      a.finishRequest(id)
    })
    hear('А почему?')
    act(() => answerLastListener())
    await wait(700)
    expect(b.ask.mock.lastCall![0].targetQuestion).toBe('А почему?')
  })
  it('asks about every unanswered question when nothing is attached', async () => {
    const bridge = stubBridge(false)
    await mountOverlay()
    act(() => answerLastListener())
    await wait(700)

    expect(bridge.ask).toHaveBeenCalledWith(
      expect.objectContaining({ prompt: ANSWER_UNANSWERED_PROMPT })
    )
  })

  it('asks about an attached screenshot instead, and clears it', async () => {
    const bridge = stubBridge(false)
    await mountOverlay()
    act(() =>
      snapshotListener({ snapshotId: 'shot', dataUrl: 'data:image/png;base64,AAAA', ocrText: null })
    )
    act(() => answerLastListener())
    await wait(0)

    expect(bridge.ask).toHaveBeenCalledTimes(1)
    expect(bridge.ask).toHaveBeenCalledWith(
      expect.objectContaining({ imageDataUrl: 'data:image/png;base64,AAAA' })
    )
    act(() => answerLastListener())
    await wait(700)
    expect(bridge.ask).toHaveBeenLastCalledWith(
      expect.objectContaining({ prompt: ANSWER_UNANSWERED_PROMPT })
    )
  })
})

describe('OverlayApp action chips', () => {
  it('names the catch-up chip by its window, so it cannot read as part of an answer', async () => {
    stubBridge(false)
    await mountOverlay()
    startSession()

    expect(screen.getByRole('button', { name: 'Last 90 s' })).toBeTruthy()
    expect(screen.queryByText('Catch up')).toBeNull()
  })

  it('names it in Russian without echoing the answer heading «Что было не так»', async () => {
    await act(() => i18n.changeLanguage('ru'))
    stubBridge(false)
    await mountOverlay()
    startSession()

    expect(screen.getByRole('button', { name: 'Кратко за 90 с' })).toBeTruthy()
    expect(screen.queryByText('Что было')).toBeNull()
    await act(() => i18n.changeLanguage('en'))
  })

  it('groups shortcut hints by the actual modifiers and updates them on rebind', async () => {
    const bridge = stubBridge(false)
    await mountOverlay()
    startSession()
    const hotkeys = {
      ...DEFAULT_SETTINGS.hotkeys,
      ...{
        scrollAnswerUp: 'Control+Alt+PageUp',
        scrollAnswerDown: 'Control+Alt+PageDown',
        previousAnswer: 'Control+Alt+Left',
        nextAnswer: 'Control+Alt+Right',
        toggleSidePanel: 'Control+Alt+Home',
        expandCode: 'Control+Alt+End',
        answerLast: 'Control+Alt+Return'
      }
    }
    bridge.settingsChanged({ ...DEFAULT_SETTINGS, hotkeys })
    const guide = screen.getByRole('button', { name: 'Keyboard shortcuts' })
    expect(guide.textContent?.match(/Ctrl\+Alt/g)).toHaveLength(1)
    expect(guide.textContent).toContain('PgUp / PgDn')
    expect(guide.textContent).toContain('← / →')
    expect(guide.textContent).toContain('Enter')
    fireEvent.click(guide)
    expect(screen.getByText('Ctrl+Alt+R')).toBeTruthy()
    expect(screen.getByText('Ctrl+Shift+2')).toBeTruthy()
    fireEvent.click(guide)
    expect(screen.queryByText('Ctrl+Shift+2')).toBeNull()
    bridge.settingsChanged({
      ...DEFAULT_SETTINGS,
      hotkeys: { ...hotkeys, expandCode: 'Shift+F8', answerLast: '' }
    })
    expect(guide.textContent).not.toContain('Shift+F8')
    act(() => {
      const a = useAi.getState()
      a.newRequest('Go', 'code')
      a.appendChunk('code', '```go\nfunc main() {}\n```')
      a.finishRequest('code')
    })
    expect(guide.textContent).toContain('Shift+F8')
    expect(guide.textContent).not.toContain('Enter')
    expect(guide.textContent).toContain('Ctrl+Alt+PgUp')
  })

  it('shows the Answer chord using keyboard labels with the modifiers dimmer than the trigger', async () => {
    stubBridge(false)
    await mountOverlay()
    startSession()
    await wait(0)

    const kbd = screen.getByRole('button', { name: /^Answer/ }).querySelector('kbd')!
    const keys = [...kbd.querySelectorAll('span')]
    expect(keys.map((k) => k.textContent)).toEqual(['Ctrl', 'Shift', '↵'])
    expect(keys[0]!.className).toContain('opacity-60')
    expect(keys[1]!.className).toContain('opacity-60')
    expect(keys[2]!.className).not.toContain('opacity-60')
  })
})

describe('OverlayApp moving and resizing', () => {
  function statusPill(): Element {
    return document.querySelector('svg.lucide-grip-vertical')!.parentElement!.parentElement!
  }

  function showAnswer(): void {
    act(() => {
      useAi.getState().newRequest('Answer last question', 'r1')
      useAi.getState().appendChunk('r1', 'const total = items.length')
      useAi.getState().finishRequest('r1', 'stop')
    })
  }

  it('undocks on a deliberate drag, keeping the initial pointer offset', async () => {
    const bridge = stubBridge(false)
    await mountOverlay()
    const dock = screen.getByRole('button', { name: 'Side by side' })
    fireEvent.click(dock)
    fireEvent.mouseDown(statusPill(), { clientX: 150, clientY: 20 })
    fireEvent.mouseMove(window, { buttons: 1, clientX: 151, clientY: 20 })
    fireEvent.mouseUp(window)
    expect(dock.getAttribute('aria-pressed')).toBe('true')
    expect(bridge.dragStart).not.toHaveBeenCalled()
    fireEvent.mouseDown(statusPill(), { clientX: 150, clientY: 20 })
    fireEvent.mouseMove(window, { buttons: 1, clientX: 132, clientY: 30 })
    expect(bridge.dragStart).toHaveBeenCalledWith({ x: 150, y: 20 })
    expect(dock.getAttribute('aria-pressed')).toBe('false')
    fireEvent.mouseUp(window)
    expect(bridge.dragEnd).toHaveBeenCalledTimes(1)
  })

  it('starts a move from the status pill background and ends it on mouseup', async () => {
    const bridge = stubBridge(false)
    await mountOverlay()

    fireEvent.mouseDown(statusPill())
    expect(bridge.dragStart).toHaveBeenCalledTimes(1)
    expect(bridge.dragEnd).not.toHaveBeenCalled()

    fireEvent.mouseUp(window)
    expect(bridge.dragEnd).toHaveBeenCalledTimes(1)
  })

  it('keeps click-through as it was while a button is held over empty space', async () => {
    const bridge = stubBridge(false)
    await mountOverlay()

    fireEvent.mouseMove(window, { clientX: 5, clientY: 5, buttons: 1 })
    expect(bridge.setIgnoreMouse).not.toHaveBeenCalled()

    fireEvent.mouseMove(window, { clientX: 5, clientY: 5, buttons: 0 })
    expect(bridge.setIgnoreMouse).toHaveBeenCalledWith(true)
  })

  it('stops listening once a move has ended', async () => {
    const bridge = stubBridge(false)
    await mountOverlay()

    fireEvent.mouseDown(statusPill())
    fireEvent.mouseUp(window)
    fireEvent.mouseUp(window)
    fireEvent.blur(window)
    expect(bridge.dragEnd).toHaveBeenCalledTimes(1)
  })

  it('starts a move from the grip icon and from the transcript line', async () => {
    const bridge = stubBridge(false)
    await mountOverlay()
    startSession()

    fireEvent.mouseDown(document.querySelector('svg.lucide-grip-vertical')!)
    fireEvent.mouseUp(window)
    fireEvent.mouseDown(screen.getByTestId('overlay-rolling-transcript'))
    fireEvent.mouseUp(window)
    expect(bridge.dragStart).toHaveBeenCalledTimes(2)
  })

  it('ends a move when the window loses focus', async () => {
    const bridge = stubBridge(false)
    await mountOverlay()

    fireEvent.mouseDown(statusPill())
    fireEvent.blur(window)
    expect(bridge.dragEnd).toHaveBeenCalledTimes(1)
  })

  it('does not start a move from a button, the input or the answer text', async () => {
    const bridge = stubBridge(false)
    await mountOverlay()
    startSession()
    showAnswer()

    fireEvent.mouseDown(
      screen.getByRole('button', { name: 'Open dashboard · session keeps running' })
    )
    fireEvent.mouseDown(screen.getByRole('textbox'))
    fireEvent.mouseDown(screen.getByText('const total = items.length'))
    fireEvent.mouseDown(screen.getByTestId('overlay-resize-grip'))
    expect(bridge.dragStart).not.toHaveBeenCalled()
  })

  it('does not start a move from the right mouse button', async () => {
    const bridge = stubBridge(false)
    await mountOverlay()

    fireEvent.mouseDown(screen.getByTestId('overlay-resize-grip').parentElement!, { button: 2 })
    expect(bridge.dragStart).not.toHaveBeenCalled()
  })

  it('widens the window from the corner grip and remembers the width', async () => {
    const bridge = stubBridge(false)
    Object.defineProperty(window, 'innerWidth', { value: 720, configurable: true })
    Object.defineProperty(window.screen, 'availWidth', { value: 1920, configurable: true })
    await mountOverlay()

    const grip = screen.getByTestId('overlay-resize-grip')
    fireEvent.mouseDown(grip, { clientX: 700, clientY: 400 })
    fireEvent.mouseMove(document, { clientX: 800, clientY: 400 })
    expect(bridge.setWidth).toHaveBeenLastCalledWith(820)
    fireEvent.mouseUp(document)
    await wait(300)
    expect(bridge.set).toHaveBeenCalledWith({ overlayWidth: 820 })
  })

  it('remembers the answer height after a vertical drag of the corner grip', async () => {
    const bridge = stubBridge(false)
    await mountOverlay()

    const grip = screen.getByTestId('overlay-resize-grip')
    fireEvent.mouseDown(grip, { clientX: 700, clientY: 400 })
    fireEvent.mouseMove(document, { clientX: 700, clientY: 440 })
    fireEvent.mouseUp(document)
    await wait(300)
    expect(bridge.set).toHaveBeenCalledWith({ overlayAnswerMaxHeight: 360 })
  })
})
