import test from 'node:test'
import assert from 'node:assert/strict'
import { assess, seed, nextQuestion, grade, plan, teacherReply } from './index.mjs'

const DAY = 86_400_000
const D = Date.parse('2026-12-21T00:05:00+08:00')
const history = seed(D)
const before = assess(history, 'power', D)
const e5 = nextQuestion(history, 'power', before)
const attempt = {
  id: 'E5', qid: e5.id, skill: e5.skill, variant: e5.variant, at: D,
  hinted: false, ...grade(e5, 0),
}
const records = [...history, attempt]
const mastered = assess(records, 'power', D, before, 'correct')

test('更正提示后询问掌握情况，按真实证据回应，不误触解题提示', () => {
  const changed = assess([...history, { ...attempt, hinted: true }], 'power', D, mastered, 'revision')
  const text = '我刚才把上一题改成了看过提示，现在还算掌握了吗？'
  for (const role of ['math', 'practice', 'memory', 'planning', 'grading']) {
    const reply = teacherReply(role, text, changed)
    assert.match(reply, /待验证/)
    assert.match(reply, /看过提示.*不计入独立作答/)
    assert.match(reply, /80%/)
    assert.doesNotMatch(reply, /指数乘到/)
  }
  assert.match(teacherReply('math', text, mastered), /已掌握.*没有标记/)
  assert.match(teacherReply('math', '给我一个提示', before), /指数乘到/)
})

test('英语快捷提问通过前后句反差说明转折', () => {
  for (const skill of ['vocab', 'reading']) {
    const answer = teacherReply('english', '如何理解上下文？', assess([], skill, D))
    assert.match(answer, /反差.*yet.*转折/)
    assert.doesNotMatch(answer, /然而|选项 B|[Hh]owever/)
  }
})

test('A03 · 旧证据保留，E5 独立答对后切换到切线应用', () => {
  assert.equal(before.score, 0.8)
  assert.equal(before.days, 1)
  assert.equal(before.status, '待验证')
  assert.deepEqual(before.details.map(row => row.weight), [1, 1, 0.25, 0.25])
  assert.equal(e5.formula, '2x⁵ − x²')
  assert.equal(e5.options[e5.answer], '10x⁴ − 2x')
  assert.equal(mastered.score, 3 / 3.5)
  assert.equal(mastered.count, 5)
  assert.equal(mastered.status, '已掌握')
  const next = nextQuestion(records, 'power', mastered)
  assert.equal(next.skill, 'tangent')
  assert.equal(next.options[next.answer], '11')
  assert.deepEqual(plan(mastered, 15).map(task => task.minutes), [10, 5])
  assert.match(plan(mastered, 15)[0].title, /切线斜率/)
  const refreshed = assess([...records, attempt], 'power', D, mastered)
  assert.equal(refreshed.count, 5)
  assert.equal(refreshed.status, '已掌握')
  assert.equal(assess(records, 'tangent', D).status, '待诊断')
})

test('A04 · 错一题不直接判成需要巩固，提示、停用、复核不计分', () => {
  const wrong = { ...attempt, ...grade(e5, 1) }
  const actual = assess([...history, wrong], 'power', D, before)
  assert.equal(actual.score, 2 / 3.5)
  assert.equal(actual.status, '待验证')
  assert.equal(wrong.error, '指数未减一')
  for (const flag of ['hinted', 'disabled', 'review']) {
    const rows = [...records, { ...attempt, [flag]: true }]
    const changed = assess(rows, 'power', D, mastered, 'edit')
    assert.equal(changed.details.length, 5)
    assert.equal(changed.details[0].counted, false)
    assert.equal(changed.details[0].weight, 0)
    assert.ok(changed.details[0].excluded)
    assert.equal(changed.status, '待验证')
    assert.equal(changed.score, 0.8)
    if (flag === 'hinted') assert.equal(nextQuestion(rows, 'power', changed).formula, '4x³ + 2x²')
  }
})

test('A05 · 证据被删除后不再进入详情、计划和教师判断', () => {
  const changed = assess([...history, { ...attempt, deleted: true }], 'power', D, mastered, 'delete')
  assert.equal(changed.score, 0.8)
  assert.equal(changed.status, '待验证')
  assert.equal(changed.details.some(row => row.id === 'E5'), false)
  assert.doesNotMatch(teacherReply('practice', '做什么题', changed), /切线|退步/)
  assert.doesNotMatch(teacherReply('planning', '计划', changed), /切线|退步/)
})

test('A10 · 北京时间自然日分段，过期后回到诊断', () => {
  const at = D - 6 * 60_000
  const row = { ...attempt, at }
  assert.equal(assess([row], 'power', D).details[0].age, 1)
  for (const [age, expected] of [[0, 1], [6, 1], [7, 0.5], [29, 0.5], [30, 0.25], [89, 0.25], [90, 0]]) {
    const profile = assess([row], 'power', at + age * DAY)
    assert.equal(profile.totalWeight, expected)
  }
  assert.equal(assess(records, 'power', D + 7 * DAY, mastered).status, '待复测')
  const empty = assess(records, 'power', D + 90 * DAY, mastered)
  assert.equal(empty.status, '待诊断')
  assert.equal(empty.score, null)
  const old = history.slice(0, 2)
  assert.equal(assess(old, 'power', old[1].at).status, '建议巩固')
})

