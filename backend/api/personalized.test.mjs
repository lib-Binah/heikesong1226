import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {existsSync,mkdtempSync,rmSync} from 'node:fs'
import {setTimeout as wait} from 'node:timers/promises'
import {modelDir} from '../books/embedding.mjs'
import {join} from 'node:path'
import {DAY} from '../teaching/profile.mjs'
import {handle} from './index.mjs'

async function listen(t,handler){
  const server=createServer(handler)
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  return 'http://127.0.0.1:'+server.address().port
}

async function classroom(t){
  const dir=mkdtempSync(join(import.meta.dirname,'.test-personal-'))
  const original={...process.env}
  t.after(()=>{
    for(const k of ['LEARNMIND_DATA_DIR','DEEPSEEK_API_KEY','DEEPSEEK_MODEL','AGENT_BASE_URL','AGENT_API_KEY','AGENT_MODEL','MEMORAX_API_KEY','MEMORAX_BASE_URL']){
      if(original[k]===undefined)delete process.env[k]
      else process.env[k]=original[k]
    }
    rmSync(dir,{recursive:true,force:true})
  })
  process.env.LEARNMIND_DATA_DIR=dir
  delete process.env.DEEPSEEK_API_KEY
  delete process.env.DEEPSEEK_MODEL
  delete process.env.AGENT_MODEL
  const root=await listen(t,handle)
  let cookie=''
  return async (route,body,method=body?'POST':'GET',status=200)=>{
    const res=await fetch(root+'/api/'+route,{method,body:JSON.stringify(body),headers:{
      cookie,'content-type':'application/json','idempotency-key':crypto.randomUUID(),
    }})
    const data=await res.json()
    assert.equal(res.status,status,JSON.stringify(data).slice(0,240))
    if(res.headers.has('set-cookie'))cookie=res.headers.get('set-cookie').split(';')[0]
    return data
  }
}

async function payload(req){
  let str=''
  for await(const chunk of req)str+=chunk
  return JSON.parse(str)
}
function degreeOfDerivative(exercise){
  return Number(exercise.formula.normalize('NFKC').match(/x(\d+)/)[1])-1
}

test('Chat Completions integration validates generation, uses bounded retries and never leaks solutions',async t=>{
  const api=await classroom(t)
  const calls=[]
  const base=await listen(t,async(req,res)=>{
    const body=await payload(req)
    const input=JSON.parse(body.messages[1].content)
    calls.push({url:req.url,auth:req.headers.authorization,model:body.model,input})
    let proposal
    if(input.skill==='power'){
      // Incorrect arithmetic on the first call, then an independently checkable problem.
      proposal={task:'derive',terms:[[4,5],[-2,2]],result:[calls.length===1?999:20,-4]}
    }else if(input.options){
      proposal={answer:input.options.indexOf('明亮的'),unique:true,explanationValid:true,hintSafe:true,matches:true}
    }else{
      proposal={word:'bright',passage:'I had to close the curtains because the afternoon sun was too bright for my eyes.',
        evidence:'sun was too bright',options:['聪明的','冷淡的','明亮的','吵闹的'],answer:2,
        hint:'看一看作者为什么拉上窗帘。',explanation:'作者拉上窗帘遮挡刺眼的阳光，这里表示明亮的。'}
    }
    res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(proposal)}}]}))
  })
  Object.assign(process.env,{AGENT_BASE_URL:base+'/v1',AGENT_MODEL:'test-model',AGENT_API_KEY:'server-key'})
  const overview=await api('overview')
  assert.ok(overview.exerciseDeferred&&!overview.exercise)
  assert.equal(calls.length,0)
  const first=await api('today')
  assert.equal(calls.length,2)
  assert.equal(calls[0].url,'/v1/chat/completions')
  assert.equal(calls[0].model,'test-model')
  assert.equal(calls[0].auth,'Bearer server-key')
  assert.equal(first.exercise.source,'ai')
  assert.equal(first.exercise.formula,'4x⁵ − 2x²')
  assert.equal((await api('today')).exercise.id,first.exercise.id)
  assert.equal(calls.length,2)
  await api('exercises',{difficulty:'unknown'},'POST',400)
  const wrong=first.exercise.options.indexOf('20x⁵ − 4x')
  assert.ok(wrong>=0)
  await api('attempts',{exerciseId:first.exercise.id,choice:wrong})
  const second=await api('today')
  assert.equal(second.reviews[0].weakness,'指数未减一')
  assert.equal(calls[2].input.weakness,'指数未减一')
  assert.equal(second.exercise.source,'local')
  assert.match(second.exercise.fallback,/相似/)
  assert.doesNotMatch(JSON.stringify(calls.map(c=>c.input)),/小林|studentId|4x⁵|choice|server-key/)
  assert.ok(!JSON.stringify(second).includes('server-key'))
  const english=(await api('exercises',{skill:'vocab',difficulty:'basic'})).exercise
  assert.equal(english.source,'ai')
  assert.equal(english.difficulty,'基础')
  assert.equal(calls.at(-1).input.answer,undefined)
  for (const q of [first.exercise,second.exercise,english]){
    for (const key of ['answer','errors','explanation','hint','evidence','result'])assert.ok(!(key in q))
  }
  const result=await api('attempts',{exerciseId:english.id,choice:2})
  assert.equal(result.correct,true)
  const next=await api('today')
  const record=next.records.find(r=>r.id===result.attemptId)
  assert.equal(record.options[record.answer],'明亮的')
  assert.equal(record.evidence,'sun was too bright')
})

