import {randomInt} from 'node:crypto'

// Models propose a polynomial and a task. Only the server renders the problem,
// builds distractors and derives the worked solution from the same checked terms.
export const tasks = {power: ['derive','degree','coefficient'], tangent: ['slope','change','intercept']}
export const tangentTarget = error => /截距/.test(error) ? 'intercept' : /起点|相减/.test(error) ? 'change' : null
const superscript = n => String(n).replace(/\d/g, d => '⁰¹²³⁴⁵⁶⁷⁸⁹'[d])
const variable = n => n > 1 ? 'x' + superscript(n) : n ? 'x' : ''
function polynomial(terms) {
  return terms.map(([c, n], i) => {
    const sign = c < 0 ? (i ? ' − ' : '−') : i ? ' + ' : ''
    return sign + (Math.abs(c) === 1 && n ? '' : Math.abs(c)) + variable(n)
  }).join('')
}

const evaluate = (terms, x) => terms.reduce((s,[c,n]) => s + c * x ** n, 0)
function validate(spec, {skill, level}) {
  const {terms, task, x} = spec
  if (!tasks[skill].includes(task) || !Array.isArray(terms) || !terms.length || terms.length > 4) return false
  if (skill === 'tangent' && (!Number.isInteger(x) || !x || Math.abs(x) > 4)) return false
  if (!terms.every((t,i) => Array.isArray(t) && t.length === 2 && t.every(Number.isInteger) &&
    t[0] !== 0 && Math.abs(t[0]) <= 9 && t[1] >= 0 && t[1] <= 6 && (!i || terms[i-1][1] > t[1]))) return false
  if (terms[0][1] < 2 || (task === 'change' && !terms.some(([,n])=>n===1))) return false
  if (level === 'basic') return terms.length <= 2 && terms[0][1] <= 4 &&
    (terms.length === 1 || terms[1][1] < 2) && !['intercept','change'].includes(task)
  if (level === 'advanced') return terms.length >= 2 && terms.length <= 3 && terms[1][1] >= 1
  return terms.length >= 3 && terms[1][1] >= 2 && task !== 'degree'
}

function solve({terms,task,x}) {
  const derivative = terms.filter(([,n]) => n).map(([c,n]) => [c*n,n-1])
  const [c,n] = terms[0]
  const [a,k] = derivative[0]
  const formula = polynomial(terms)
  const work = '逐项求导得 f′(x) = ' + polynomial(derivative) + '。'
  if (task === 'derive') {
    const change = first => polynomial([first, ...derivative.slice(1)])
    return {
      prompt:'求下列函数对 x 的导数。', formula, result:derivative.map(([c]) => c),
      correct:polynomial(derivative),
      wrong:[[change([a,n]),'指数未减一'], [change([c,k]),'系数未乘原指数'],
        [polynomial(derivative.map(([v,p],i) => [i===derivative.length-1?-v:v,p])),'可能改变了原来的加减号']],
      hint:'逐项用指数乘系数，再将指数减一。常数项的导数为零。',
      explanation:'首项 ' + polynomial([terms[0]]) + ' 的导数是 ' + polynomial([derivative[0]]) + '。' + work,
    }
  }
  if (task === 'degree') return {
    prompt:'导函数 f′(x) 的最高次项次数是多少？', formula, result:[k],
    wrong:[[n,'指数未减一'],[k-1,'指数多减了一次'],[n+1,'混淆了求导前后的次数']],
    hint:'比较各项的次数，再考虑求导对次数的影响。', explanation:work+'最高次项为 '+polynomial([derivative[0]])+'，次数为 '+k+'。',
  }
  if (task === 'coefficient') return {
    prompt:'导函数 f′(x) 中 '+variable(k)+' 项的系数是多少？', formula, result:[a],
    wrong:[[c,'系数未乘原指数'],[c*k,'可能用减一后的指数乘了系数'],[-a,'可能改变了原来的加减号']],
    hint:'先确定原函数中哪一项求导后会出现这个幂次。', explanation:work+'对应系数为 '+c+' × '+n+' = '+a+'。',
  }
  const slope = evaluate(derivative,x)
  const value = evaluate(terms,x)
  const origin = evaluate(derivative,0)
  const point = 'x = '+x
  const step = work+'代入 '+point+'，得 f′('+x+') = '+slope+'。'
  if (task === 'intercept') {
    const intercept = value - x * slope
    return {
      prompt:'曲线在 '+point+' 处的切线与 y 轴交点的纵坐标是多少？',formula,result:[intercept],
      wrong:[[slope,'把切线斜率当作截距'],[value,'遗漏了切线截距的计算'],[value+x*slope,'切线截距的符号有误']],
      hint:'先求斜率，再把切点代入切线方程 y = kx + b。',explanation:step+'又有 f('+x+') = '+value+'，所以截距 b = f('+x+') − ('+x+') × ('+slope+') = '+intercept+'。',
    }
  }
  if (task === 'change') return {
    prompt:'求两处切线的斜率之差 f′('+x+') − f′(0)。', formula, result:[slope-origin],
    wrong:[[slope,'漏减起点的斜率'],[origin-slope,'斜率相减的顺序有误'],[value-evaluate(terms,0),'混淆了函数值与斜率']],
    hint:'分别代入两个横坐标，再按题目顺序相减。',explanation:step+'原点横坐标处的斜率为 '+origin+'，差为 '+slope+' − ('+origin+') = '+(slope-origin)+'。',
  }
  return {
    prompt:'这条曲线在 '+point+' 处的切线斜率是多少？', formula, result:[slope],
    wrong:[[slope-origin,'可能遗漏了一次项的导数或代入有误'],[value,'混淆了函数值与斜率'],[slope+1,'计算导数值时出错']],
    hint:'切线斜率是导数在该点的值。先求导，再代入横坐标。',explanation:step,
  }
}

