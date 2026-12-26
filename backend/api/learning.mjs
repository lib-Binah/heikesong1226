import { randomUUID } from 'node:crypto'
import { createMemory } from '../memory/index.mjs'
import { seed, assess, grade, plan } from '../teaching/index.mjs'
import { assignment, dayOf, reviewsFor } from '../teaching/reviews.mjs'
import { generateQuestion, footprint, levels } from '../teaching/generator.mjs'
import { explain, modelLabel, questionJSON } from './model.mjs'
import {booksAction,bookResume,bookProgressReply,activeProgress} from '../books/api.mjs'

const skills = ['power', 'tangent', 'vocab', 'reading']
const defaults = { name: '小林', minutes: 15, goal: '掌握求导与切线应用', style: '先提示' }
const roles = ['math', 'english', 'practice', 'grading', 'planning', 'memory']
const id = randomUUID

export function check(condition, message = '请求参数无效', status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status })
}

function text(value, max) {
  check(typeof value === 'string' && value.trim().length && value.trim().length <= max, '请检查输入内容和长度')
  return value.trim()
}
function minutes(value) {
  check(Number.isInteger(value) && value >= 1 && value <= 240, '学习时长应为 1 到 240 分钟')
  return value
}
function skill(value) {
  check(skills.includes(value), '请选择有效的知识点')
  return value
}
function references(profile) {
  return profile.details.filter(row => row.counted).map(row => row.id)
}

const currentDay = () => dayOf(Date.now())
async function saveWorkspace(s) {
  if (s.mode !== 'local') return
  await s.memory.put({
    id: 'workspace', kind: 'workspace', day: s.day, skill: s.skill, name: s.name,
    progress: [...s.progress], hints: [...s.hints], reveals: [...s.reveals],
    omitted: s.omitted, difficulty: s.difficulty, direct: s.direct, focus: s.focus,
    drafts: [...s.drafts].map(([key,{q,version}])=>[key,{q,version}]),
  })
}

export async function start({mode = 'local', seeded = mode === 'local', apiKey, name}, studentId = id(), resume = false) {
  check(['local', 'temporary', 'cloud'].includes(mode), '未知学习模式')
  check(typeof seeded === 'boolean')
  const dir = process.env.LEARNMIND_DATA_DIR || '.data'
  const memory = createMemory({ mode, studentId, apiKey: apiKey ? text(apiKey, 4096) : undefined,
    ...(apiKey && { baseUrl: 'https://platform.memoraxai.com' }), dir })
  const s = {
    studentId, mode, memory, skill: 'power', omitted: [], hints: new Set(), reveals: new Set(),
    difficulty: 'auto', direct: false, focus: '', drafts: new Map(), exhausted: new Set(),
    persistentCloud: mode === 'cloud' && !apiKey,
    active: null, progress: new Set(), day: currentDay(),
    jobs: new Map(), submissions: new Map(), name: name ? text(name, 32) : defaults.name,
  }
  if (resume) {
    const state = await memory.list()
    if (!state.some(row => row.kind === 'snapshot')) return null
    const local = state.find(row => row.kind === 'workspace')
    s.pickReview = !local || local.day !== currentDay()
    s.name = state.find(row => row.kind === 'preferences')?.name || local?.name || s.name
    if (local) {
      s.skill = local.skill
      s.hints = new Set(local.hints)
      s.reveals = new Set(local.reveals)
      if (local.day === currentDay()) {
        s.progress = new Set(local.progress)
        s.omitted = local.omitted ?? []
        s.difficulty = local.difficulty ?? 'auto'
        s.direct = !!local.direct
        s.focus = local.focus ?? ''
        for (const [key, entry] of local.drafts ?? []) {
          s.drafts.set(key, {...entry,id:id(),hinted:s.hints.has(entry.q.id)})
        }
      }
    }
    return s
  }
  if (seeded && mode !== 'temporary') {
    for (const record of seed()) await memory.put({ ...record, kind: 'attempt' })
  }
  await snapshot(s, 'initialize')
  await saveWorkspace(s)
  return s
}

