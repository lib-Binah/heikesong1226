import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { createMemory } from './index.mjs'

function sandbox(t) {
  const dir = mkdtempSync(join(import.meta.dirname, '.test-memory-'))
  t.after(() => {
    assert.equal(dirname(dir), import.meta.dirname)
    assert.ok(basename(dir).startsWith('.test-memory-'))
    rmSync(dir, { recursive: true, force: true })
  })
  return dir
}

const studentId = 'synthetic-student'
const attempt = {
  id: 'E5', kind: 'attempt', at: 1797825600000,
  answer: '10x⁴ − 2x', details: { hinted: false }, correct: true,
}

test('local persists the latest version only, isolates students and deletes the body', async t => {
  const dir = sandbox(t)
  const options = { mode: 'local', studentId, dir }
  const a = createMemory(options)
  const b = createMemory({ ...options, studentId: '../another' })
  await a.put(attempt)
  await b.put({ ...attempt, answer: 'other' })
  const correction = { ...attempt, details: { hinted: true } }
  await createMemory(options).put(correction)
  assert.deepEqual(await a.list(), [correction])
  assert.equal((await b.list())[0].answer, 'other')
  assert.deepEqual(await a.remove('E5'), { pending: false })
  assert.deepEqual(await createMemory(options).list(), [])
  for (const file of readdirSync(join(dir, 'local'))) {
    assert.ok(!readFileSync(join(dir, 'local', file), 'utf8').includes(attempt.answer))
  }
})

test('temporary is instance-local and empty never remembers, with no I/O in either mode', async t => {
  const dir = sandbox(t)
  const opts = { studentId, dir, mode: 'temporary', fetchImpl: () => assert.fail('network call') }
  const current = createMemory(opts)
  const original = structuredClone(attempt)
  await current.put(original)
  original.details.hinted = true
  const view = await current.list()
  assert.deepEqual(view, [attempt])
  view[0].correct = false
  assert.deepEqual(await current.list(), [attempt])
  assert.deepEqual(await createMemory(opts).list(), [])
  const empty = createMemory({ ...opts, mode: 'empty' })
  await empty.put(attempt)
  assert.deepEqual(await empty.list(), [])
  await current.remove(attempt.id)
  assert.deepEqual(await current.list(), [])
  assert.deepEqual(readdirSync(dir), [])
})

test('no implicit student, mode, cloud key or insecure service fallback', () => {
  assert.throws(() => createMemory({ mode: 'local', studentId: ' ' }), /编号/)
  assert.throws(() => createMemory({ mode: 'other', studentId }), /模式/)
  assert.throws(() => createMemory({ mode: 'cloud', studentId, apiKey: '' }), /API_KEY/)
  assert.throws(() => createMemory({
    mode: 'cloud', studentId, apiKey: 'test', baseUrl: 'http://example.invalid',
  }), /安全/)
})

// A strict in-process API double. Cloud tests never read account credentials,
// call a remote endpoint or use a second copy of the student profile on disk.
function cloud(t) {
  const dir = sandbox(t)
  const server = {
    dir, writes: [], polls: [], queries: [], hits: [],
    status: 'success', total: 1, project: hits => hits,
  }
  const ok = body => ({ ok: true, json: async () => structuredClone(body) })
  const fetchImpl = async (url, options) => {
    assert.equal(options.headers.Authorization, 'Token test-secret')
    assert.equal(options.redirect, 'error')
    const route = url.slice('https://example.invalid/v1/memories/'.length)
    const body = options.body ? JSON.parse(options.body) : null
    if (server.offline) return { ok: false, status: 503, json: () => ({ private: attempt.answer }) }
    if (route === 'add') {
      const n = server.writes.push(body)
      await server.beforeAccept?.()
      server.hits.unshift({
        id: 'memory-' + n, app_id: body.app_id, user_id: body.user_id,
        agent_id: body.agent_id, session_id: body.session_id,
        memory: 'user: ' + JSON.stringify(body.messages[0]),
      })
      return ok({ success: true, data: { status: 'accepted', task_id: 'task-' + n } })
    }
    if (route.startsWith('add/status/')) {
      assert.equal(options.method, 'GET')
      const id = route.split('/').at(-1)
      server.polls.push(id)
      const status = server.status
      if (status === 'processing') server.status = 'success'
      return ok({ status, task_id: server.wrongTask ? 'wrong' : id, memory: { total: server.total } })
    }
    assert.equal(route, 'search')
    server.queries.push(body)
    const session = body.filters.and.find(item => item.session_id)?.session_id.eq
    const data = server.project(server.hits, session)
    return ok({ success: true, data: { status: 'completed', data } })
  }
  server.open = (id = studentId) => createMemory({
    mode: 'cloud', studentId: id, dir, apiKey: 'test-secret', baseUrl: 'https://example.invalid',
    fetchImpl, timeoutMs: 10000, pollMs: 1, readAttempts: 2,
  })
  server.store = server.open()
  server.index = () => readdirSync(join(dir, 'cloud'))
    .flatMap(file => JSON.parse(readFileSync(join(dir, 'cloud', file), 'utf8')))
  return server
}