test('A11 · 过一天或移除旧错题导致分数跨过阈值时不会自动晋级', () => {
  const rows = records.map((row, index) => ({ ...row, at: D - [29, 29, 2, 1, 1][index] * DAY }))
  const dayOne = assess(rows, 'power', D, null, 'correct')
  const nextDay = assess(rows, 'power', D + DAY, dayOne)
  assert.equal(dayOne.score, 0.75)
  assert.equal(nextDay.score, 3 / 3.5)
  assert.equal(nextDay.status, '待验证')
  assert.equal(assess(rows.slice(2), 'power', D, dayOne, 'delete').status, '待验证')
  const fresh = { ...attempt, id: 'E6', qid: 'power-6', at: D + DAY }
  assert.equal(assess([...rows, fresh], 'power', D + DAY, nextDay, 'correct').status, '已掌握')
})

test('A12 · 看过提示后重做同题不计分，无效选项不产生错误记录', () => {
  assert.equal(grade(e5, 0, true).independent, false)
  for (const choice of [undefined, null, -1, 4, 0.4, '0']) {
    const result = grade(e5, choice)
    assert.equal(result.correct, null)
    assert.equal(result.review, true)
    assert.equal(result.answer, null)
  }
  const first = { ...attempt, hinted: true, at: D - 10 }
  const retry = { ...attempt, id: 'retry' }
  const retried = assess([retry, first], 'power', D, before, 'correct')
  assert.equal(retried.count, 0)
  assert.equal(retried.details[0].excluded, '同题重试')
})

test('仅窗口中最近八道不同题计分，不改写输入', () => {
  const rows = Array.from({ length: 10 }, (_, i) => Object.freeze({
    ...attempt, id: 'id-' + i, qid: 'q-' + i, at: D - i * 1000, correct: i < 8,
  }))
  const profile = assess(Object.freeze(rows), 'power', D, null, 'correct')
  assert.equal(profile.score, 1)
  assert.equal(profile.count, 8)
  assert.equal(profile.status, '待验证')
  assert.equal(profile.details.filter(row => !row.counted).length, 2)
})

test('数学变式与英语题库选项唯一且可判分，换题时跳过已出题号', () => {
  for (const [skill, count] of [['power', 40], ['tangent', 40], ['vocab', 12], ['reading', 10]]) {
    const excluded = []
    const profile = assess([], skill, D)
    const prompts = new Set()
    for (let i = 0; i < count; i++) {
      const question = nextQuestion([], skill, profile, excluded)
      assert.ok(!excluded.includes(question.id))
      excluded.push(question.id)
      prompts.add([question.formula, question.passage, question.prompt].join(' '))
      assert.equal(new Set(question.options).size, 4)
      assert.ok(question.options.every(option => typeof option === 'string'))
      assert.equal(question.options.filter((_, i) => grade(question, i).correct).length, 1)
      assert.ok(question.hint && question.explanation)
    }
    assert.equal(prompts.size, count)
    if (skill === 'reading' || skill === 'vocab') {
      const rows = excluded.map(qid => ({ skill, qid }))
      const review = nextQuestion(rows, skill, profile)
      assert.ok(review.review)
      assert.match(review.reason, /暂无新题/)
    }
  }
})

test('六个角色给出范围内的解释，规划师不会超过学习预算', () => {
  for (const role of ['math', 'english', 'practice', 'grading', 'planning', 'memory']) {
    assert.ok(teacherReply(role, '请给我学习计划', mastered, 15))
  }
  const english = assess(history, 'reading', D)
  assert.equal(english.count, 0)
  assert.doesNotMatch(teacherReply('english', '请解释', mastered), /指数|切线/)
  assert.doesNotMatch(teacherReply('math', '请解释', english), /词义|主旨/)
  assert.match(teacherReply('planning', '今天只有 15 分钟', mastered, 60), /10 分钟练习切线斜率，5 分钟复盘/)
  for (const profile of [before, mastered, english]) {
    for (const minutes of [0, 1, 4, 5, 6, 10, 15, 45]) {
      const tasks = plan(profile, minutes)
      assert.equal(tasks.reduce((sum, task) => sum + task.minutes, 0), minutes)
      assert.ok(tasks.every(task => task.minutes > 0))
    }
  }
})

test('词义、阅读均可独立达标，不能互相替代证据', () => {
  const rows = []
  for (const skill of ['reading', 'vocab']) {
    let profile = assess(rows, skill, D)
    assert.equal(profile.score, null)
    for (let i = 0; i < 3; i++) {
      const question = nextQuestion(rows, skill, profile)
      rows.push({
        id: question.id, skill, qid: question.id, at: D - (2 - i) * DAY, variant: question.variant,
        ...grade(question, question.answer),
      })
      profile = assess(rows, skill, D, profile, 'correct')
      assert.equal(profile.count, i + 1)
      assert.equal(profile.status, i === 2 ? '已掌握' : '待验证')
    }
  }
})

test('掌握状态需要不同自然日和变式，三道同类题后优先提供变式', () => {
  const rows = history.slice(0, 3).map((row, i) => ({
    ...row, at: D - i * DAY, correct: true, error: '',
  }))
  const profile = assess(rows, 'power', D, null, 'correct')
  assert.equal(profile.score, 1)
  assert.equal(profile.status, '待验证')
  assert.match(profile.reason, /变式/)
  assert.equal(nextQuestion(rows, 'power', profile).variant, true)
})
