import { useCallback, useRef, useState } from 'react'
import { useAi } from './store'
import {
  ANSWER_LAST_PROMPT,
  ANSWER_UNANSWERED_PROMPT,
  SCREENSHOT_DEFAULT_PROMPT
} from '@shared/prompts'
import {
  currentQuestion,
  interviewQuestions,
  systemSpeechSince,
  lastSystemFinal
} from '@shared/questions'
import { useTranscript } from '@renderer/features/transcript/store'
import { errorMessage } from '@renderer/lib/errors'

/**
 * Wait briefly for STT to flush the latest partial before we send the prompt.
 * If the transcript was updated within `quietMs` of now, poll until either it
 * has been quiet for `quietMs` OR the cap (`maxWaitMs`) elapses. Returns
 * immediately if the transcript is already settled or no session is running.
 *
 * Extracted verbatim from OverlayApp.awaitTranscriptSettle so the dashboard
 * AskPanel gets the same "don't answer before the question finished arriving"
 * behavior the overlay already had.
 */
async function awaitTranscriptSettle(maxWaitMs = 600, quietMs = 250): Promise<void> {
  const start = Date.now()
  if (useTranscript.getState().session.kind !== 'running') return
  while (Date.now() - start < maxWaitMs) {
    const last = useTranscript.getState().lastUpdateAt
    if (!last || Date.now() - last >= quietMs) return
    await new Promise((r) => setTimeout(r, 120))
  }
}

export interface AskRequestOptions {
  /** Prompt sent to the LLM. Falls back to SCREENSHOT_DEFAULT_PROMPT when empty
   *  but an image is attached. */
  prompt: string
  /** Optional display label for the answer card. Defaults to the prompt. */
  label?: string
  /** Optional base64 data URL of an attached screenshot. */
  image?: string | null
  /** Optional OCR text extracted from the screenshot. */
  ocr?: string | null
  /** When true, wait for the transcript to settle before sending (overlay's
   *  Answer/What-to-answer gestures rely on this). */
  waitForTranscript?: boolean
  /** Override the model for this request only. */
  modelOverride?: string | null
  /** Id of an answer cut at the length limit: the reply is written onto its end. */
  continueFrom?: string
  /** Let a pinned answer finish before dispatching a manual follow-up. */
  preserveId?: string
  /** What the other side said that this ask responds to, for the answer card's Q line.
   *  An ANSWER_LAST_PROMPT ask without one uses the question retrieval would search for. */
  question?: string
}

export interface UseAskRequest {
  /** Fire a request. Resolves once the ask has been dispatched (not when the
   *  stream completes). No-op while another is being dispatched; an answer
   *  still streaming is stopped unless protected by preserveId. */
  run(opts: AskRequestOptions): Promise<void>
  /** Abort the in-flight request, if any. Main finalizes the partial answer. */
  stop(): void
  /** True between dispatch and the IPC ask() resolving. */
  busy: boolean
}

/**
 * Single source of truth for firing an AI ask from any renderer surface
 * (dashboard AskPanel, overlay, chat). Encapsulates the ask + newRequest +
 * error handling + transcript-settle + model-override that used to be copied
 * into every call site — so settle and model-override now behave identically
 * everywhere.
 */
