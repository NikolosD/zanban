import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { it, vi, expect, afterEach } from 'vitest'
import { server, closeCodexServer } from './codexServer.js'

const spawn = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', () => ({ spawn }))

afterEach(async () => {
  closeCodexServer()
  await Promise.resolve()
  spawn.mockReset()
})

function simulate() {
  const calls: string[] = []
  let number = 0
  const proc = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    kill(this: EventEmitter) {
      this.emit('close')
    }
  })
  spawn.mockReturnValueOnce(proc)
  function emit(packet: object) {
    proc.stdout.write(JSON.stringify(packet) + '\n')
  }
  proc.stdin.on('data', (part) => {
    const { method, id, params } = JSON.parse(part.toString())
    calls.push(method)
    if (method === 'initialized') return
    if (method === 'thread/start') {
      expect(params.ephemeral).toBe(true)
      expect(params.sandbox).toBe('read-only')
      emit({ id, result: { thread: { id: String(++number) } } })
    } else if (method === 'turn/start') {
      emit({ id, result: { turn: { id: 'turn' } } })
      emit({
        method: 'item/agentMessage/delta',
        params: { threadId: params.threadId, delta: 'start' + params.threadId }
      })
    } else emit({ id, result: {} })
  })
  return { calls, emit }
}
const q = { prompt: 'What?', system: 'Short', model: 'test' }
it('streams separate temporary conversations, ignores stale deltas and interrupts cancelled turns', async () => {
  const { emit, calls } = simulate()
  const s = await server('codex')
  const controller = new AbortController()
  const a = s.stream({ ...q, signal: controller.signal })
  expect((await a.next()).value).toBe('start1')
  const pending = a.next()
  controller.abort()
  await expect(pending).rejects.toThrow()
  expect(calls).toContain('turn/interrupt')
  const b = s.stream(q)
  expect((await b.next()).value).toBe('start2')
  emit({ method: 'item/agentMessage/delta', params: { threadId: '1', delta: 'old' } })
  emit({ method: 'item/agentMessage/delta', params: { threadId: '2', delta: 'new' } })
  emit({ method: 'turn/completed', params: { threadId: '2', turn: { status: 'completed' } } })
  expect((await b.next()).value).toBe('new')
  expect((await b.next()).done).toBe(true)
  expect(calls.filter((c) => c === 'thread/unsubscribe')).toHaveLength(2)
  expect(spawn).toHaveBeenCalledTimes(1)
})
