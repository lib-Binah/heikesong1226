import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { basename, join, dirname } from 'node:path'
import { handle } from './index.mjs'

let dir, server, root
before(async () => {
  dir = mkdtempSync(join(import.meta.dirname, '.test-api-'))
  process.env.LEARNMIND_DATA_DIR = dir
  delete process.env.DEEPSEEK_API_KEY
  delete process.env.AGENT_MODEL
  server = createServer(handle)
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  root = 'http://127.0.0.1:' + server.address().port + '/api'
})
after(async () => {
  await new Promise(resolve => server.close(resolve))
  assert.equal(dirname(dir), import.meta.dirname)
  assert.ok(basename(dir).startsWith('.test-api-'))
  rmSync(dir, { recursive: true, force: true })
})

function client() {
  let cookie = ''
  return async (path, body, method = body ? 'POST' : 'GET', key, expected = 200) => {
    const headers = { 'Content-Type': 'application/json', cookie }
    if (key) headers['Idempotency-Key'] = key
    const r = await fetch(root + path, { method, headers, body: JSON.stringify(body) })
    if (r.headers.has('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]
    const data = await r.json()
    assert.equal(r.status, expected, JSON.stringify(data).slice(0, 300))
    return data
  }
}

test('first exercise → one grading → consistent recommendations → correction and deletion', async () => {
  const api = client()
  const old = await api('/today')
  assert.equal(old.records.length, 4)
  assert.equal(old.completedToday, 0)
  assert.equal(old.exercise.qid, 'power-5')
  assert.equal(old.exercise.id, (await api('/today')).exercise.id)
  for (const field of ['answer','hint','explanation']) assert.ok(!(field in old.exercise))
  const payload = { exerciseId: old.exercise.id, choice: 0 }
  const [a, b] = await Promise.all([1,2].map(() => api('/attempts', payload, 'POST', 'same-key')))
  assert.deepEqual(a, b)
  assert.equal(a.correct, true)
  await api('/attempts', { ...payload, choice: 3 }, 'POST', 'same-key', 409)
  const after = await api('/today')
  assert.equal(after.records.length, 5)
  assert.equal(after.profiles.power.status, '已掌握')
  assert.equal(after.exercise.skill, 'tangent')
  assert.equal(after.completedToday, 1)
  assert.ok(after.tasks.every(task => !task.done), '不要把新安排的切线练习标成已完成')
  const job = await api('/jobs/' + a.jobId)
  assert.equal(job.status, 'completed')
  assert.equal(job.version, after.version)
  const teacher = await api('/teacher-questions', { role: 'planning', question: '下一题呢？' })
  assert.equal(teacher.version, after.version)
  assert.ok(teacher.refs.includes(a.attemptId))
  const demo = await api('/demo/comparisons', {skill:'power'})
  assert.equal(demo.withMemory.status, '已掌握')
  assert.equal(demo.withoutMemory.status, '待诊断')
  assert.deepEqual(demo.withoutMemory.refs, [])
  await api('/memories/' + a.attemptId, { hinted: true }, 'PATCH')
  const changed = await api('/today')
  assert.equal(changed.profiles.power.score, 0.8)
  assert.equal(changed.profiles.power.status, '待验证')
  assert.ok(changed.version > after.version)
  await api('/memories/' + a.attemptId, { hinted: false }, 'PATCH')
  assert.equal((await api('/today')).profiles.power.status, '已掌握')
  const deleted = await api('/deletion-requests', { id: a.attemptId })
  assert.equal(deleted.pending, false)
  const last = await api('/today')
  assert.equal(last.completedToday, 0)
  assert.ok(!JSON.stringify(last).includes(a.attemptId))
  await api('/attempts', payload, 'POST', 'same-key', 409)
})

test('full explanation requires active request and counts as assisted practice', async () => {
  const api = client()
  const prior = await api('/today')
  const id = prior.exercise.id
  const path = '/exercises/' + id + '/hint'
  const hint = await api(path, {})
  assert.ok(hint.hint)
  assert.equal(hint.explanation, undefined)
  assert.equal((await api('/today')).exercise.explanation, undefined)
  await api(path, { reveal: 'true' }, 'POST', undefined, 400)
  const revealed = await api(path, { reveal: true })
  assert.ok(revealed.explanation)
  assert.notEqual(revealed.explanation, hint.hint)
  const active = (await api('/today')).exercise
  assert.equal(active.explanation, revealed.explanation)
  assert.equal(active.hint, revealed.explanation)
  assert.ok(active.hinted && active.revealed)
  const result = await api('/attempts', {exerciseId: id, choice: 0}, 'POST', 'assisted')
  assert.equal(result.explanation, revealed.explanation)
  assert.equal(result.independent, false)
  const after = await api('/today')
  assert.equal(after.completedToday, 1)
  assert.equal(after.profiles.power.status, '待验证')
  assert.equal(after.profiles.power.score, 0.8)
  assert.deepEqual(after.tasks.map(t => t.done), [true,false])
  assert.equal(after.exercise.explanation, undefined)
  await api('/tasks/' + after.tasks[0].id, {done:false}, 'PATCH')
  assert.equal((await api('/today')).tasks[0].done, false)
})

test('only the actual tangent exercise completes the newly assigned application task', async () => {
  const api = client()
  const first = await api('/today')
  await api('/attempts', {exerciseId:first.exercise.id, choice:0}, 'POST', 'differentiation')
  const second = await api('/today')
  assert.equal(second.exercise.skill, 'tangent')
  assert.ok(second.tasks.every(task => !task.done))
  const help = await api('/teacher-questions', {role:'math', skill:second.exercise.skill, question:'怎么求切线斜率？'})
  assert.match(help.answer, /代入横坐标/)
  assert.deepEqual(help.refs, [])
  const english = await api('/teacher-questions', {role:'english', skill:'power', question:'我的进步有哪些？'})
  assert.deepEqual(english.refs, [])
  await api('/attempts', {exerciseId:second.exercise.id, choice:2}, 'POST', 'application')
  const final = await api('/today')
  assert.equal(final.completedToday, 2)
  assert.deepEqual(final.tasks.map(t => t.done), [true,false])
})

test('settings, tasks, temporary student, hints and single-step resume', async () => {
  const api = client()
  await api('/today')
  await api('/preferences', {name:'林同学', minutes:20, goal:'微积分'}, 'PATCH')
  const task = (await api('/today')).tasks[0]
  await api('/tasks/' + task.id, {done:true}, 'PATCH')
  await api('/sessions', {mode:'temporary',seeded:true})
  const t = await api('/today')
  assert.ok(t.hasResume)
  assert.equal(t.records.length,0)
  assert.equal(t.settings.minutes,15)
  await api('/exercises/' + t.exercise.id + '/hint', {})
  await api('/exercises', {skill:'reading'})
  const english = await api('/today')
  assert.equal(english.exercise.skill,'reading')
  await api('/exercises', {skill:'power'})
  const reloaded = await api('/today')
  assert.equal(reloaded.exercise.hinted, true)
  const r = await api('/attempts', {exerciseId:reloaded.exercise.id,choice:1},'POST','temp-1')
  assert.equal(r.syncStatus,'skipped')
  assert.equal((await api('/today')).profiles.power.count,0)
  await api('/sessions',{mode:'resume'})
  const original = await api('/today')
  assert.equal(original.records.length,4)
  assert.equal(original.settings.name,'林同学')
  assert.ok(original.tasks[0].done)
  assert.equal(original.tasks.reduce((sum,t)=>sum+t.minutes,0),20)
})

test('isolated students, malformed choices, server-only judgment, no cross-subject citations', async () => {
  const a = client(), b = client()
  const x = await a('/today')
  await b('/sessions',{mode:'local', seeded:false})
  const y = await b('/today')
  assert.equal(y.records.length,0)
  await b('/exercises/' + x.exercise.id + '/hint',{},'POST',null,404)
  await b('/attempts',{exerciseId:x.exercise.id,choice:0},'POST','x',409)
  await b('/attempts',{exerciseId:y.exercise.id,choice:6},'POST','y',400)
  await b('/attempts',{exerciseId:y.exercise.id,choice:0,correct:true},'POST','z',400)
  await b('/memories/E1',{disabled:true},'PATCH',null,404)
  const response = await a('/teacher-questions',{role:'english',question:'什么地方最薄弱？'})
  assert.deepEqual(response.refs,[])
  assert.equal((await b('/today')).records.length,0)
})

test('restart with a local cookie recovers identity, progress and evidence', async () => {
  const first = await fetch(root + '/today')
  const cookie = first.headers.get('set-cookie').split(';')[0]
  const { exercise } = await first.json()
  const headers = { cookie, 'Content-Type': 'application/json' }
  const write = async (path, body, method = 'PATCH') => {
    const res = await fetch(root + path, { method, headers: { ...headers, 'Idempotency-Key':'local' }, body: JSON.stringify(body) })
    assert.equal(res.status, 200)
    return res.json()
  }
  await write('/attempts', { exerciseId:exercise.id, choice:0 }, 'POST')
  await write('/preferences', { name:'林小雨', minutes:25 })
  const before = await (await fetch(root + '/today', {headers})).json()
  await write('/tasks/' + before.tasks[0].id, {done:true})
  // Fresh module scope emulates a server restart with an empty in-memory session map.
  const fresh = createServer((await import('./index.mjs?restart')).handle)
  await new Promise(resolve => fresh.listen(0,'127.0.0.1',resolve))
  try {
    const res = await fetch('http://127.0.0.1:' + fresh.address().port + '/api/today', {headers})
    const now = await res.json()
    assert.equal(now.profiles.power.status, '已掌握')
    assert.equal(now.records.length,5)
    assert.equal(now.settings.name,'林小雨')
    assert.equal(now.settings.minutes,25)
    assert.equal(now.tasks[0].done,true)
    assert.equal(now.version,before.version)
  } finally {
    await new Promise(resolve=>fresh.close(resolve))
  }
})