// In a single student queue, one immutable teaching decision feeds every consumer.
async function snapshot(s, trigger = 'read', changedSkill, bookQuestion=false) {
  if (s.day !== currentDay()) {
    s.day = currentDay()
    s.progress.clear()
    s.omitted = []
    s.direct = false
    s.focus = ''
    s.pickReview = true
    s.drafts.clear()
    s.budget = undefined
  }
  const rows = await s.memory.list()
  const records = rows.filter(r => r.kind === 'attempt').sort((a,b) => b.at - a.at)
  const old = rows.find(r => r.kind === 'snapshot')
  const prefs = rows.find(r => r.kind === 'preferences')
  const settings = { ...defaults, name: s.name }
  if (prefs) Object.assign(settings, { goal: prefs.goal, minutes: prefs.minutes, style: prefs.style })
  const now = Date.now()
  const profiles = {}
  const states = {}
  for (const code of skills) {
    const p = assess(records, code, now, old?.states?.[code], code === changedSkill ? trigger : 'read')
    p.reviewPlans = reviewsFor(p, now)
    p.reviewPlan = p.reviewPlans[0] ?? null
    profiles[code] = p
    states[code] = {status:p.status, reviewPlan:p.reviewPlan, reviewPlans:p.reviewPlans}
  }
  const day = dayOf(now)
  let version = old?.version ?? 0
  if (trigger !== 'read' || !old || old.day !== day || !Array.isArray(old.states?.power?.reviewPlans)) {
    version++
    await s.memory.put({ id: 'snapshot', kind: 'snapshot', version, states, day })
    s.active = null
    s.exhausted.clear()
    for (const [key, draft] of s.drafts) {
      if (old?.day !== day || draft.version !== old.version || draft.q.skill === changedSkill ||
          key.startsWith(changedSkill+':')) s.drafts.delete(key)
      else draft.version = version
    }
  }
  const reviews = Object.values(profiles).flatMap(p=>p.reviewPlans)
    .sort((a,b)=>a.due-b.due || b.lastErrorAt-a.lastErrorAt)
  if (s.pickReview) {
    s.pickReview = false
    if (reviews[0]?.daysUntil <= 0) {
      s.skill = reviews[0].skill
      s.difficulty = 'auto'
    }
  }
  const projectRows=activeProgress(s,rows)
  return { records, settings, profiles, version, reviews, bookResume:bookResume(projectRows), seeded: records.some(r => r.seed),
    ...(bookQuestion&&{bookReply:bookProgressReply(projectRows)}) }
}

const draftKey = s => [s.skill,s.difficulty,s.direct,s.focus].join(':')
async function exercise(s, view) {
  const key = draftKey(s)
  const context = assignment(view,s.skill,s.difficulty,s.direct,s.focus)
  let cached = s.drafts.get(key)
  if (!cached) {
    // "Auto" and an explicit level can describe the same assignment.
    // Move that draft so changing the control neither consumes nor hides a question.
    for (const [other,draft] of s.drafts) {
      const {q} = draft
      if (draft.version !== view.version || q.skill !== context.skill || q.level !== context.level ||
          q.focus !== context.error || q.spaced !== context.due) continue
      cached = draft
      s.drafts.delete(other)
      s.drafts.set(key,draft)
      await saveWorkspace(s)
      break
    }
  }
  if (cached?.version === view.version) s.active = cached
  else {
    if (s.exhausted.has(key)) return null
    const other = [...s.drafts.values()].map(d=>d.q)
    const seen = [...s.omitted,...view.records,...other]
    const provider = modelLabel()
    const q = await generateQuestion(context,seen,provider?questionJSON:null)
    if (!q) {
      s.active = null
      s.exhausted.add(key)
      return null
    }
    if (q.source === 'ai') q.provider = provider
    s.active = {q, id:id(), version:view.version, hinted:s.hints.has(q.id)}
    s.drafts.set(key,s.active)
    await saveWorkspace(s)
  }
  const { q, hinted } = s.active
  const {hint,answer,explanation,errors,evidence,clue,...safe} = q
  const revealed = s.reveals.has(q.id)
  s.active.practice = practiceTask(s, view, q.skill)
  return { ...safe, id: s.active.id, qid: q.id, hinted, revealed,
    ...(revealed ? { hint: explanation, explanation } : hinted ? { hint } : {}) }
}