export function compileMath(spec, context, {fromAI=false, position=0} = {}) {
  if (!spec || !validate(spec,context)) return null
  const {correct,result,wrong,...content} = solve(spec)
  if (fromAI && (!Array.isArray(spec.result) || spec.result.length !== result.length ||
      result.some((v,i) => v !== spec.result[i]))) return null
  const answer = correct ?? String(result[0])
  const choices = new Map([[answer,'']])
  for (const [value, reason] of wrong) {
    if (!choices.has(String(value))) choices.set(String(value),reason)
  }
  // Numeric mistakes can coincide, e.g. f(x) = f′(x) at a special point.
  for (let offset=2; choices.size<4; offset++) {
    if (correct) return null
    choices.set(String(result[0]+offset),'数值计算有误')
  }
  const options = [...choices.keys()]
  options.splice(position,0,options.shift())
  return {...content, task:spec.task, options, answer:position, errors:options.map(v=>choices.get(v))}
}

// Vary the powers and coefficients within each shape. Every shape remains
// reachable on every pass, so a random draw never decides pool exhaustion.
function sampleTerms(degrees,mask,level) {
  const count = degrees.filter(n=>n>=2).length
  let max = level==='basic' ? 4 : 6
  return degrees.map((n,i)=>{
    const power = n<2 ? n : randomInt(count-i+1,max+1)
    max = power-1
    return [(mask & (1<<i)?-1:1)*randomInt(1,level==='basic'?5:8),power]
  })
}

export function* mathRecipes({skill,level,error}) {
  const preferred = skill === 'power' ? (/指数未|次数|多减/.test(error) ? 'degree' : /系数/.test(error) ? 'coefficient' : 'derive')
    : tangentTarget(error) || (/漏/.test(error) && level !== 'basic' ? 'change' : 'slope')
  const order = [preferred,...tasks[skill].filter(t=>t!==preferred)]
  if (!error && skill === 'power' && level === 'basic') yield {task:'derive',terms:[[1,3]],id:'power-1',position:1}
  if (!error && skill === 'power' && level === 'advanced') {
    yield {task:'derive',terms:[[2,5],[-1,2]],id:'power-5',position:0}
    yield {task:'derive',terms:[[4,3],[2,2]],id:'power-6',position:2}
  }
  if (!error && skill === 'tangent' && level === 'basic') yield {task:'slope',terms:[[1,3],[-1,1]],x:2,id:'tangent-1',position:2}
  const structures = {
    basic:[[3],[2,1],[4,0]],
    advanced:[[4,2],[3,1],[4,2,1],[3,2,0],[5,1,0]],
    challenge:[[5,3,2],[4,2,1],[6,3,0],[5,3,1,0],[6,4,2,1]],
  }
  const shapes = structures[level]
  const start = randomInt(shapes.length)
  for (let mask=0; mask<16; mask++) {
    for (const task of order) {
      for (let i=0; i<shapes.length; i++) {
        const degrees=shapes[(start+i)%shapes.length]
        if (mask >= 2**degrees.length) continue
        const terms=sampleTerms(degrees,mask,level)
        yield {task,terms,x:(randomInt(2)?1:-1)*randomInt(1,4)}
      }
    }
  }
}