test('cloud confirms Add, polls, reads raw data, persists only locators and checksums', async t => {
  const server = cloud(t)
  server.status = 'processing'
  const receipt = await server.store.put(attempt)
  const [body] = server.writes
  assert.deepEqual(server.polls, ['task-1', 'task-1'])
  assert.deepEqual(receipt, {
    pending: false, taskId: 'task-1', sessionId: body.session_id, memoryId: 'memory-1',
  })
  assert.equal(body.app_id, 'learnmind-v1')
  assert.ok(!body.user_id.includes(studentId))
  assert.equal(body.agent_id, 'grader')
  assert.equal(body.messages[0].timestamp, attempt.at)
  assert.equal(body.mode, 'default')
  assert.equal(body.content_type, 'work')
  assert.equal(body.add_only, true)
  assert.equal(body.async_mode, true)
  assert.deepEqual(server.queries[0].filters.and, [
    { app_id: { eq: body.app_id } }, { session_id: { eq: body.session_id } },
  ])
  assert.equal(server.queries[0].return_raw_text, true)
  assert.equal(server.queries[0].output_mode,'raw')
  const persisted = JSON.stringify(server.index())
  for (const value of [attempt.answer, studentId, 'hinted', 'correct', 'test-secret']) {
    assert.ok(!persisted.includes(value))
  }
  assert.deepEqual(await server.open().list(), [attempt])
  assert.deepEqual(await server.open('other').list(), [])
  await server.open().put(attempt)
  assert.equal(server.writes.length, 1)
})

test('partial recall triggers targeted reads, missing or tampered current data never revives an old version', async t => {
  const server = cloud(t)
  const corrected = { ...attempt, details: { hinted: true } }
  await server.store.put(attempt)
  await server.store.put(corrected)
  server.project = (hits, session) => session ? hits : hits.slice(1)
  assert.deepEqual(await server.open().list(), [corrected])
  server.project = hits => hits.slice(1)
  await assert.rejects(server.store.list(), /同步中/)
  for (const changes of [
    { raw_text_missing: true }, { user_id: 'other' }, { app_id: 'relaymind-v1' },
    { session_id: 'other' }, { agent_id: 'other' },
  ]) {
    server.project = hits => [{ ...hits[0], ...changes }]
    await assert.rejects(server.store.list(), /同步中/)
  }
  server.project = hits => [{ ...hits[0], memory: hits[0].memory.replace('10x', '11x') }]
  await assert.rejects(server.store.list(), /校验失败/)
})

test('accepted but not yet searchable writes resume after restart without another Add', async t => {
  const server = cloud(t)
  server.project = () => []
  await assert.rejects(server.store.put(attempt), /同步中/)
  await assert.rejects(server.open().list(), /同步中/)
  server.project = hits => hits
  assert.equal((await server.open().put(attempt)).taskId, 'task-1')
  assert.equal(server.writes.length, 1)
  assert.deepEqual(await server.open().list(), [attempt])
})

test('wrong task, explicit job failure and cloud outages are distinct from empty memory', async t => {
  const server = cloud(t)
  server.wrongTask = true
  await assert.rejects(server.store.put(attempt), /编号不匹配/)
  server.wrongTask = false
  server.total = 0
  await assert.rejects(server.open().put(attempt), /任务失败/)
  server.total = 1
  await server.open().put(attempt)
  assert.equal(server.writes.length, 2)
  server.offline = true
  await assert.rejects(server.store.list(), /HTTP 503/)
  await assert.rejects(server.store.put({ ...attempt, id: 'E6' }), /HTTP 503/)
  assert.deepEqual(readdirSync(server.dir), ['cloud'])
})

test('cloud removal blocks all revisions including late retries and keeps platform deletion pending', async t => {
  const server = cloud(t)
  await server.store.put(attempt)
  await server.store.put({ ...attempt, correct: false })
  const settings = { id: 'preferences', kind: 'preferences', minutes: 15 }
  await server.store.put(settings)
  assert.deepEqual(await server.store.remove(attempt.id), { pending: true })
  assert.deepEqual(await server.open().list(), [settings])
  await assert.rejects(server.open().put(attempt), /停止引用/)
  assert.equal(server.index().filter(row => row.state === 'revoked').length, 2)
  assert.equal(server.writes.length, 3)
})

test('revocation during Add prevents publication even if the remote request succeeds', async t => {
  const server = cloud(t)
  server.beforeAccept = () => server.open().remove(attempt.id)
  await assert.rejects(server.store.put(attempt), /停止引用/)
  assert.deepEqual(await server.open().list(), [])
  assert.equal(server.index()[0].taskId, 'task-1')
  assert.equal(server.index()[0].state, 'revoked')
})
