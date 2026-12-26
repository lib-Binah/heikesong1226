import { DAY, labels } from './profile.mjs'

const superscript = n => String(n).split('').map(digit => '⁰¹²³⁴⁵⁶⁷⁸⁹'[digit]).join('')
const term = (a, n) => (a === 1 ? '' : a) + 'x' + (n === 1 ? '' : superscript(n))

// Keep coefficients and exponents explicit so each distractor represents one identifiable step.
function power(index) {
  const examples = [
    [1, 3, 0, 2, 1], [1, 4, 0, 2, 3], [1, 2, 0, 2, 0], [3, 4, 0, 2, 2],
    [2, 5, -1, 2, 0], [4, 3, 2, 2, 2],
  ]
  const [a, n, b, m, answer] = examples[index - 1] ??
    [4 + Math.floor(index / 5), 3 + index % 5, index % 2 ? -3 : 2, 2, index % 4]
  const sum = (c, k, d, j) => term(c, k) + (d ? (d > 0 ? ' + ' : ' − ') + term(Math.abs(d), j) : '')
  const formula = sum(a, n, b, m)
  const result = sum(a * n, n - 1, b * m, m - 1)
  const options = [
    sum(a * n, n, b * m, m),
    sum(a, n - 1, b, m - 1),
    b ? sum(a * n, n - 1, -b * m, m - 1) : n === 2 ? '2' : term(a * (n - 1), n - 1),
  ]
  options.splice(answer, 0, result)
  const step = (c, k) => term(c, k) + ' 的导数是 ' + c + ' × ' + k + ' × ' + term(1, k - 1) + '。'
  return {
    prompt: '求下列函数对 x 的导数。', formula, options, answer, variant: !!b,
    hint: b ? '分开处理两项。把每一项原来的指数乘到系数上，再将指数减 1，保留原来的加减号。'
      : '先将指数乘到系数上，再将指数减 1。',
    explanation: step(a, n) + (b ? step(Math.abs(b), m) + '保留原来的加减号，' : '') + '结果为 ' + result + '。',
  }
}

function tangent(index) {
  const a = 1 + Math.floor((index - 1) / 6)
  const n = index % 2 ? 3 : 2
  const x = 2 + (index - 1) % 3
  const b = index % 2 ? -1 : 3
  const leading = a * n * x ** (n - 1)
  const result = leading + b
  const options = [leading, leading - b, result + (b < 0 ? -1 : 1)]
  const answer = (index + 1) % 4
  options.splice(answer, 0, result)
  return {
    prompt: '这条曲线在 x = ' + x + ' 处的切线斜率是多少？',
    formula: 'y = ' + term(a, n) + (b < 0 ? ' − x' : ' + 3x'),
    options: options.map(String), answer, variant: index >= 3,
    hint: '切线斜率等于该点的导数值。先求导，再代入横坐标。',
    explanation: '先求导得到 y′ = ' + term(a * n, n - 1) + (b < 0 ? ' − 1' : ' + 3') +
      '。代入 x = ' + x + '，斜率为 ' + leading + (b < 0 ? ' − 1' : ' + 3') + ' = ' + result + '。',
  }
}

const vocabulary = [
  ['however', 'The room looked empty. However, a cat was sleeping under the desk.',
    ['因此', '然而', '例如', '同时'], 1, '前面说房间看起来是空的，后面却有一只猫。however 引出转折。'],
  ['address', 'The committee met to address the shortage of study rooms.',
    ['寄信', '演说', '地址', '处理'], 3, 'address 后面跟的是 shortage（短缺）这个问题，意思是着手处理。'],
  ['light', 'My old suitcase weighed six kilos, but the new one is light enough to lift with one hand.',
    ['轻的', '浅色的', '明亮的', '清淡的'], 0, 'six kilos 和 lift with one hand 都在说重量，因此 light 表示轻。'],
  ['reserve', 'All the seats fill up fast, so reserve yours before Friday.',
    ['保密', '克制', '预订', '储备金'], 2, 'yours 指座位，座位很快就满了，所以要提前预订。'],
  ['still', 'Everyone had gone home, but Mei was still working in the lab.',
    ['静止的', '仍然', '因此', '已经停止'], 1, 'but 引出与别人离开相反的情况，梅还在工作。'],
  ['fine', 'Return the books by Monday or you will have to pay a fine.',
    ['费用减免', '精细的', '晴朗的', '罚款'], 3, 'pay a fine 发生在逾期还书之后，指缴纳罚款。'],
  ['run', 'Two volunteers run the campus café, ordering supplies and training staff.',
    ['经营', '奔跑', '流淌', '延伸'], 0, '订购原料和培训员工都属于经营咖啡馆的工作。'],
  ['break', 'After two hours of practice, we took a short break to stretch.',
    ['损坏', '突破', '休息', '中断关系'], 2, '练习后伸展身体，take a break 在这里表示短暂休息。'],
  ['novel', 'This novel way to store rainwater has never been tried in our city.',
    ['小说', '新颖的', '昂贵的', '传统的'], 1, 'novel 修饰 way，且此方法从未试过，表示新颖。'],
  ['charge', 'The museum does not charge students for admission, so they can enter for free.',
    ['充电', '指控', '收费', '负责'], 2, 'for free 对应不收取入场费，charge 在这里指收费。'],
  ['match', 'The paint sample looked blue, but it did not match the color of the door.',
    ['比赛', '火柴', '安排对战', '与……相配'], 3, '前后都谈颜色，因此 match 指颜色一致或相配。'],
  ['issue', 'The office will issue new student cards to first-year students on Monday.',
    ['发放', '争论', '问题', '一期杂志'], 0, 'will 后要用动词，宾语为新学生证，因此 issue 表示发放。'],
]