test('a dedicated DeepSeek key uses the official endpoint for questions, audits and explanations',async t=>{
  const api=await classroom(t)
  Object.assign(process.env,{DEEPSEEK_API_KEY:'test-deepseek-key',AGENT_BASE_URL:'https://unused.example',
    AGENT_MODEL:'unused',AGENT_API_KEY:'other-credential'})
  const realFetch=globalThis.fetch
  const calls=[]
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    if(new URL(url).hostname==='127.0.0.1')return realFetch(url,init)
    const body=JSON.parse(init.body)
    calls.push({url:String(url),auth:init.headers.Authorization,redirect:init.redirect,body})
    const input=JSON.parse(body.messages[1].content)
    let reply
    if(input.role)reply='先用指数乘系数，再将指数减一。'
    else if(input.skill==='power')reply=JSON.stringify({task:'derive',terms:[[2,5],[-1,2]],result:[10,-2]})
    else if(input.options)reply=JSON.stringify({answer:input.options.indexOf('轻的'),unique:true,explanationValid:true,hintSafe:true,matches:true})
    else reply=JSON.stringify({word:'light',passage:'The new bag is so light that my little brother can lift it with one hand.',
      evidence:'lift it with one hand',options:['明亮的','轻的','浅色的','清淡的'],answer:1,
      hint:'留意弟弟是怎样把包拿起来的。',explanation:'弟弟单手就可以把包提起来，说明这里在描述包的重量。'})
    return Response.json({choices:[{message:{content:reply}}]})
  })
  const view=await api('today')
  assert.equal(view.provider,'DeepSeek Flash')
  assert.equal(view.exercise.provider,view.provider)
  const english=await api('exercises',{skill:'vocab'})
  assert.equal(english.exercise.source,'ai')
  const teacher=await api('teacher-questions',{role:'math',skill:'power',question:'怎么求导？'})
  assert.match(teacher.answer,/再将指数减一/)
  assert.equal(calls.length,4)
  for(const [i,call] of calls.entries()){
    assert.equal(call.url,'https://api.deepseek.com/chat/completions')
    assert.equal(call.redirect,'error')
    assert.equal(call.auth,'Bearer test-deepseek-key')
    assert.equal(call.body.model,'deepseek-flash')
    assert.equal(call.body.thinking.type,'disabled')
    assert.equal(call.body.response_format?.type,i===3?undefined:'json_object')
  }
  assert.doesNotMatch(JSON.stringify({view,english,teacher}),/test-deepseek-key|other-credential/)
})

