export { assess } from './profile.mjs'
export { seed, nextQuestion, grade } from './questions.mjs'

const skills = {
  power: {
    tip: '先将指数乘到系数上，再将指数减 1。多项式要逐项求导，保留加减号。',
    focus: '检查系数和指数', variant: '分别求出多项式每一项的导数', challenge: '练习切线斜率',
  },
  tangent: {
    tip: '切线斜率是导数在该点的值。先求导，再代入横坐标。',
    focus: '检查求导与代入两步', variant: '换一个横坐标计算切线斜率', challenge: '练习不同曲线上的切线斜率',
  },
  vocab: {
    tip: '先看词性，再试着用选项替换原词，看看前后两句的意思是否连贯。',
    focus: '圈出限定词义的线索', variant: '在新语境中辨别熟词的不同意思', challenge: '用上下文辨别一词多义',
  },
  reading: {
    tip: '先分清背景和作者的观点。遇到 however 或 yet，留意转折后强调的内容，再对照全文。',
    focus: '分清背景、细节和作者主张', variant: '给新短文选一句最恰当的概括', challenge: '比较短文中的论据和结论',
  },
}

export function plan(profile, minutes = 15) {
  const { skill, status, label } = profile
  const { focus, variant, challenge } = skills[skill]
  const budget = Number.isFinite(Number(minutes)) ? Math.max(0, Math.floor(Number(minutes))) : 15
  const prefix = skill + '-' + status + '-'
  if (!budget) return []
  if (budget < 5) return [{ id: prefix + 'review', title: '回看' + label + '的例题解析', minutes: budget }]
  const titles = {
    待诊断: ['试做一道关于' + label + '的题目', '对照解析，' + focus],
    待复测: ['独立完成一道' + label + '复测题', '对照结果，' + focus],
    已掌握: [challenge, '复盘解题步骤，' + focus],
    建议巩固: ['跟着示例，' + focus, '独立完成一道同类新题'],
    待验证: [profile.recentCorrect >= 2 && !profile.variantCorrect ? variant : '独立再做一道' + label + '题', '结合解析，' + focus],
  }[status]
  if (profile.reviewPlan?.daysUntil <= 0) {
    titles[status==='建议巩固'?1:0] = '间隔复习 · ' + label
  }
  const first = status === '已掌握' ? Math.max(5, Math.round(budget * 2 / 3)) : 5
  return titles.map((title, index) => ({
    id: prefix + index, title, minutes: index ? budget - first : first,
  })).filter(task => task.minutes > 0)
}

function nextStep(profile) {
  const { status, label, skill, recentCorrect, variantCorrect, days } = profile
  const { variant, focus, challenge } = skills[skill]
  if (profile.reviewPlan?.daysUntil <= 0) return '今天复习' + label + '，重点检查「' + profile.reviewPlan.weakness + '」。'
  if (status === '已掌握') return '可以跳过' + label + '的基础练习，接下来' + challenge + '。'
  if (status === '待诊断') return '先独立做一道' + label + '诊断题。'
  if (status === '待复测') return '先用一道' + label + '新题复测。'
  if (status === '建议巩固') return '建议先' + focus + '，再做一道同类新题。'
  if (recentCorrect >= 2 && !variantCorrect) return '下一题请' + variant + '。'
  if (recentCorrect >= 3 && days < 2) return '换一天再独立做一道新题，看看是否仍能做对。'
  return '下一题继续练习' + label + '，做完再看解析。'
}

function evidenceSummary(profile) {
  const { score, count, details = [] } = profile
  if (score == null) return '还没有可计分的作答。'
  const earlierErrors = details.filter(row => row.counted && !row.correct && row.weight < 1).length
  const percent = Math.round(score * 1000) / 10
  return '本次采用 ' + count + ' 道独立作答，加权正确率为 ' + percent + '%。' +
    (earlierErrors ? '其中 ' + earlierErrors + ' 道旧错题已降权。' : '')
}

