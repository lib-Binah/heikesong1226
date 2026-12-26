import test from 'node:test'
import assert from 'node:assert/strict'
import {assignment, dayOf, reviewFor} from './reviews.mjs'
import {assess, DAY} from './profile.mjs'
import {grade} from './questions.mjs'
import {compileMath, mathRecipes} from './math.mjs'
import {footprint, generateQuestion, isDuplicate, levels} from './generator.mjs'

const context = {skill:'power',level:'advanced',error:'',due:false,reason:'进阶'}
const spec = {task:'derive',terms:[[3,4],[-1,2]],result:[12,-2]}
const vocab = {word:'sharp', passage:'By the time we got home the air had turned sharp and cold, so I put on a scarf.',
  options:['敏锐的','刺骨的','锋利的','急剧的'],answer:1,evidence:'sharp and cold',
  hint:'注意这个形容词修饰的事物，以及后面出现的动作。',
  explanation:'文中提到冷空气和戴围巾，说明这里是用来形容风寒刺骨。'}
const approve = input => ({answer:input.options.indexOf('刺骨的'),unique:true,explanationValid:true,hintSafe:true,matches:true})

test('AI math problem is reconstructed, with server answers and checked result',async()=>{
  const q=await generateQuestion(context,[],async()=>({...spec,options:['untrusted'],explanation:'untrusted'}))
  assert.equal(q.source,'ai')
  assert.equal(q.options[q.answer],'12x³ − 2x')
  assert.match(q.explanation,/12x³ − 2x/)
  assert.ok(!JSON.stringify(q).includes('untrusted'))
  for(const bad of [{result:[7,1]}, {terms:[[2,3],[4,3]]}, {terms:[[3,4.2]]}, {terms:[[3,4]]}, {task:'slope'}]){
    assert.equal(compileMath({...spec,...bad},context,{fromAI:true}),null)
  }
  const change=compileMath({task:'change',terms:[[1,3],[-2,1]],x:-2,result:[12]},
    {...context,skill:'tangent'},{fromAI:true})
  assert.equal(change.options[change.answer],'12')
  const intercept=compileMath({task:'intercept',terms:[[1,3],[-2,1]],x:-2,result:[16]},
    {...context,skill:'tangent'},{fromAI:true})
  assert.equal(intercept.options[intercept.answer],'16')
})

test('all offline math forms are gradeable and contain a single correct option',()=>{
  for(const skill of ['power','tangent']) for(const level of Object.keys(levels)){
    const ctx={skill,level}
    let samples=0
    for(const recipe of mathRecipes(ctx)){
      const q=compileMath(recipe,ctx,{position:samples%4})
      if(!q)continue
      assert.equal(new Set(q.options).size,4)
      assert.equal(q.options.filter((_,i)=>grade(q,i).correct).length,1)
      assert.ok(q.explanation.includes(q.options[q.answer]))
      samples++
    }
    assert.ok(samples>=6)
  }
})

test('digit-only edits, superscripts, names and reordered choices are not new questions',async()=>{
  const seen=[{skill:'power',formula:'2x⁵ − x²'}]
  assert.ok(isDuplicate({...context,formula:'f(x) = 3x^4 - 5x^3'},seen))
  assert.ok(!isDuplicate({...context,formula:'3x⁴ + 5x³'},seen))
  const old={skill:'vocab',passage:'Lucy waited 12 minutes for the bus. She decided to walk to the station instead.'}
  assert.ok(isDuplicate({...old,passage:old.passage.replace('12','18').replace('Lucy','John')},[old]))
  let calls=0
  const q=await generateQuestion(context,seen,async()=>{calls++;return spec})
  assert.equal(calls,2)
  assert.match(q.fallback,/相似/)
  assert.ok(!isDuplicate(q,seen))
  const fresh = await generateQuestion(context,seen,async()=>calls++===2?spec:{...spec,task:'degree',result:[3]})
  assert.equal(fresh.source,'ai')
  assert.equal(fresh.task,'degree')
})