export function useAskRequest(): UseAskRequest {
  const [busy, setBusy] = useState(false)
  const requestIdRef = useRef<string | null>(null)
  // Mirror busy in a ref so `run` can guard re-entrancy without depending on
  // the rendered value (which would stale-close the callback).
  const busyRef = useRef(false)
  const lastAnswer = useRef<{ segment: string; id: string } | null>(null)

  const run = useCallback(async (opts: AskRequestOptions): Promise<void> => {
    const p = opts.prompt.trim()
    const image = opts.image ?? null
    if ((!p && !image) || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    const label = opts.label ?? p
    const requestId = crypto.randomUUID()
    try {
      const before = useTranscript.getState()
      const previous = lastSystemFinal(before.finals)
      if (
        opts.waitForTranscript &&
        p === ANSWER_UNANSWERED_PROMPT &&
        before.session.kind === 'running' &&
        (!previous || Date.now() - previous.createdAt > 2500)
      ) {
        const start = Date.now()
        while (
          Date.now() - start < 600 &&
          lastSystemFinal(useTranscript.getState().finals)?.id === previous?.id
        )
          await new Promise((r) => setTimeout(r, 75))
      }
      if (opts.waitForTranscript) await awaitTranscriptSettle()
      if (before.session.kind === 'running') {
        const now = useTranscript.getState().session
        if (now.kind !== 'running' || now.sessionId !== before.session.sessionId) return
      }
      const segment = lastSystemFinal(useTranscript.getState().finals)?.id
      if (
        segment &&
        p === ANSWER_UNANSWERED_PROMPT &&
        lastAnswer.current?.segment === segment &&
        useAi
          .getState()
          .messages.some((m) => m.id === lastAnswer.current?.id && m.status === 'streaming')
      )
        return
      let target = opts.question
      if (!target && segment && p === ANSWER_UNANSWERED_PROMPT) {
        const finals = useTranscript.getState().finals
        const messages = useAi.getState().messages
        const prev = messages.find((m) => m.id === lastAnswer.current?.id)
        const after = prev?.status === 'done' && prev.answer ? lastAnswer.current?.segment : null
        const speech = systemSpeechSince(finals, after ?? null)
        if (speech)
          target = interviewQuestions(speech.text, Boolean(prev)).slice(-3).join(' ') || undefined
      }
      const protectedId = opts.preserveId
      if (
        protectedId &&
        useAi.getState().messages.some((m) => m.id === protectedId && m.status === 'streaming')
      ) {
        const finished = await new Promise<boolean>((resolve) => {
          const unsubscribe = useAi.subscribe((s) => {
            const msg = s.messages.find((m) => m.id === protectedId)
            if (msg?.status === 'streaming') return
            unsubscribe()
            resolve(!!msg)
          })
        })
        const now = useTranscript.getState().session
        if (
          !finished ||
          now.kind !== before.session.kind ||
          (before.session.kind === 'running' &&
            (now.kind !== 'running' || now.sessionId !== before.session.sessionId))
        )
          return
      }
      if (segment && (p === ANSWER_LAST_PROMPT || p === ANSWER_UNANSWERED_PROMPT))
        lastAnswer.current = { segment, id: requestId }
      for (const m of useAi.getState().messages) {
        if (m.status === 'streaming') void window.zanban.ai.stop(m.id)
      }
      const askPrompt = p || SCREENSHOT_DEFAULT_PROMPT
      requestIdRef.current = requestId
      if (opts.continueFrom) useAi.getState().resumeRequest(opts.continueFrom, requestId)
      else {
        const question =
          target ??
          (p === ANSWER_LAST_PROMPT ? currentQuestion(useTranscript.getState().finals) : undefined)
        const asked = { prompt: p, label: opts.label, image, ocr: opts.ocr ?? null }
        useAi.getState().newRequest(label, requestId, asked, question)
      }
      await window.zanban.ai.ask({
        requestId,
        prompt: askPrompt,
        ...(target ? { targetQuestion: target.slice(-6000) } : {}),
        ...(image ? { imageDataUrl: image } : {}),
        ...(opts.ocr ? { ocrText: opts.ocr } : {}),
        ...(opts.modelOverride ? { modelOverride: opts.modelOverride } : {}),
        ...(opts.continueFrom ? { continueFrom: opts.continueFrom } : {})
      })
    } catch (err) {
      useAi.getState().failRequest(requestId, errorMessage(err))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }, [])

  const stop = useCallback((): void => {
    const id = requestIdRef.current
    if (id) void window.zanban.ai.stop(id)
  }, [])

  return { run, stop, busy }
}