async function mockMemoraX(t){
  const hits=[],writes=[]
  const base=await listen(t,async(req,res)=>{
    const path=req.url.split('/').at(-1)
    if(path==='add'){
      const body=await payload(req)
      const item=JSON.parse(body.messages[0].content)
      writes.push(item.record)
      hits.unshift({id:'memory-'+hits.length,app_id:body.app_id,user_id:body.user_id,
        session_id:body.session_id,agent_id:body.agent_id,memory:body.messages[0].content})
      res.end(JSON.stringify({data:{status:'accepted',task_id:'t-'+hits.length}}))
    }else if(path==='search'){
      const body=await payload(req)
      const session=body.filters.and.find(f=>f.session_id)?.session_id.eq
      res.end(JSON.stringify({data:{status:'completed',data:hits.filter(h=>!session||h.session_id===session)}}))
    }else res.end(JSON.stringify({status:'success',task_id:path,memory:{total:1}}))
  })
  Object.assign(process.env,{MEMORAX_API_KEY:'fake-cloud-key',MEMORAX_BASE_URL:base})
  return writes
}

test('server-key MemoraX profiles recover from verified rows, reschedule across days and forget withdrawn mistakes',async t=>{
  const api=await classroom(t)
  let now=Date.parse('2026-01-01T11:00:00+08:00')
  t.mock.method(Date,'now',()=>now)
  const writes=await mockMemoraX(t)
  await api('sessions',{mode:'cloud',seeded:true})
  const q=(await api('today')).exercise
  const wrong=await api('attempts',{exerciseId:q.id,choice:1})
  const dayOne=await api('today')
  assert.equal(dayOne.reviews[0].daysUntil,1)
  assert.equal(dayOne.exercise.focus,'指数未减一')
  assert.equal(writes.at(-1).states.power.reviewPlan.interval,1)
  now+=DAY // the in-process session has expired, only the cookie and index remain
  const dayTwo=await api('today')
  assert.equal(dayTwo.mode,'cloud')
  assert.equal(dayTwo.exercise.spaced,true)
  assert.equal(dayTwo.exercise.task,'degree')
  assert.equal(dayTwo.reviews[0].daysUntil,0)
  const choice=dayTwo.exercise.options.indexOf(String(degreeOfDerivative(dayTwo.exercise)))
  const correct=await api('attempts',{exerciseId:dayTwo.exercise.id,choice})
  assert.equal(correct.correct,true)
  assert.equal((await api('today')).reviews[0].daysUntil,3)
  await api('memories/'+correct.attemptId,{hinted:true},'PATCH')
  assert.equal((await api('today')).reviews[0].daysUntil,0)
  await api('memories/'+wrong.attemptId,{disabled:true},'PATCH')
  assert.deepEqual((await api('today')).reviews,[])
  await api('memories/'+wrong.attemptId,{disabled:false},'PATCH')
  assert.equal((await api('today')).reviews.length,1)
  await api('deletion-requests',{id:wrong.attemptId})
  assert.deepEqual((await api('today')).reviews,[])
  assert.equal(writes.at(-1).states.power.reviewPlan,null)
  const count=writes.length
  await api('sessions',{mode:'temporary'})
  const temp=await api('today')
  await api('attempts',{exerciseId:temp.exercise.id,choice:0})
  assert.equal((await api('today')).reviews.length,1)
  assert.equal(writes.length,count)
})