// Match the assigned practice step itself, never an explanation or a newly assigned task.
function practiceTask(s, view, questionSkill) {
  const p = view.profiles[s.skill]
  const budget = s.budget ?? view.settings.minutes
  const target = assignment(view,s.skill,s.difficulty,s.direct,s.focus).skill
  if (questionSkill !== target || budget < 5) return null
  const step = plan(p, budget)[p.status === '建议巩固' ? 1 : 0]
  return step && { key: s.skill + ':' + step.title, status: p.status, day: s.day }
}

function tasks(s, view) {
  const profile = view.profiles[s.skill]
  return plan(profile, s.budget ?? view.settings.minutes).map((t, i) => ({
    ...t, id: s.skill + '-' + view.version + '-' + i,
    done: s.progress.has(s.skill + ':' + t.title), version: view.version, refs: references(profile),
  }))
}

export async function today(s,prepareExercise=true) {
  const view = await snapshot(s)
  const provider = modelLabel()
  const records = Object.values(view.profiles).flatMap(p => p.details).sort((a,b) => b.at - a.at)
  return { ...view, records, mode: s.mode, skill: s.skill, difficulty:s.difficulty,
    ...(prepareExercise?{exercise:await exercise(s, view)}:{exerciseDeferred:true}), tasks: tasks(s, view),
    activeDays: new Set(records.filter(r => !r.disabled).map(r => dayOf(r.at))).size,
    completedToday: records.filter(r => !r.seed && dayOf(r.at) === s.day).length,
    hasResume: !!s.previous, model: !!provider, provider, minutes: s.budget ?? view.settings.minutes,
    cloudConfigured:!!process.env.MEMORAX_API_KEY?.trim() }
}

function submit(s, { exerciseId, choice }, key) {
  check(typeof key === 'string' && /^[\w.:-]{1,140}$/.test(key), '请提供有效的 Idempotency-Key')
  const earlier = s.submissions.get(key)
  if (earlier) {
    check(earlier.exerciseId === exerciseId && earlier.choice === choice, '重复请求编号对应了不同答案', 409)
    if (earlier.result.jobId && s.jobs.get(earlier.result.jobId)?.status === 'failed') {
      publish(s, earlier)
    }
    return earlier.result
  }
  const active = s.active
  check(active && active.id === exerciseId, '题目已更新或已提交，请刷新', 409)
  const { q, hinted } = active
  check(Number.isInteger(choice) && choice >= 0 && choice < q.options.length, '请选择题目中的一个答案')
  const result = grade(q, choice, hinted)
  const record = {
    id: id(), kind: 'attempt', skill: q.skill, qid: q.id, prompt: q.prompt,
    formula: q.formula || '', passage: q.passage || '',
    task:q.task, source:q.source, provider:q.provider, difficulty:q.difficulty, fingerprint:footprint(q), focus:q.focus,
    options:q.options, explanation:q.explanation, evidence:q.evidence, spaced:q.spaced,
    choice, answer: result.answer, correct: result.correct, error: result.error, hinted, variant: !!q.variant,
    at: Date.now(), seed: false, disabled: false, review: false,
  }
  const temporary = s.mode === 'temporary'
  const entry = { exerciseId, choice, record, practice: active.practice, result: {
    ...result, attemptId: record.id, result: result.correct ? 'correct' : 'incorrect',
    feedback: result.explanation, syncStatus: temporary ? 'skipped' : 'pending',
    ...(!temporary && { jobId: id() }),
  } }
  s.active = null
  s.drafts.delete(draftKey(s))
  s.submissions.set(key, entry)
  if (temporary) return syncRecord(s, entry).then(() => entry.result)
  publish(s, entry)
  return entry.result
}

async function syncRecord(s, {record, practice}) {
  const already = (await s.memory.list()).find(r => r.id === record.id)
  if (!already) await s.memory.put(record)
  const trigger = record.correct && !record.hinted && !record.review ? 'correct' : 'attempt'
  s.focus = ''
  const view = await snapshot(s, trigger, record.skill)
  if (trigger === 'correct' && record.skill === 'power' && view.profiles.power.status === '已掌握') s.direct = false
  const current = practiceTask(s, view, record.skill)
  if (practice && current && practice.key === current.key &&
      practice.status === current.status && practice.day === current.day) {
    s.progress.add(current.key)
  }
  await saveWorkspace(s)
  return view.version
}

