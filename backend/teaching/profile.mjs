export const labels = Object.freeze({
  power: '幂函数求导',
  tangent: '切线斜率',
  vocab: '语境词义',
  reading: '短文主旨',
})

export const DAY = 86_400_000
const beijingDay = time => Math.floor((Number(time) + 8 * 3_600_000) / DAY)

function exclusion(row, seen, now, age) {
  if (row.disabled) return '已停止引用'
  if (row.review || typeof row.correct !== 'boolean') return '等待复核'
  if (!row.qid || !Number.isFinite(row.at) || row.at > now) return '题号或时间待核对'
  if (seen) return '同题重试'
  if (row.hinted || row.revealed) return '已看提示或答案'
  if (age >= 90) return '已满 90 天'
  return ''
}

function describe(profile, mayPromote) {
  const { score, recentCorrect, recentWrong, days, variantCorrect, label } = profile
  if (score === null) return ['待诊断', '还没有可计分的独立作答。先试一道关于' + label + '的题目。']
  if (!recentCorrect && !recentWrong) {
    return ['待复测', '近 7 天没有独立作答。先用一道新题确认现在的水平。']
  }
  if (score >= 0.8 && recentCorrect >= 3 && days >= 2 && variantCorrect) {
    if (!mayPromote) return ['待验证', '已有记录满足分数条件，还需独立做对一道新题确认。']
    return ['已掌握', '近 7 天在 ' + days + ' 天里独立答对 ' + recentCorrect + ' 题，包含变式，可以尝试应用题了。']
  }
  if (score < 0.6 && recentWrong >= 2) {
    return ['建议巩固', '近 7 天有 ' + recentWrong + ' 道题需要回看。先看关键步骤，再换题练习。']
  }
  if (score >= 0.8 && recentCorrect >= 2 && !recentWrong && days === 1) {
    const age = profile.details.find(row => row.counted).age
    const when = age === 0 ? '今天' : age === 1 ? '昨天' : age + ' 天前'
    const task = variantCorrect ? '换道新题' : '做一道变式'
    return ['待验证', when + '独立答对 ' + recentCorrect + ' 题。' +
      (age === 0 ? '换一天' : '今天') + '再' + task + '，确认能否稳定掌握。']
  }
  const gaps = []
  if (recentCorrect < 3) gaps.push('独立答对 ' + (3 - recentCorrect) + ' 道新题')
  if (days < 2) gaps.push('跨两天答对')
  if (!variantCorrect) gaps.push('答对变式')
  if (score < 0.8) gaps.push('加权正确率达到 80%')
  return ['待验证', '近 7 天独立答对 ' + recentCorrect + ' 题，还需' + gaps.join('、') + '。']
}

// The caller supplies a single student's records. Corrections use the latest revision of the same id.
export function assess(records, skill, now = Date.now(), previous = null, trigger = 'read') {
  if (!Object.hasOwn(labels, skill)) throw new RangeError('未知知识点')
  const latest = new Map(records.filter(row => row.skill === skill).map(row => [row.id, row]))
  const seen = new Set()
  const ordered = [...latest.values()].filter(row => !row.deleted).sort((a, b) => a.at - b.at)
  // The first attempt consumes the question even when hinted, so a retry cannot become independent.
  const details = ordered.map(row => {
    const age = beijingDay(now) - beijingDay(row.at)
    const excluded = exclusion(row, seen.has(row.qid), now, age)
    if (row.qid && row.at <= now) seen.add(row.qid)
    // The eight-item scoring window is independent of the review schedule.
    return { ...row, age, excluded, independent: !excluded, counted: false, weight: 0 }
  }).reverse()

  let totalWeight = 0
  let correctWeight = 0
  let count = 0
  const dates = new Set()
  let recentCorrect = 0
  let recentWrong = 0
  let variantCorrect = false
  for (const row of details) {
    if (row.excluded) continue
    if (count >= 8) {
      row.excluded = '仅取最近 8 道有效题'
      continue
    }
    count++
    row.counted = true
    row.weight = row.age < 7 ? 1 : row.age < 30 ? 0.5 : 0.25
    totalWeight += row.weight
    if (row.correct) correctWeight += row.weight
    if (row.age >= 7) continue
    if (row.correct) {
      recentCorrect++
      dates.add(row.age)
      if (row.variant) variantCorrect = true
    } else {
      recentWrong++
    }
  }
  const score = count ? correctWeight / totalWeight : null
  const profile = {
    skill, label: labels[skill], score, recentCorrect, recentWrong, days: dates.size,
    variantCorrect, totalWeight, correctWeight, count, details,
  }
  const wasMastered = previous?.status === '已掌握' && (!previous.skill || previous.skill === skill)
  // A score can cross 80% simply because an old error lost weight or was withdrawn.
  const freshCorrect = trigger === 'correct' && details[0]?.counted && details[0].correct
  const [status, reason] = describe(profile, wasMastered || freshCorrect)
  return { ...profile, status, reason }
}
