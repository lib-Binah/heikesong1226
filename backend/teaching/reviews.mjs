import {DAY, labels} from './profile.mjs'
import {tangentTarget} from './math.mjs'

const intervals = [1, 3, 7, 14]
export const dayOf = time => Math.floor((time + 8 * 3600000) / DAY)

// Replaying verified attempts makes edits, revocations and deletion reversible.
// An early success is practice, not evidence of retention at the scheduled time.
export function reviewsFor(profile, now = Date.now()) {
  const active = new Map()
  const today = dayOf(now)
  for (const row of [...profile.details].reverse()) {
    if (row.seed || !row.independent) continue
    const day = dayOf(row.at)
    // Older records had no focus. Only infer it if there is no ambiguity.
    const target = row.focus === undefined && active.size === 1 ? active.keys().next().value : row.focus
    const review = active.get(target)
    if (!row.correct) {
      const weakness = row.error || labels[profile.skill]
      active.set(weakness, {skill:profile.skill, weakness, stage:0,
        due:day+intervals[0], lastErrorDay:day, lastErrorAt:row.at})
    } else if (review && day >= review.due) {
      review.stage++
      if (review.stage === intervals.length) active.delete(target)
      else review.due = day + intervals[review.stage]
    }
  }
  return [...active.values()].sort((a,b)=>a.due-b.due || b.lastErrorAt-a.lastErrorAt)
    .map(review=>({...review, interval:intervals[review.stage], dueAt:review.due*DAY - 8*3600000,
      daysUntil:review.due - today}))
}

export function reviewFor(profile, now = Date.now()) {
  return reviewsFor(profile, now)[0] ?? null
}

export function assignment(view, skill, difficulty = 'auto', direct = false, focus = '') {
  const selected = view.profiles[skill]
  const advance = !direct && skill === 'power' && selected.status === '已掌握' &&
    !(selected.reviewPlan?.daysUntil <= 0) && selected.details.find(row=>row.counted)?.correct !== false
  const target = advance ? 'tangent' : skill
  const p = view.profiles[target]
  const last = p.details.find(row => row.counted)
  const requested = p.reviewPlans?.find(r=>r.weakness===focus)
  const recent = !last?.correct && p.reviewPlans?.find(r=>r.weakness===last?.error)
  const review = requested || (p.reviewPlan?.daysUntil <= 0 && p.reviewPlan) || recent || p.reviewPlan
  const due = review && review.daysUntil <= 0
  const error = (due || requested || last?.correct === false) && review ? review.weakness : ''
  const level = difficulty !== 'auto' ? difficulty
    : target==='tangent' && tangentTarget(error) ? 'advanced'
    : error ? (p.recentWrong >= 2 ? 'basic' : 'advanced')
    : p.status === '已掌握' ? 'challenge' : p.recentCorrect >= 2 ? 'advanced' : 'basic'
  const reason = due ? '间隔复习 · ' + review.weakness
    : error ? '针对上次错因「' + error + '」安排新题。'
    : advance ? '幂函数求导已掌握，试试切线斜率。' : p.reason
  return {skill: target, level, error, reason, due: !!due, automatic: difficulty === 'auto'}
}