function publish(s, entry) {
  const jobId = entry.result.jobId
  const job = { status: 'pending' }
  s.jobs.set(jobId, job)
  s.syncing = syncRecord(s, entry)
    .then(version => {
      Object.assign(job, { status: 'completed', version })
      delete entry.record
    })
    .catch(error => {
      Object.assign(job, { status: 'failed', error: safeError(error) })
    })
    .finally(() => { s.syncing = null })
}

export function safeError(error) {
  const message = String(error?.message || '')
  return error?.status || /^(MemoraX|教师模型|请检查教师|缺少服务端|学习记录无法)/.test(message)
    ? message.slice(0, 220) : '学习服务暂时不可用，请稍后重试'
}

async function compare(records, code, profile, current) {
  const profiles = {[code]:profile}
  if (code==='power') profiles.tangent = assess(records,'tangent')
  const q = current ?? await generateQuestion(assignment({profiles},code),records)
  return {
    status: profile.status, reason: profile.reason,
    question: q ? [q.prompt, q.formula].filter(Boolean).join(' ') : '暂无新题',
    plan: plan(profile, 15).map(t => t.title + ' ' + t.minutes + ' 分钟').join('，'),
    refs: references(profile),
  }
}

export async function action(s, method, path, body, key) {
  const route = method + ' ' + path
  if(path==='/books'||path.startsWith('/books/'))return booksAction(s,method,path,body)
  if (route === 'GET /today') return today(s)
  if (route === 'GET /overview') return today(s,false)
  if (route === 'POST /attempts') return submit(s, body, key)
  if (route === 'POST /exercises') {
    const code = skill(body.skill ?? s.skill)
    const difficulty = body.difficulty ?? s.difficulty
    check(difficulty === 'auto' || (typeof difficulty==='string' && Object.hasOwn(levels,difficulty)), '请选择有效难度')
    for (const flag of ['skip','direct']) check(body[flag]===undefined || typeof body[flag]==='boolean')
    const view = await snapshot(s)
    if (body.focus !== undefined) check(body.direct && view.profiles[code].reviewPlans.some(r=>r.weakness===body.focus),
      '该复习安排已更新，请刷新',409)
    if (body.skip && s.active && code===s.skill) {
      const {q} = s.active
      s.omitted.unshift({skill:q.skill,qid:q.id,fingerprint:footprint(q)})
      s.drafts.delete(draftKey(s))
    }
    s.focus = body.focus ?? (code===s.skill && body.direct===undefined ? s.focus : '')
    s.direct = body.direct ?? (code===s.skill && s.direct)
    s.skill = code
    s.difficulty = difficulty
    s.active = null
    if (body.skip) s.exhausted.delete(draftKey(s))
    await saveWorkspace(s)
    return { ok: true, exercise: await exercise(s, view) }
  }
  const hintId = path.match(/^\/exercises\/([\w-]+)\/hint$/)?.[1]
  if (method === 'POST' && hintId) {
    check(s.active?.id === hintId, '当前题目不存在或已提交', 404)
    check(body.reveal === undefined || typeof body.reveal === 'boolean', '请确认是否需要直接解析')
    s.active.hinted = true
    s.hints.add(s.active.q.id)
    if (body.reveal) s.reveals.add(s.active.q.id)
    await saveWorkspace(s)
    if (body.reveal) {
      const { explanation } = s.active.q
      return { hint: explanation, explanation, revealed: true }
    }
    return { hint: s.active.q.hint }
  }
  const bookQuestion=route==='POST /teacher-questions'&&['planning','memory'].includes(body.role)&&
    /教材|课本/.test(text(body.question,500))&&/进度|学习记录|练习了|学到|练了|薄弱|复习|错题|做了/.test(body.question)
  const view = await snapshot(s,'read',undefined,bookQuestion)
  if (bookQuestion)return {answer:view.bookReply,refs:[],version:view.version,bookAdvice:true}
  if (route === 'PATCH /preferences') {
    const prefs = { ...view.settings }
    if (body.name !== undefined) prefs.name = text(body.name, 32)
    if (body.goal !== undefined) prefs.goal = text(body.goal, 160)
    if (body.minutes !== undefined) prefs.minutes = minutes(body.minutes)
    if (body.style !== undefined) prefs.style = text(body.style, 32)
    const {name, ...fields} = prefs
    await s.memory.put({ id: 'preferences', kind: 'preferences', ...fields, ...(s.mode === 'local' && {name}) })
    s.name = name
    s.budget = undefined
    await saveWorkspace(s)
    await snapshot(s, 'settings')
  } else if (route === 'GET /profile') {
    return { profiles: view.profiles, version: view.version }
  } else if (route === 'GET /memories') {
    return { records: view.records, version: view.version }
  } else if (route === 'POST /plans') {
    s.budget = minutes(body.minutes)
    if (s.active) s.active.practice = practiceTask(s, view, s.active.q.skill)
    return { tasks: tasks(s, view), version: view.version }
  } else if (method === 'PATCH' && /^\/tasks\/[\w-]+$/.test(path)) {
    const task = tasks(s, view).find(t => String(t.id) === path.split('/')[2])
    check(task, '任务已更新，请刷新', 404)
    check(typeof body.done === 'boolean')
    const k = s.skill + ':' + task.title
    if (body.done) s.progress.add(k)
    else s.progress.delete(k)
    await saveWorkspace(s)
  } else if (route === 'POST /teacher-questions') {
    const { role } = body
    check(roles.includes(role), '请选择一位教师')
    // The visible question may be an application of the skill that generated the plan.
    const subjectTeacher = role === 'math' || role === 'english'
    const topic = subjectTeacher ? skill(body.skill ?? s.skill) : s.skill
    const isMath = ['power','tangent'].includes(topic)
    const code = role === 'english' && isMath ? 'vocab' : role === 'math' && !isMath ? 'power' : topic
    const p = view.profiles[code]
    const answer = await explain(role, text(body.question, 500), p, s.budget ?? view.settings.minutes)
    return { answer, refs: references(p), version: view.version }
  } else if (route === 'POST /demo/comparisons') {
    const code = skill(body.skill ?? s.skill)
    const empty = createMemory({ mode: 'empty', studentId: id() })
    for (const r of view.records) await empty.put(r)
    const blank = await empty.list()
    return { withMemory: await compare(view.records, code, view.profiles[code],code===s.skill?s.active?.q:null),
      withoutMemory: await compare(blank, code, assess(blank, code)) }
  } else if (route === 'POST /deletion-requests' || /^\/memories\/[\w-]+$/.test(path)) {
    const deleting = route === 'POST /deletion-requests'
    const target = deleting ? body.id : path.split('/')[2]
    const r = view.records.find(row => row.id === target)
    check(r, '未找到这条学习记录', 404)
    if (method === 'GET') return { record: r, version: view.version }
    check(deleting || method === 'PATCH', '接口不存在', 404)
    let pending = false
    if (deleting) {
      pending = !!(await s.memory.remove(r.id))?.pending
      s.hints.delete(r.qid)
      s.reveals.delete(r.qid)
      for (const progress of s.progress) {
        if (progress.startsWith(r.skill + ':')) s.progress.delete(progress)
      }
      await saveWorkspace(s)
    } else {
      const fields = ['hinted','disabled','review'].filter(k => Object.hasOwn(body, k))
      check(fields.length && fields.every(k => typeof body[k] === 'boolean'), '请选择要更正的字段')
      const changes = Object.fromEntries(fields.map(k => [k,body[k]]))
      await s.memory.put({ ...r, ...changes })
    }
    for (const [k, v] of s.submissions) {
      if (v.result.attemptId === target) {
        s.jobs.delete(v.result.jobId)
        s.submissions.delete(k)
      }
    }
    const restored = (r.review && body.review === false) || (r.hinted && body.hinted === false)
    const confirmed = !deleting && restored && !(body.review ?? r.review) &&
      r.correct && !(body.hinted ?? r.hinted) && !(body.disabled ?? r.disabled)
    await snapshot(s, confirmed ? 'correct' : 'revision', r.skill)
    await saveWorkspace(s)
    if (deleting) return { pending }
  } else check(false, '接口不存在', 404)
  return { ok: true }
}
