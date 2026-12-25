import { useCallback, useLayoutEffect, useState } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, Pin, PinOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAi } from '@renderer/features/ai/store'
import { cn } from '@renderer/lib/utils'

interface Reading {
  id?: string
  pinnedId?: string
}

export function useAnswerReader(expanded: boolean) {
  const [selection, setSelection] = useState<Reading>({})
  const latest = useAi((s) => s.messages.at(-1)?.id)
  const count = useAi((s) => s.messages.length)
  const index = useAi((s) => s.messages.findIndex((m) => m.id === selection.id))
  const position = index >= 0 ? index : count - 1
  const id = index >= 0 ? selection.id : latest
  useLayoutEffect(
    () =>
      useAi.subscribe((s, prev) => {
        const next = s.messages.at(-1)
        const previous = prev.messages.at(-1)
        if (!next) {
          setSelection({})
          return
        }
        if (next.id === previous?.id) return
        setSelection((current) => {
          // A continuation replaces the request ID. Only a manual pin survives it.
          const pinnedId =
            current.pinnedId && !s.messages.some((m) => m.id === current.pinnedId)
              ? next.id
              : current.pinnedId
          return { pinnedId, id: expanded ? (current.id ?? previous?.id) : pinnedId }
        })
      }),
    [expanded]
  )
  const pin = useCallback((id: string) => setSelection({ id, pinnedId: id }), [])
  const follow = useCallback(() => setSelection({}), [])
  const move = useCallback(
    (step: number) => {
      const next = useAi.getState().messages[position + step]
      if (next) setSelection((current) => ({ ...current, id: next.id }))
    },
    [position]
  )
  return {
    id,
    pinned: !!id && id === selection.pinnedId,
    position,
    count,
    newer: count - 1 - position,
    pin,
    follow,
    move
  }
}

export type Reader = ReturnType<typeof useAnswerReader>

export function ReaderBar({ reader }: { reader: Reader }) {
  const { t } = useTranslation()
  const { id, pin, pinned, follow, move, position, count, newer } = reader
  const next = useAi((s) => s.messages[position + 1]?.question ?? s.messages[position + 1]?.prompt)
  const button =
    'inline-flex h-6 shrink-0 items-center justify-center gap-1 rounded-md px-1.5 text-[12px] transition-colors hover:bg-white/10 disabled:opacity-30'
  if (!id) return null
  return (
    <div data-interactive data-no-drag className="flex items-center gap-1 text-foreground/80">
      <button
        type="button"
        className={cn(button, pinned && 'bg-emerald-400/10 text-emerald-200')}
        aria-pressed={pinned}
        title={t(pinned ? 'overlay.reading.follow' : 'overlay.reading.pin_hint')}
        onClick={() => (pinned ? follow() : pin(id))}
      >
        {pinned ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />}
        {t(pinned ? 'overlay.reading.pinned' : 'overlay.reading.pin')}
      </button>
      <span className="flex-1 truncate text-small text-muted-foreground" title={next}>
        {newer > 0 ? next : null}
      </span>
      {newer > 0 && (
        <button
          data-interactive
          type="button"
          className={cn(button, 'bg-emerald-300/15 text-emerald-200')}
          onClick={() => move(1)}
          title={next}
        >
          {t('overlay.reading.next')} +{newer}
          <ArrowRight className="size-3.5" />
        </button>
      )}
      {count > 1 && (
        <div className="flex shrink-0 items-center text-small tabular-nums">
          <button
            type="button"
            className={button}
            onClick={() => move(-1)}
            disabled={position <= 0}
            aria-label={t('overlay.reading.previous')}
          >
            <ChevronLeft className="size-4" />
          </button>
          <span>
            {position + 1}/{count}
          </span>
          <button
            type="button"
            className={button}
            onClick={() => move(1)}
            disabled={!newer}
            aria-label={t('overlay.reading.next')}
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
      )}
    </div>
  )
}
