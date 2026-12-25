import { useEffect, useState } from 'react'
import { useAi } from '@renderer/features/ai/store'
import { StreamingMarkdown } from '@renderer/features/ai/StreamingMarkdown'
import { ChevronLeft, ChevronRight, Minimize2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { CodeBlock, CodeBlockContext, type ExpandedCode } from '@renderer/features/ai/CodeBlock'

const NO_OPTIONS = {}

/** One code block filling the overlay. Its text never starts a window drag. */
export function ExpandedCodeView({
  block,
  newer,
  waiting,
  scrollRef,
  onCollapse
}: {
  block: ExpandedCode
  newer: number
  waiting: string | null
  scrollRef: React.Ref<HTMLDivElement>
  onCollapse: () => void
}) {
  const { t } = useTranslation()
  const [peek, setPeek] = useState<number | null>(null)
  useEffect(
    () =>
      window.zanban.overlay.onNavigateAnswer((step) => {
        setPeek((index) => {
          const next = (index ?? -1) + step
          return next < 0 ? null : next < newer ? next : index
        })
      }),
    [newer]
  )
  const preview = useAi((s) =>
    peek === null || peek >= newer ? undefined : s.messages[s.messages.length - newer + peek]
  )
  const button =
    'inline-flex h-6 items-center gap-1 rounded-md bg-emerald-300/15 px-2 text-[12px] text-emerald-200 hover:bg-emerald-300/25 disabled:opacity-40'
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-1 px-2 pt-1.5">
        {newer > 0 && (
          <div data-interactive data-no-drag className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              className={button}
              aria-expanded={!!preview}
              onClick={() => setPeek(preview ? null : 0)}
            >
              {preview ? t('overlay.reading.hide') : t('overlay.reading.peek') + ' +' + newer}
            </button>
            {peek !== null && preview && (
              <>
                <button
                  type="button"
                  className={button}
                  disabled={peek === 0}
                  aria-label={t('overlay.reading.previous')}
                  onClick={() => setPeek(peek - 1)}
                >
                  <ChevronLeft className="size-3.5" />
                </button>
                <span className="text-small tabular-nums">
                  {peek + 1}/{newer}
                </span>
                <button
                  type="button"
                  className={button}
                  disabled={peek + 1 >= newer}
                  aria-label={t('overlay.reading.next')}
                  onClick={() => setPeek(peek + 1)}
                >
                  <ChevronRight className="size-3.5" />
                </button>
              </>
            )}
          </div>
        )}
        <span
          className="min-w-0 flex-1 truncate text-small text-muted-foreground"
          title={waiting ?? undefined}
        >
          {waiting && t('overlay.reading.waiting') + ' · ' + waiting}
        </span>
        <button
          type="button"
          data-interactive
          onClick={onCollapse}
          className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.08] px-2 py-0.5 font-mono text-small text-foreground/80 transition-colors hover:bg-white/[0.14] hover:text-foreground"
        >
          <Minimize2 className="size-3" aria-hidden />
          {t('overlay.code.collapse')}
          <span className="text-muted-foreground">Esc</span>
        </button>
      </div>
      <div
        ref={scrollRef}
        data-interactive
        data-no-drag
        className="min-h-0 flex-1 cursor-auto overflow-y-auto overflow-x-hidden px-2 pb-2"
      >
        <CodeBlockContext.Provider value={NO_OPTIONS}>
          <CodeBlock lang={block.lang} large>
            {block.code}
          </CodeBlock>
        </CodeBlockContext.Provider>
      </div>
      {preview && (
        <div
          key={preview.id}
          data-interactive
          data-no-drag
          data-answer-preview
          className="max-h-[32vh] shrink-0 cursor-auto overflow-y-auto border-t border-white/15 bg-black/25 px-4 pb-3 text-sm"
        >
          <div className="sticky top-0 z-10 bg-[oklch(0.13_0.012_260)] py-1.5 text-small text-emerald-200">
            {preview.question ?? preview.prompt}
          </div>
          <CodeBlockContext.Provider value={NO_OPTIONS}>
            <StreamingMarkdown text={preview.answer} streaming={preview.status === 'streaming'} />
          </CodeBlockContext.Provider>
          {preview.status === 'streaming' && !preview.answer && t('overlay.streaming')}
          {preview.error && <div className="text-destructive">{preview.error}</div>}
        </div>
      )}
    </div>
  )
}