test('English checks quote, hint, distractors and a second pass with permuted options',async()=>{
  const ctx={...context,skill:'vocab'}
  let checks=0
  const q=await generateQuestion(ctx,[],async(_,input,signal,verify)=>{
    if(!verify)return vocab
    checks++
    assert.equal(input.answer,undefined)
    assert.notEqual(input.options.indexOf('刺骨的'),1)
    return {...approve(input),mistakes:input.options.map(v=>v==='锋利的'?'contrast':'grammar')}
  })
  assert.equal(checks,1)
  assert.equal(q.source,'ai')
  assert.equal(grade(q,2).error,'忽略了上下文的对比或转折')
  assert.equal(grade(q,3).error,'没有结合词性判断熟词生义')
  for(const overrides of [{evidence:'invented'}, {word:'absent'}, {hint:'选刺骨的这个答案。'},
      {options:['正确','正确','错误','其他']},{answer:2}]){
    const rejected=await generateQuestion(ctx,[],async(_,input,signal,verify)=>verify?approve(input):{...vocab,...overrides})
    assert.equal(rejected.source,'bank')
    assert.match(rejected.fallback,/校验/)
  }
  const rejected=await generateQuestion(ctx,[],async(_,input,signal,verify)=>
    verify?{...approve(input),explanationValid:false}:vocab)
  assert.equal(rejected.source,'bank')
  const outage=await generateQuestion(ctx,[],async()=>{throw Error('provider response')})
  assert.equal(outage.source,'bank')
  assert.doesNotMatch(JSON.stringify(outage),/provider response/)
})

test('strict difficulty, error-specific transfer and exhaustion without recycling',async()=>{
  const degree=await generateQuestion({...context,error:'指数未减一'},[])
  const coefficient=await generateQuestion({...context,error:'系数未乘原指数'},[])
  assert.equal(degree.task,'degree')
  assert.equal(coefficient.task,'coefficient')
  const v=await generateQuestion({...context,skill:'vocab',error:'忽略了上下文的对比或转折'},[])
  assert.equal(v.id,'vocab-3')
  const unavailable=await generateQuestion({...context,skill:'vocab',error:v.clue,due:true},[v])
  assert.equal(unavailable.focus,'')
  assert.equal(unavailable.spaced,false)
  assert.match(unavailable.notice,/不推进/)
  for(const [skill,total] of [['vocab',12],['reading',10]]) {
    const seen=[]
    for(let i=0;i<total;i++){
      const q=await generateQuestion({...context,skill,automatic:true},seen)
      assert.ok(q)
      assert.ok(!isDuplicate(q,seen))
      seen.push({...q,fingerprint:footprint(q)})
    }
    assert.equal(await generateQuestion({...context,skill,automatic:true},seen),null)
  }
})

test('review intervals follow Beijing dates and recompute after correction, revocation or deletion',()=>{
  const start=Date.parse('2026-01-01T23:59:00+08:00')
  const rows=[]
  function add(day,correct,flags={}){
    rows.push({id:String(rows.length),qid:'q'+rows.length,skill:'power',at:start+day*DAY,correct,error:correct?'':'指数未减一',...flags})
  }
  function review(day){
    const now=start+day*DAY
    return reviewFor(assess(rows,'power',now),now)
  }
  add(0,false)
  const first=review(0)
  assert.equal(first.dueAt,start+60000)
  assert.equal(first.due,dayOf(start)+1)
  add(0,true)
  add(1,true,{hinted:true})
  add(1,true,{review:true})
  assert.equal(review(1).daysUntil,0)
  const power=assess(rows,'power',start+DAY)
  power.reviewPlan=review(1)
  assert.equal(assignment({profiles:{power}},'power').due,true)
  add(1,true)
  assert.equal(review(1).daysUntil,3)
  add(4,true)
  assert.equal(review(4).daysUntil,7)
  add(11,true)
  assert.equal(review(11).daysUntil,14)
  add(25,true)
  assert.equal(review(25),null)
  add(26,false)
  assert.equal(review(26).stage,0)
  for(const flag of ['hinted','disabled','deleted','review']){
    rows.at(-1)[flag]=true
    assert.equal(review(26),null)
    delete rows.at(-1)[flag]
  }
})

test('a slope warm-up cannot satisfy a review of an intercept or difference',async()=>{
  for (const [weakness,task] of [['切线截距的符号有误','intercept'],['斜率相减的顺序有误','change']]) {
    const p={skill:'tangent',recentWrong:2,details:[],reviewPlan:{daysUntil:0,weakness}}
    const view={profiles:{tangent:p}}
    const ctx=assignment(view,'tangent')
    assert.equal(ctx.level,'advanced')
    const targeted=await generateQuestion(ctx,[],async()=>({task:'slope',terms:[[2,3],[1,1]],x:2,result:[25]}))
    assert.equal(targeted.task,task)
    assert.equal(targeted.spaced,true)
    assert.equal(targeted.source,'local')
    const basic=await generateQuestion(assignment(view,'tangent','basic'),[])
    assert.equal(basic.task,'slope')
    assert.equal(basic.spaced,false)
    assert.equal(basic.focus,'')
    assert.ok(basic.notice.includes(weakness))
  }
})