test('book study persists verified MemoraX progress, scopes the model and schedules independent reviews', {
  skip:existsSync(join(modelDir,'model_quantized.onnx'))?false:'use npm run rag:setup for the local encoder'
},async t=>{
  const api=await classroom(t)
  let now=Date.parse('2026-02-01T11:00:00+08:00')
  t.mock.method(Date,'now',()=>now)
  const writes=await mockMemoraX(t)
  await api('sessions',{mode:'cloud',seeded:false})
  const {jobId}=await api('books/sample',{})
  let job
  for(let i=0;i<300;i++){
    job=(await api('books/import')).job
    if(job.state!=='running')break
    await wait(100)
  }
  assert.equal(job.state,'done',job.error)
  assert.equal(job.id,jobId)
  const path='books/'+job.bookId+'/'
  const scope={chapter:'c1',section:'s2',point:'p9'}
  await api(path+'read',{...scope,page:2},'POST',400)
  const cloud=await api('overview')
  assert.equal(cloud.cloudConfigured,true)
  assert.doesNotMatch(JSON.stringify(cloud),/fake-cloud-key/)
  const page=await api(path+'read',{...scope,page:3,asyncProgress:true})
  assert.equal(page.blocks[0].page,3)
  assert.equal(page.record,undefined)
  assert.ok(page.jobId)
  const read=await api(path+'read',{...scope,page:3})
  const syncedPage=await api('jobs/'+page.jobId)
  assert.equal(syncedPage.status,'completed')
  assert.deepEqual(syncedPage.record,read.record)
  assert.equal(read.record.topic,'切线斜率')
  assert.equal(writes.at(-1).read,true)
  assert.equal(writes.at(-1).page,3)
  const calls=[]
  const mockModel=await listen(t,async(req,res)=>{
    const data=await payload(req)
    const input=JSON.parse(data.messages[1].content)
    calls.push(input)
    const result=input.options?{unique:true,complete:true,supported:true,answer:input.options.indexOf('负数')}:
      {prompt:input.weakness?'切线从左往右向下倾斜，它的斜率是什么符号？':'切线向下倾斜，导数的符号是什么？',
       options:['正数','负数','零','无法判断'],answer:1,errors:['符号错误','','概念混淆','遗漏条件'],
       explanation:'向下倾斜时斜率为负。',evidence:[{id:9,quote:'向下倾斜时斜率为负'}]}
    res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(result)}}]}))
  })
  const enable=()=>Object.assign(process.env,{AGENT_MODEL:'local-stub',AGENT_API_KEY:'fake',AGENT_BASE_URL:mockModel})
  enable()
  const q=await api(path+'quiz',scope)
  assert.equal(calls.length,3)
  assert.equal(calls[1].explanation,undefined)
  assert.equal(calls[2].explanation,'向下倾斜时斜率为负。')
  assert.deepEqual(calls[0].excerpts.map(b=>b.id),[9])
  assert.doesNotMatch(JSON.stringify(calls),/水库|studentId|小林|fake-cloud-key/)
  for(const key of ['answer','explanation','sources','errors'])assert.ok(!(key in q))
  const submission={...scope,activity:q.id,choice:0}
  await api(path+'grade',{...submission,point:'p8'},'POST',409)
  const failed=await api(path+'grade',submission)
  assert.equal(failed.correct,false)
  assert.equal(failed.record.daysUntil,1)
  assert.equal(failed.record.weakness,'符号错误')
  const planner=await api('teacher-questions',{role:'planning',question:'我刚才在教材里练习了什么？接下来应该复习什么？'})
  assert.equal(planner.bookAdvice,true)
  assert.match(planner.answer,/切线斜率.*明天.*符号错误/)
  assert.equal(calls.length,3)
  assert.equal(planner.version,cloud.version)
  assert.equal((await api(path+'grade',submission)).record.attempts,1)
  await api(path+'grade',{...submission,choice:1},'POST',409)
  delete process.env.AGENT_MODEL
  now+=DAY
  const resumed=await api('today')
  assert.equal(resumed.bookResume.dueCount,1)
  assert.equal(resumed.bookResume.point,'p9')
  assert.match((await api('teacher-questions',{role:'memory',question:'教材该复习什么？'})).answer,/今天复习/)
  assert.equal((await api('books')).books[0].health.ready,true)
  enable()
  const whole={chapter:'c1'}
  const next=await api(path+'quiz',whole)
  assert.equal(next.topic,'切线斜率')
  assert.equal(calls[3].weakness,'符号错误')
  const passed=await api(path+'grade',{...whole,activity:next.id,choice:1})
  assert.equal(passed.record.daysUntil,3)
  assert.equal(passed.record.attempts,2)
  assert.equal(passed.record.correct,1)
  const synced=writes.filter(r=>r.kind==='book-progress')
  assert.equal(synced.length,3)
  assert.doesNotMatch(JSON.stringify(synced),/斜率为负|excerpts|%PDF|embedding|切线向下倾斜/)
  await api('sessions',{mode:'temporary'})
  const shared=await api('books')
  assert.deepEqual(shared.books.map(b=>b.id),[job.bookId])
  assert.deepEqual(shared.progress,[])
  assert.equal(shared.resume,null)
  assert.ok(shared.projects.every(p=>p.goal===null))
  const empty=await api('teacher-questions',{role:'planning',question:'教材该复习什么？'})
  assert.doesNotMatch(empty.answer,/切线斜率|明天|符号错误/)
  assert.match(empty.answer,/还没有教材学习记录/)
  const guest=await api(path+'read',scope)
  assert.notEqual(guest.record.id,read.record.id)
  assert.equal(guest.record.attempts,0)
  assert.equal(guest.record.weakness,undefined)
  await api('resume',{})
  assert.equal((await api('books')).progress[0].attempts,2)
  assert.equal((await api(path+'delete',{})).pending,true)
  assert.deepEqual((await api('books')).progress,[])
  const restarted=await api(path+'read',scope)
  assert.notEqual(restarted.record.id,read.record.id)
  assert.equal(restarted.record.attempts,0)
})