export function teacherReply(role, question, profile, minutes = 15) {
  const { skill, label, reason, status, details = [] } = profile
  const math = skill === 'power' || skill === 'tangent'
  if (role === 'english' && math) return '请切换到语境词义或短文主旨，我会根据英语练习为你分析。'
  if (role === 'math' && !math) return '请切换到幂函数求导或切线斜率，我会根据数学练习为你分析。'
  const text = String(question ?? '')
  const requested = Number(text.match(/(?<![\d.])(\d{1,3})\s*分钟/)?.[1])
  const budget = requested >= 1 && requested <= 240 ? requested : minutes
  const schedule = plan(profile, budget).map(task => task.minutes + ' 分钟' + task.title).join('，')
  const planText = schedule ? schedule + '。' : '本次没有安排学习时间。'
  const next = nextStep(profile)
  const requestPlan = /计划|安排|多久|分钟|时间/.test(text)
  // A question about a hint's effect on evidence is distinct from asking for help solving a problem.
  if (/掌握(了|吗|没|程度|情况)|算掌握|计入|计分|算分|看(过|了)提示|更正|改成|改为|提示.*(算|影响|记录)/.test(text)) {
    const visible = details.filter(row => !row.disabled && !row.deleted)
    const last = visible[0]
    const hintInfo = last?.hinted ? '上一题标记为看过提示，保留学习记录，但不计入独立作答。'
      : /提示/.test(text) ? '看过提示的题不计入独立作答。' +
        (last ? '目前上一题没有标记为看过提示。' : '') : ''
    const manage = /怎么更正|如何更正|怎么改|如何改/.test(text)
      ? '在学习记忆中打开对应记录，选择更正作答条件。' : ''
    return label + '目前为「' + status + '」。' + hintInfo + evidenceSummary(profile) + reason +
      manage + (requestPlan ? planText : '')
  }
  if (role === 'english' && /上下文|语境|转折|however/i.test(text)) {
    return '先找前后两句的反差。例如 “The street looked quiet, yet the café was packed.” 街道看起来很安静，咖啡馆里却挤满了人。看出转折后，试着把四个选项逐个放回原句，看看哪一个最贴合两句的关系。' +
      (skill === 'reading' ? '概括主旨时，要把转折后的重点和全文放在一起看。' : '把推测的词义代回两句，检查逻辑是否连贯。')
  }
  if (role === 'planning') {
    const review = profile.reviewPlan
    const reminder = review ? (review.daysUntil<=0?'今天':review.daysUntil+' 天后')+'复习「'+review.weakness+'」。' : ''
    return label + '目前' + status + '。' + reason + reminder + planText
  }
  if (role === 'grading') {
    const last = details.find(row => !row.disabled && !row.deleted)
    if (!last) return '还没有可批改的作答。先选一项提交，我会说明答案和关键步骤。'
    if (last.review || typeof last.correct !== 'boolean') return '最近一题正在等待复核，暂不计分。'
    const result = last.correct ? '最近一题答对了。' : '最近一题需要再看一下。' + (last.error ? '请核对「' + last.error + '」这个可能的原因。' : '')
    return result + (last.hinted ? '提交前看过提示，这次练习不计入独立作答。' : '') + skills[skill].tip
  }
  if (role === 'memory') {
    const manage = /删|更正|停用|忘记|修改|提示/.test(text)
    return evidenceSummary(profile) + reason + (manage
      ? '可在记忆管理中更正、停用或申请删除，操作后会按剩余证据重新判断。'
      : next)
  }
  if (role === 'practice') return reason + (requestPlan ? planText : next)

  if (/我(已经|早就)?会了|复测|重新测/.test(text)) return '可以先做一道新题复测。请独立完成，我会按新的作答重新判断。'
  if (/怎么(做|算|求|判断)|讲解|方法|思路|提示|技巧/.test(text)) return skills[skill].tip
  const mistake = details.find(row => row.counted && !row.correct && row.error)
  const context = !mistake ? '' : mistake.weight < 1
    ? '以前出现过「' + mistake.error + '」，这条旧记录的权重已经降低。'
    : '最近要留意「' + mistake.error + '」这一步。'
  return context + reason + (requestPlan ? planText : next)
}
