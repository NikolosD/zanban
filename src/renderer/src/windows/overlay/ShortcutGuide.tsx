import { Keyboard } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AppSettings } from '@shared/types'
import { acceleratorTokens } from '@renderer/features/settings/KeyRecorder'

type Bindings = AppSettings['hotkeys']

function chord(value: string) {
  const parts = acceleratorTokens(value)
  const key = parts.pop()
  const short =
    key === 'PageUp' ? 'PgUp' : key === 'PageDown' ? 'PgDn' : key === '↵' ? 'Enter' : key
  return { base: parts.join('+'), key: short }
}

export function ShortcutGuide({
  hotkeys,
  hasCode,
  expanded
}: {
  hotkeys: Bindings
  hasCode: boolean
  expanded: boolean
}) {
  const { t } = useTranslation()
  const [more, setMore] = useState(false)
  const groups: [string, (keyof Bindings)[]][] = [
    [t('overlay.side.scroll'), ['scrollAnswerUp', 'scrollAnswerDown']],
    [t('overlay.side.answers'), ['previousAnswer', 'nextAnswer']],
    [t('overlay.side.label'), ['toggleSidePanel']],
    [
      t(expanded ? 'overlay.keys.restore' : 'overlay.keys.code'),
      hasCode || expanded ? ['expandCode'] : []
    ],
    [t('overlay.keys.answer'), ['answerLast']]
  ]
  const extra: [string, (keyof Bindings)[]][] = [
    [t('overlay.keys.record'), ['toggleSession']],
    [t('overlay.keys.window'), ['toggleOverlay']],
    [t('overlay.keys.screen'), ['screenshotAnswer']],
    [t('overlay.keys.ask'), ['askAi']]
  ]
  const active = groups.flatMap(([, keys]) =>
    keys
      .map((k) => hotkeys[k])
      .filter(Boolean)
      .map(chord)
  )
  const common =
    active.length > 1 && active.every((k) => k.base === active[0]?.base) ? active[0]?.base : ''
  function hint([label, ids]: [string, (keyof Bindings)[]], prefix: string) {
    const keys = ids
      .map((k) => hotkeys[k])
      .filter(Boolean)
      .map(chord)
    if (!keys.length) return null
    const same = keys.every((k) => k.base === keys[0]?.base)
    const titles = keys.map((k, i) =>
      [k.base !== prefix && (!same || !i) ? k.base : '', k.key].filter(Boolean).join('+')
    )
    return (
      <span key={ids[0]} className="inline-flex items-center gap-1 whitespace-nowrap">
        <kbd className="font-mono text-[11px] font-semibold text-foreground/95">
          {titles.join(' / ')}
        </kbd>
        {label}
      </span>
    )
  }
  return (
    <div
      data-interactive
      data-no-drag
      className="shrink-0 border-t border-white/10 bg-white/[0.025] text-[11px] text-foreground/70"
    >
      <button
        type="button"
        aria-expanded={more}
        aria-label={t('overlay.keys.title')}
        title={t('overlay.keys.title')}
        onClick={() => setMore((v) => !v)}
        className="flex w-full flex-wrap items-center justify-center gap-x-3 gap-y-1 px-3 py-1.5 hover:bg-white/[0.04]"
      >
        <span className="inline-flex items-center gap-1 font-semibold text-emerald-200">
          <Keyboard className="size-3.5" aria-hidden />
          {common}
        </span>
        {groups.map((g) => hint(g, common ?? ''))}
      </button>
      {more && (
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-t border-white/5 px-3 py-1.5">
          {extra.map((g) => hint(g, ''))}
        </div>
      )}
    </div>
  )
}
