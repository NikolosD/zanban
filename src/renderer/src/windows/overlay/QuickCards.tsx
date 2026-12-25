import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'
import type { Persona } from '@shared/types'
import { cn } from '@renderer/lib/utils'

interface Props {
  personaId?: string | null
  busy: boolean
  answerId: string | undefined
  onAsk: (prompt: string, label: string) => void
  children: ReactNode
}

export function QuickCards({ personaId, busy, answerId, onAsk, children }: Props) {
  const { t } = useTranslation()
  const [cards, setCards] = useState<Persona['quickCards']>()
  const [choice, setChoice] = useState<{ index: number; answerId?: string }>()
  const [font, setFont] = useState(17)
  useEffect(() => {
    if (!personaId) return
    let disposed = false
    void window.zanban.personas
      .list()
      .then((list) => {
        if (!disposed) setCards(list.find((p) => p.id === personaId)?.quickCards)
      })
      .catch(() => {
        if (!disposed) setCards(undefined)
      })
    return () => {
      disposed = true
    }
  }, [personaId])
  if (!cards?.length) return children
  const index = choice && choice.answerId === answerId ? choice.index : -1
  const selected = cards[index]
  const button =
    'shrink-0 rounded-md px-2 py-1 text-[13px] font-medium transition-colors hover:bg-white/10 disabled:opacity-40'
  function ask(mode: 'expand' | 'english') {
    if (!selected) return
    const label = t('overlay.quick.' + mode)
    onAsk(
      (mode === 'expand'
        ? 'Expand this answer with one concrete detail from the supplied profile. Use the same language.'
        : 'Say this in natural spoken English in 2-4 short sentences.') +
        ' Do not invent facts.\n' +
        selected.text,
      selected.label + ' · ' + label
    )
    setChoice(undefined)
  }
  return (
    <>
      <div className="flex flex-wrap items-center gap-1 px-2.5 py-1.5">
        {cards.map((card, i) => (
          <button
            key={i}
            data-interactive
            aria-pressed={i === index}
            className={cn(
              button,
              'max-w-full truncate',
              i === index ? 'bg-emerald-300/15 text-emerald-200' : 'text-foreground/80'
            )}
            onClick={() => setChoice(i === index ? undefined : { index: i, answerId })}
          >
            {card.label}
          </button>
        ))}
      </div>
      {selected ? (
        <section className="bg-[#11151a] px-4 py-3" data-interactive>
          <p
            className="max-h-[220px] cursor-text select-text overflow-y-auto whitespace-pre-line leading-[1.5] text-white"
            style={{ fontSize: font }}
          >
            {selected.text}
          </p>
          <div className="mt-2 flex items-center gap-1 text-emerald-200">
            <button className={button} disabled={busy} onClick={() => ask('expand')}>
              {t('overlay.quick.expand')}
            </button>
            <button className={button} disabled={busy} onClick={() => ask('english')}>
              {t('overlay.quick.english')}
            </button>
            <button
              className={cn(button, 'ml-auto')}
              disabled={font <= 14}
              onClick={() => setFont(font - 1)}
            >
              A−
            </button>
            <button className={button} disabled={font >= 24} onClick={() => setFont(font + 1)}>
              A+
            </button>
            <button
              className={button}
              aria-label={t('overlay.quick.close')}
              onClick={() => setChoice(undefined)}
            >
              <X className="size-4" />
            </button>
          </div>
        </section>
      ) : (
        children
      )}
    </>
  )
}
