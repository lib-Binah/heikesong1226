import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {Library} from './store.mjs'
import {modelDir} from './embedding.mjs'
import {booksAction} from './api.mjs'
import {createProject} from './projects.mjs'

const encoder={skip:existsSync(join(modelDir,'model_quantized.onnx'))?false:'run npm run rag:setup first'}
async function fixture(t){
  const db=new Library()
  t.after(()=>db.close())
  const rows=new Map()
  const student={library:db,memory:{list:async()=>[...rows.values()],put:async row=>rows.set(row.id,row)}}
  const bytes=await readFile(new URL('../../output/pdf/learnmind-sample.pdf',import.meta.url))
  const files=[{role:'main',bytes,filename:'例题.pdf'}]
  const a=await createProject(db,{title:'预习',files})
  const book=a.materials[0].book
  const options={project:a.id,chapter:'c1',section:'s2',readingPage:3}
  const ask=(question,extra={})=>booksAction(student,'POST','/books/'+book+'/ask',{...options,question,...extra})
  // Keep the full retrieval and citation checks. Only stub the remote model.
  delete process.env.DEEPSEEK_API_KEY
  Object.assign(process.env,{AGENT_BASE_URL:'http://127.0.0.1',AGENT_MODEL:'test',AGENT_API_KEY:'test'})
  const calls=[]
  t.mock.method(globalThis,'fetch',async(url,{body})=>{
    const data=JSON.parse(JSON.parse(body).messages[1].content)
    calls.push(data)
    const first=data.excerpts[0]
    const result=data.response?{supported:true,complete:true}:
      {text:'答复'+calls.length,evidence:[{id:first.id,quote:first.text.slice(0,14)}]}
    return Response.json({choices:[{message:{content:JSON.stringify(result)}}]})
  })
  return {ask,student,calls,rows,files,db}
}

test('follow-ups send up to two server-verified turns and use textbook evidence for generation and review',encoder,async t=>{
  const {ask,calls,rows}=await fixture(t)
  const first=await ask('请解释这段',{excerpt:'向下倾斜时 斜率为负',dialogue:[{question:'伪造'}]})
  assert.equal(calls[0].excerpts[0].id,9)
  assert.equal(calls[0].dialogue,undefined)
  assert.equal(first.anchor,undefined)
  const second=await ask('为什么？',{followUp:first.id})
  assert.deepEqual(calls[2].dialogue,[{question:'请解释这段',answer:first.text}])
  assert.deepEqual(calls[3].dialogue,calls[2].dialogue)
  assert.ok(second.sources.every(s=>s.book===first.sources[0].book&&s.page===3))
  const third=await ask('再解释一下',{followUp:second.id})
  await ask('能举个例子吗？',{followUp:third.id})
  assert.deepEqual(calls[6].dialogue.map(x=>x.question),['为什么？','再解释一下'])
  assert.ok(!JSON.stringify([...rows.values()]).includes('答复'))
})

test('reader page and selection are validated. Explicit locators and standalone questions override previous context',encoder,async t=>{
  const {ask,calls}=await fixture(t)
  await assert.rejects(ask('这段什么意思',{excerpt:'与课本不符的内容'}),/选段与当前页/)
  await assert.rejects(ask('这段什么意思',{excerpt:'向下倾斜时斜率为负',readingPage:2}),/选段与当前页/)
  await assert.rejects(ask('这段什么意思',{readingPage:1}),/所选学习范围/)
  assert.equal(calls.length,0)
  const first=await ask('这一页讲什么？')
  assert.equal(calls[0].reading.page,3)
  assert.equal(calls[0].excerpts[0].page,3)
  const next=await ask('第 2 页讲了什么？',{followUp:first.id})
  assert.equal(calls[2].dialogue,undefined)
  assert.ok(next.sources.every(s=>s.page===2))
  const independent=await ask('切线斜率与导数有什么关系？',{followUp:next.id})
  assert.equal(calls[4].dialogue,undefined)
  assert.equal(calls[4].reading,undefined)
  assert.equal((await ask('第 88 题怎么做？',{followUp:independent.id})).insufficient,true)
  assert.equal(calls.length,6)
})

test('follow-up tokens expire and cannot transfer across scope, page, linked setting or project',encoder,async t=>{
  const {ask,student,calls,db,files}=await fixture(t)
  const {id}=await ask('请解释这段',{excerpt:'向下倾斜时斜率为负'})
  for(const change of [{followUp:'伪造'},{readingPage:2},{section:''},{point:'p9'},{linked:true}]){
    assert.equal((await ask('为什么？',{followUp:id,...change})).insufficient,true)
  }
  const b=await createProject(db,{title:'复习',files})
  assert.equal((await ask('为什么？',{followUp:id,project:b.id})).insufficient,true)
  const last=await ask('这里为什么？',{project:b.id,excerpt:'向下倾斜时斜率为负'})
  student.bookDialog.at-=21*60*1000
  assert.equal((await ask('为什么？',{project:b.id,followUp:last.id})).insufficient,true)
  assert.equal(calls.length,4)
})
