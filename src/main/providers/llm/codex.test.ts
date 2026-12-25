import { EventEmitter } from 'node:events'
import { existsSync, writeFileSync } from 'node:fs'
import { PassThrough } from 'node:stream'
import { expect, it, vi } from 'vitest'
import { makeCodexProvider } from './codex.js'

const spawn = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', () => ({ spawn }))
const question = { model: 'codex-default', system: 'Be brief', prompt: 'Example question' }
it('runs a temporary read-only Codex request over stdin and removes its files', async () => {
  let body = ''
  let cwd = ''
  spawn.mockImplementationOnce((_: string, args: string[], opts: { cwd: string }) => {
    cwd = opts.cwd
    expect(args).toContain('read-only')
    expect(args).toContain('--ephemeral')
    expect(args).not.toContain('--model')
    expect(args.join(' ')).not.toContain(question.prompt)
    const proc = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      stderr: new PassThrough()
    })
    proc.stdin.on('data', (part) => {
      body += part
    })
    proc.stdin.on('finish', () => {
      writeFileSync(args[args.indexOf('-o') + 1]!, 'answer')
      proc.emit('close', 0)
    })
    return proc
  })
  expect(await makeCodexProvider().generate(question)).toBe('answer')
  expect(body).toContain(question.prompt)
  expect(existsSync(cwd)).toBe(false)
})
it('does not start a cancelled request', async () => {
  spawn.mockClear()
  await expect(
    makeCodexProvider().generate({ ...question, signal: AbortSignal.abort() })
  ).rejects.toMatchObject({ name: 'AbortError' })
  expect(spawn).not.toHaveBeenCalled()
})
