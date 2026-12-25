// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { QuickCards } from './QuickCards'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
it('reads cards locally and only asks when requested', async () => {
  const onAsk = vi.fn()
  const list = vi.fn(async () => [
    { id: 'a', quickCards: [{ label: 'Project', text: 'Saved example' }] }
  ])
  vi.stubGlobal('zanban', { personas: { list } })
  const ui = (id?: string) => (
    <QuickCards personaId="a" busy={false} answerId={id} onAsk={onAsk}>
      History
    </QuickCards>
  )
  const { rerender } = render(ui())
  fireEvent.click(await screen.findByText('Project'))
  expect(screen.getByText('Saved example')).toBeTruthy()
  expect(screen.queryByText('History')).toBeNull()
  expect(onAsk).not.toHaveBeenCalled()
  rerender(ui('new'))
  expect(screen.getByText('History')).toBeTruthy()
  fireEvent.click(screen.getByText('Project'))
  fireEvent.click(screen.getByText('overlay.quick.english'))
  expect(onAsk).toHaveBeenCalledWith(
    expect.stringContaining('Saved example'),
    expect.stringContaining('Project')
  )
})