const passages = [
  ['The old library was quiet, and students loved its wooden desks. However, most groups had nowhere to discuss projects. The library has now turned two unused offices into meeting rooms.',
    ['学生喜欢木质书桌', '图书馆取消了安静区', '图书馆增设讨论室来满足小组需求', '学生不愿在图书馆学习'], 2,
    '首句是背景。However 后提出缺少讨论空间的问题，末句给出改造方案。'],
  ['The campus garden produces only a few baskets of vegetables each year. Yet students use it every week to test soil and track insects. Its greatest harvest is what they learn.',
    ['校园菜园的主要价值在于实践学习', '菜园产量逐年提高', '昆虫导致了蔬菜减产', '学生计划扩大菜园'], 0,
    'Yet 后强调学习活动。最后一句的 harvest 指收获的知识。'],
  ['A longer bus route might sound less convenient. But the new loop stops at every dorm, and students no longer have to change buses. For many, the trip to class is now shorter.',
    ['所有公交线路都应缩短', '学生更喜欢步行', '宿舍搬到了教室旁边', '新路线虽长，却节省了许多学生的通勤时间'], 3,
    '线路长度和个人通勤时间不同。覆盖宿舍、免换乘解释了时间缩短的原因。'],
  ['Arun used to copy pages of notes before exams. This term he wrote a question beside each key idea and tried to answer it from memory. He found gaps that rereading had never revealed.',
    ['抄写笔记能发现所有遗漏', '主动提问帮助 Arun 发现知识缺口', '考试应减少简答题', 'Arun 不再做笔记'], 1,
    '前后两种复习方法形成对照，末句表明主动回忆的作用。'],
  ['At first, few students borrowed tools from the new workshop. Staff then posted short videos showing how to use each tool. Within a month, nearly every tool was booked.',
    ['教学视频帮助学生开始使用工具', '新工具比旧工具贵', '学生想购买工具', '工作室停止了借用服务'], 0,
    '关注视频发布前后的借用变化，其他选项缺乏原文支持。'],
  ['When the dining hall switched to smaller plates, students could still come back for more. They served themselves less at first, however, and the amount of leftover food fell.',
    ['食堂开始限制续餐', '学生不喜欢新盘子', '小盘子帮助减少食物浪费', '食堂提高了餐费'], 2,
    '首句说明可以续餐，后一句把初次取餐量与剩余食物的变化联系起来。'],
  ['Jia spends ten minutes every evening recording her English speech. She listens for one unclear sound and tries again. After a month, her classmates noticed how much easier she was to understand.',
    ['每天练习至少要一小时', '同学替 Jia 录音', 'Jia 打算放弃英语', '短时、有针对性的练习改善了发音'], 3,
    '每天录音、找出一个发音问题并重试，是一个月后进步的关键。'],
  ['The student newspaper once reported only on events after they happened. Now it also publishes a weekly calendar. Clubs say the calendar helps more students find their events in time.',
    ['校报停止报道活动', '每周日历让学生能及时了解活动', '社团数量减少', '校报改为每年发行一次'], 1,
    'also 表示新增功能，结尾指出日历帮助学生提前获知活动。'],
  ['Fewer people visited the museum on rainy days. The staff began offering virtual tours during storms. Visitors from distant towns soon joined too, even in sunny weather.',
    ['线上参观扩大了博物馆的受众', '暴雨迫使博物馆关闭', '访客只来自本地', '博物馆的门票涨价了'], 0,
    '线上参观最初应对雨天，后来也吸引了远方的访客。'],
  ['Students first asked for more parking spaces. A survey, however, showed that many would cycle if there were safe places to leave their bikes. The college decided to install secure bike racks.',
    ['学校将扩建停车场', '学生都不想骑车', '调查促使学校增设安全的自行车停放设施', '学校停止了交通调查'], 2,
    'however 后给出调查发现，末句说明学校据此作出的决定。'],
]

