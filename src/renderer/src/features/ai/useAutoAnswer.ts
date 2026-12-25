import { useEffect, useRef } from 'react'
import {
  endsWithQuestionMark,
  interviewQuestions,
  isShortFollowUp,
  lastSystemFinal,
  questionKey,
  systemSpeechSince
} from '@shared/questions'
import { useTranscript } from '@renderer/features/transcript/store'
import { hasCode } from './answerCode'
import { useAi } from './store'

export const AUTO_ANSWER_SILENCE_MS = 900
export const AUTO_ANSWER_REPEAT_MS = 90_000

interface AutoAnswerOptions {
  enabled: boolean
  /** An ask is being dispatched; asking now would be dropped. */
  busy: boolean
  ask(question: string): void
  /** Questions waiting for the current response to finish. */
  onSkipped?(question: string | null): void
}

export function useAutoAnswer({ enabled, busy, ask, onSkipped }: AutoAnswerOptions): void {
  const busyRef = useRef(busy)
  const askRef = useRef(ask)
  const onSkippedRef = useRef(onSkipped)
  useEffect(() => {
    busyRef.current = busy
    askRef.current = ask
    onSkippedRef.current = onSkipped
  })
  const asked = useRef<{ sessionId: string | null; at: Map<string, number> }>({
    sessionId: null,
    at: new Map()
  })
  const sessionId = useTranscript((s) =>
    s.session.kind === 'running' ? s.session.sessionId : null
  )

  useEffect(() => {
    if (!enabled || !sessionId) return
    if (asked.current.sessionId !== sessionId) asked.current = { sessionId, at: new Map() }
    const { at } = asked.current
    // Whatever was said before auto-answer was switched on is not judged when
    // the next sound arrives.
    let judgedId = lastSystemFinal(useTranscript.getState().finals)?.id ?? null
    let lastMessageId = useAi.getState().messages.at(-1)?.id
    let pending: { text: string; at: number }[] = []
    let drainTimer: ReturnType<typeof setTimeout> | undefined
    let sending = false
    function scheduleDrain(delay: number) {
      clearTimeout(drainTimer)
      if (pending.length) drainTimer = setTimeout(drain, delay)
    }
    function drain() {
      if (busyRef.current) {
        scheduleDrain(150)
        return
      }
      if (useAi.getState().messages.at(-1)?.status === 'streaming') return
      // Code generation can occupy the entire one-minute Codex request window.
      const lifetime = hasCode(useAi.getState().messages.at(-1)?.answer ?? '') ? 65_000 : 20_000
      const batch = pending.filter((q) => Date.now() - q.at < lifetime)
      pending = []
      onSkippedRef.current?.(null)
      if (batch.length) dispatch(batch.map((q) => q.text))
    }
    function dispatch(questions: string[]) {
      const keys = questions.map(questionKey)
      if (keys.some((key) => !isShortFollowUp(key))) {
        for (const key of at.keys()) if (isShortFollowUp(key)) at.delete(key)
      }
      for (const key of keys) at.set(key, Date.now())
      sending = true
      askRef.current(questions.join(' '))
    }
    let timer: ReturnType<typeof setTimeout> | undefined

    function repeatedRecently(key: string): boolean {
      const askedAt = at.get(key)
      if (askedAt === undefined || Date.now() - askedAt >= AUTO_ANSWER_REPEAT_MS) return false
      const answer = useAi
        .getState()
        .messages.filter((m) => m.question && questionKey(m.question) === key)
        .at(-1)
      return answer?.status !== 'error'
    }

    function settle(waited: boolean): void {
      const speech = systemSpeechSince(useTranscript.getState().finals, judgedId)
      if (!speech) return
      const followUp = Boolean(useAi.getState().messages.at(-1)?.question)
      const questions = interviewQuestions(speech.text, followUp)
      if (!waited && questions.length && !endsWithQuestionMark(speech.text)) {
        timer = setTimeout(() => settle(true), AUTO_ANSWER_SILENCE_MS)
        return
      }
      judgedId = speech.lastId
      const seen = new Set(pending.map((q) => questionKey(q.text)))
      const fresh = questions.filter((q) => {
        const key = questionKey(q)
        if (seen.has(key) || repeatedRecently(key)) return false
        seen.add(key)
        return true
      })
      if (!fresh.length) return
      if (
        pending.length ||
        busyRef.current ||
        useAi.getState().messages.at(-1)?.status === 'streaming'
      ) {
        pending = [...pending, ...fresh.map((text) => ({ text, at: Date.now() }))].slice(-3)
        onSkippedRef.current?.(pending.map((q) => q.text).join(' '))
        scheduleDrain(200)
        return
      }
      dispatch(fresh.slice(-3))
    }

    const unsubscribeTranscript = useTranscript.subscribe((s, prev) => {
      const last = s.finals.at(-1)
      const heard =
        s.partials.system !== prev.partials.system ||
        (last !== prev.finals.at(-1) && last?.channel === 'system')
      if (!heard) return
      clearTimeout(timer)
      timer = setTimeout(() => settle(false), AUTO_ANSWER_SILENCE_MS)
    })

    // Someone asked, and that answer covers what has been said so far: a manual
    // Answer that finishes before the silence is up must not be followed by an
    // auto-ask of the same question.
    const unsubscribeAi = useAi.subscribe((s) => {
      const id = s.messages.at(-1)?.id
      if (id === lastMessageId) {
        if (pending.length && s.messages.at(-1)?.status !== 'streaming') scheduleDrain(450)
        return
      }
      lastMessageId = id
      if (!sending) judgedId = lastSystemFinal(useTranscript.getState().finals)?.id ?? judgedId
      sending = false
      pending = []
      clearTimeout(drainTimer)
      onSkippedRef.current?.(null)
    })

    return () => {
      unsubscribeTranscript()
      unsubscribeAi()
      clearTimeout(drainTimer)
      clearTimeout(timer)
      onSkippedRef.current?.(null)
    }
  }, [enabled, sessionId])
}
