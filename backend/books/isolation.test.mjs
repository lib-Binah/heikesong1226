import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {start,action} from '../api/learning.mjs'
import {DAY} from '../teaching/profile.mjs'
import {modelDir} from './embedding.mjs'
import {createProject} from './projects.mjs'
import {library} from './store.mjs'

const encoder={skip:existsSync(join(modelDir,'model_quantized.onnx'))?false:'run npm run rag:setup first'}
const scope={chapter:'c1',section:'s2',point:'p9'}

async function setup(t,legacy=false){
  const dir=await mkdtemp(join(tmpdir(),'learnmind-isolation-'))
  const previous=process.env.LEARNMIND_DATA_DIR
  process.env.LEARNMIND_DATA_DIR=dir
  let student=await start({mode:'local',seeded:false})
  t.after(async()=>{
    student.library?.close()
    if(previous===undefined)delete process.env.LEARNMIND_DATA_DIR
    else process.env.LEARNMIND_DATA_DIR=previous
    await rm(dir,{recursive:true,force:true})
  })
  const db=library(student)
  const bytes=await readFile(new URL('../../output/pdf/learnmind-sample.pdf',import.meta.url))
  const main={role:'main',bytes,filename:'导数.pdf'}
  const answer={role:'answer',bytes:Buffer.concat([bytes,Buffer.from('\n')]),filename:'解析.pdf'}
  if(legacy)await db.import(bytes,'导数')
  const a=await createProject(db,{title:'预习',files:[main,answer]})
  const b=await createProject(db,{title:'考前复习',files:[main]})
  const book=a.materials[0].book
  assert.equal(b.materials[0].book,book)
  const get=path=>action(student,'GET',path,{})
  const post=(path,body={})=>action(student,'POST',path,body)
  const choose=id=>post('/books/projects/'+id+'/activate')
  const lesson=(id,op,extra={})=>post('/books/'+book+'/'+op,{...scope,project:id,...extra})
  const advise=async role=>(await post('/teacher-questions',{role,question:'教材该复习什么？'})).answer
  async function reopen(){
    student.library.close()
    student=await start({mode:'local',seeded:false},student.studentId,true)
  }
  return {a:a.id,b:b.id,book,answer:a.materials[1].book,get,post,choose,lesson,advise,reopen,student}
}

// Keep the application retrieval, answer checks, grading and scheduling live.
// Only the remote model is replaced with a deterministic local response.
function localModel(t){
  const drafts=[]
  delete process.env.DEEPSEEK_API_KEY
  Object.assign(process.env,{AGENT_BASE_URL:'http://127.0.0.1',AGENT_MODEL:'test',AGENT_API_KEY:'test'})
  t.mock.method(globalThis,'fetch',async(url,{body})=>{
    const request=JSON.parse(body)
    const input=JSON.parse(request.messages[1].content)
    const evidence=[{id:9,quote:'向下倾斜时斜率为负'}]
    let result
    if(input.options){
      result={supported:true,complete:true,unique:true,answer:input.options.indexOf('负数')}
    }else{
      drafts.push(input)
      result={text:'切线方向透露了什么信息？',evidence,
        prompt:input.weakness?'导数是什么符号才能使切线向下倾斜？':'切线向下倾斜，斜率的符号是什么？',
        options:['正数','负数','零','无法判断'],answer:1,
        explanation:'向下倾斜时斜率为负。',errors:['符号错误','','概念混淆','遗漏条件']}
    }
    return Response.json({choices:[{message:{content:JSON.stringify(result)}}]})
  })
  return drafts
}

test('switching projects with the same PDF rejects stale reading, grading and guided replies',encoder,async t=>{
  const {a,b,answer,get,choose,lesson,advise}=await setup(t)
  localModel(t)
  await choose(a)
  const read=await lesson(a,'read',{page:3})
  assert.equal(read.record.project,a)
  const quiz=await lesson(a,'quiz')
  await choose(b)
  assert.deepEqual((await get('/books')).progress,[])
  assert.equal((await get('/overview')).bookResume,null)
  assert.match(await advise('planning'),/还没有教材学习记录/)
  await assert.rejects(lesson(a,'read',{page:3}),{status:409})
  await assert.rejects(lesson(b,'grade',{activity:quiz.id,choice:1}),{status:409})
  await assert.rejects(get('/books/'+answer+'/pdf'),{status:409})
  const found=await lesson(b,'search',{linked:true,question:'切线斜率符号'})
  assert.ok(found.context.length)
  assert.ok(found.context.every(block=>block.role==='main'&&block.book!==answer))
  const guide=await lesson(b,'guide')
  assert.ok(guide.id)
  await choose(a)
  await assert.rejects(lesson(a,'reply',{activity:guide.id,question:'向下倾斜'}),{status:409})
  assert.deepEqual((await get('/books')).progress,[read.record])
  await choose(b)
  const progress=(await get('/books')).progress
  assert.equal(progress.length,1)
  assert.equal(progress[0].guides,1)
  assert.equal(progress[0].attempts,0)
  assert.notEqual(progress[0].id,read.record.id)
})