function english(skill, index) {
  if (skill === 'vocab') {
    const [word, passage, options, answer, explanation] = vocabulary[index - 1]
    const clue = [1,3,5,8].includes(index) ? '忽略了上下文的对比或转折'
      : [2,6,7,12].includes(index) ? '没有结合词性判断熟词生义' : '忽略了搭配和限定信息'
    return {
      prompt: '文中的 “' + word + '” 最接近哪个意思？', passage, options: [...options], answer,
      clue, errors: options.map((_,i)=>i===answer?'':clue),
      hint: '先判断这个词在句中的作用，再把各选项代回原句，检查上下文是否连贯。',
      explanation, variant: index >= 3,
    }
  }
  const [passage, options, answer, explanation] = passages[index - 1]
  const clue = [1,2,4,6,10].includes(index) ? '把背景或局部细节当作主旨' : '忽略了变化及其原因'
  return {
    prompt: '哪一项最能概括这段文字的主旨？', passage, options: [...options], answer,
    clue, errors: options.map((_,i)=>i===answer?'':clue),
    hint: '找出作者强调的变化或结论，排除只复述一个细节的选项。',
    explanation, variant: index >= 3,
  }
}

export const bankSize = {vocab: vocabulary.length, reading: passages.length}

export function makeQuestion(skill, index) {
  const item = skill === 'power' ? power(index) : skill === 'tangent' ? tangent(index) : english(skill, index)
  return {
    id: skill + '-' + index, skill, label: labels[skill], formula: '', type: '单选题',
    difficulty: item.variant ? '进阶' : '基础', ...item,
  }
}

export function nextQuestion(records, skill, profile, exclude = []) {
  if (!Object.hasOwn(labels, skill)) throw new RangeError('未知知识点')
  const advance = skill === 'power' && profile?.status === '已掌握'
  const target = advance ? 'tangent' : skill
  // A retired attempt cannot affect the score. Its question is still familiar to the student.
  const used = new Set(records.filter(row => row.skill === target && !row.deleted).map(row => row.qid))
  const skipped = new Set(exclude)
  const limit = bankSize[target] ?? Infinity
  // Once the student has two independent successes, use a transfer item instead of another drill.
  const needsVariant = !advance && profile?.recentCorrect >= 2 && !profile.variantCorrect
  let index = needsVariant ? (target === 'power' ? 5 : 3) : 1
  while (index <= limit && (used.has(target + '-' + index) || skipped.has(target + '-' + index))) index++
  const exhausted = index > limit
  if (exhausted) {
    // Prefer a skipped but never attempted item. If needed, explicitly mark a review of an existing question.
    const indices = Array.from({ length: limit }, (_, i) => i + 1)
    index = indices.find(i => !used.has(target + '-' + i)) ?? indices.find(i => !skipped.has(target + '-' + i)) ?? 1
  }
  const item = makeQuestion(target, index)
  const review = used.has(item.id)
  const reason = review ? '本组暂无新题。可以复习旧题，同题重试不重复计分。'
    : advance ? '幂函数求导已掌握，试试把导数用在切线斜率上。'
    : profile?.reason || '先用一道题了解目前的水平。'
  return { ...item, reason, review }
}

function errorFor(item, choice) {
  if (item.errors?.[choice]) return item.errors[choice]
  if (item.skill === 'power') {
    const offset = choice > item.answer ? choice - 1 : choice
    const third = item.variant ? '可能改变了原来的加减号' :
      item.formula === 'x²' ? '可能漏写了变量 x' : '可能用减一后的指数乘了系数'
    return ['指数未减一', '系数未乘原指数', third][offset]
  }
  if (item.skill === 'tangent') return '可能遗漏了一次项的导数或代入有误'
  if (item.skill === 'reading') return '可能混淆了局部细节与全文主旨'
  return '可能忽略了上下文对词义的限定'
}

export function grade(question, choice, hinted = false) {
  if (!Number.isInteger(choice) || choice < 0 || choice >= question.options.length) {
    return { correct: null, review: true, independent: false, answer: null, error: '', explanation: '请选择一个有效选项。' }
  }
  const correct = choice === question.answer
  return {
    correct, answer: question.answer, error: correct ? '' : errorFor(question, choice),
    explanation: question.explanation, independent: !hinted && !question.review,
  }
}

export function seed(now = Date.now()) {
  const dayStart = Math.floor((now + 8 * 3_600_000) / DAY) * DAY - 8 * 3_600_000
  return [1, 2, 3, 4].map(index => {
    const question = makeQuestion('power', index)
    const choice = index <= 2 ? 0 : question.answer
    const { correct, error } = grade(question, choice)
    return {
      id: 'E' + index, skill: 'power', qid: question.id, prompt: '求导 ' + question.formula,
      formula: question.formula,
      choice, answer: question.answer, correct, error, hinted: false, variant: false,
      at: dayStart - (index <= 2 ? 60 : 1) * DAY + 19 * 3_600_000 + index * 60_000,
      seed: true, disabled: false, review: false,
    }
  })
}