test('switching difficulty and subject preserves pending questions, skips survive a local restart',async t=>{
  const api=await classroom(t)
  let now=Date.parse('2026-01-01T05:00:00+08:00')
  t.mock.method(Date,'now',()=>now)
  const first=await api('today')
  const hard=(await api('exercises',{difficulty:'challenge'})).exercise
  assert.equal(hard.difficulty,'挑战')
  await api('exercises/'+hard.id+'/hint',{})
  await api('exercises',{skill:'reading'})
  const same=(await api('exercises',{skill:'power'})).exercise
  assert.equal(same.id,hard.id)
  assert.equal(same.hinted,true)
  const another=(await api('exercises',{skill:'power',skip:true})).exercise
  assert.notEqual(another.qid,hard.qid)
  assert.equal(another.hinted,false)
  now+=13*3600000
  const after=await api('today')
  assert.equal(after.records.length,first.records.length)
  assert.notEqual(after.exercise.id,another.id)
  assert.equal(after.exercise.qid,another.qid)
  assert.equal(after.exercise.difficulty,'挑战')
  const fresh=(await api('exercises',{skip:true})).exercise
  assert.notEqual(fresh.qid,hard.qid)
  assert.notEqual(fresh.qid,another.qid)
})

test('each weakness has its own schedule, and only a verified review target may be requested',async t=>{
  const api=await classroom(t)
  let now=Date.parse('2026-02-02T17:00:00+08:00')
  t.mock.method(Date,'now',()=>now)
  const first=(await api('today')).exercise
  await api('attempts',{exerciseId:first.id,choice:1})
  const second=(await api('today')).exercise
  assert.equal(second.task,'degree')
  now+=1000
  await api('attempts',{exerciseId:second.id,choice:second.options.indexOf(String(degreeOfDerivative(second)-1))})
  const day1=await api('today')
  assert.deepEqual(day1.reviews.map(r=>r.weakness),['指数多减了一次','指数未减一'])
  await api('exercises',{skill:'reading'})
  now+=DAY
  const day2=await api('today')
  assert.equal(day2.skill,'power')
  assert.equal(day2.exercise.spaced,true)
  assert.equal(day2.exercise.focus,'指数多减了一次')
  await api('exercises',{skill:'power',direct:true,focus:'unknown'},'POST',409)
  const selected=(await api('exercises',{skill:'power',direct:true,focus:'指数未减一'})).exercise
  assert.equal(selected.focus,'指数未减一')
  assert.equal(selected.task,'degree')
  const degree=degreeOfDerivative(selected)
  const answer=await api('attempts',{exerciseId:selected.id,choice:selected.options.indexOf(String(degree))})
  assert.equal(answer.correct,true)
  const updated=await api('today')
  assert.deepEqual(updated.reviews.map(r=>[r.weakness,r.daysUntil]),[['指数多减了一次',0],['指数未减一',3]])
  assert.equal(updated.exercise.focus,'指数多减了一次')
})

test('automatic and explicit matching levels share a draft and expose the whole bank exactly once',async t=>{
  const api=await classroom(t)
  await api('today')
  const auto=(await api('exercises',{skill:'vocab'})).exercise
  let q=(await api('exercises',{difficulty:'basic'})).exercise
  assert.equal(q.id,auto.id)
  const seen=new Set()
  while(q) {
    assert.equal(q.difficulty,'基础')
    assert.ok(!seen.has(q.qid))
    seen.add(q.qid)
    q=(await api('exercises',{skip:true})).exercise
  }
  assert.equal(seen.size,4)
  assert.equal((await api('today')).exercise,null)
  const fresh=(await api('exercises',{difficulty:'auto'})).exercise
  assert.ok(fresh && !seen.has(fresh.qid))
})