test('same-point mistake histories, due reviews, teacher recommendations and deletion are project-specific',encoder,async t=>{
  let now=Date.parse('2026-05-10T12:00:00+08:00')
  t.mock.method(Date,'now',()=>now)
  const {a,b,book,get,post,choose,lesson,advise,reopen}=await setup(t)
  const drafts=localModel(t)
  const grade=(id,quiz,choice)=>lesson(id,'grade',{activity:quiz.id,choice})
  await choose(a)
  const first=await lesson(a,'quiz')
  const wrongA=await grade(a,first,0)
  assert.equal(wrongA.record.weakness,'符号错误')
  assert.equal(wrongA.record.daysUntil,1)
  assert.match(await advise('memory'),/明天复习.*符号错误/)
  await choose(b)
  assert.match(await advise('memory'),/还没有教材学习记录/)
  // Identical first prompts are allowed across projects. A shared history
  // would reject the second one or inject project A's incorrect answer.
  const second=await lesson(b,'quiz')
  assert.equal(second.prompt,first.prompt)
  assert.equal(drafts.at(-1).weakness,'')
  const wrongB=await grade(b,second,2)
  assert.equal(wrongB.record.weakness,'概念混淆')
  assert.notEqual(wrongA.record.id,wrongB.record.id)
  now+=DAY
  const bAdvice=await advise('planning')
  assert.match(bAdvice,/今天复习.*概念混淆/)
  assert.doesNotMatch(bAdvice,/符号错误/)
  assert.equal((await get('/overview')).bookResume.dueCount,1)
  await choose(a)
  assert.match(await advise('planning'),/今天复习.*符号错误/)
  const reviewA=await lesson(a,'quiz')
  assert.equal(drafts.at(-1).weakness,'符号错误')
  const passedA=await grade(a,reviewA,1)
  assert.equal(passedA.record.daysUntil,3)
  assert.equal(passedA.record.attempts,2)
  assert.equal((await get('/books')).resume.dueCount,0)
  await choose(b)
  assert.equal((await get('/books')).resume.dueCount,1)
  await post('/books/projects/'+a+'/delete')
  await reopen()
  const after=await get('/books')
  assert.deepEqual(new Set(after.projects.map(p=>p.id)),new Set([a,b]))
  assert.equal(after.books.length,2)
  assert.ok(after.books.every(p=>p.health.ready))
  assert.ok(after.books.some(p=>p.id===book))
  assert.deepEqual(after.progress,[{...wrongB.record,daysUntil:0}])
  assert.equal((await get('/overview')).bookResume.project,b)
  assert.equal(await advise('memory'),bAdvice)
  const reviewB=await lesson(b,'quiz')
  assert.equal(drafts.at(-1).weakness,'概念混淆')
  assert.equal((await grade(b,reviewB,1)).record.daysUntil,3)
  assert.equal(drafts.length,4)
})

test('old progress without a project field stays bound to its original standalone book',encoder,async t=>{
  const {a,b,book,student,get,post,choose,advise,lesson}=await setup(t,true)
  const legacy={kind:'book-progress',id:'study-'+book+'-p9',book,...scope,bookTitle:'导数',sectionTitle:'导数与切线',
    topic:'切线斜率',at:Date.now(),page:3,attempts:1,correct:0,guides:0,weakness:'遗漏条件',due:1}
  await student.memory.put(legacy)
  assert.deepEqual((await get('/books')).progress,[])
  await choose(a)
  assert.equal((await get('/overview')).bookResume,null)
  await choose(book)
  assert.match(await advise('memory'),/遗漏条件/)
  assert.equal((await get('/books')).resume.id,legacy.id)
  await choose(b)
  const read=await lesson(b,'read',{page:3})
  assert.notEqual(read.record.id,legacy.id)
  await post('/books/projects/'+book+'/delete')
  assert.deepEqual((await get('/books')).progress,[read.record])
  assert.ok(!(await student.memory.list()).some(r=>r.id===legacy.id))
})
