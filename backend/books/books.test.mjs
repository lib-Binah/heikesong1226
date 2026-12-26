import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {segment,markdown} from './chapters.mjs'
import {parsePDF} from './pdf.mjs'
import {verifyEvidence,targetFor,activityView,teach} from './tutor.mjs'
import {modelDir} from './embedding.mjs'
import {Library} from './store.mjs'
import {bookResume} from './api.mjs'
import {dayOf} from '../teaching/reviews.mjs'

const sheet=(page,...strings)=>({page,lines:strings.map(text=>({text}))})

test('same-page boundaries, continuation, Chinese radicals and formula symbols survive Markdown export',()=>{
  const book=segment([
    sheet(1,'第一章 函数','1.1 正整次幂','【定义】y=x² 的图像。','1.2 图像','【平移】把图像向上'),
    sheet(2,'平移⼀个单位。','第二章 直线','第一节 位置','【斜率】两点的横坐标不同。')
  ],'练习册')
  assert.deepEqual(book.chapters.map(c=>c.sections.length),[2,1])
  assert.deepEqual(book.blocks.map(b=>[b.page,b.section,b.point]),[[1,'s1','p1'],[1,'s2','p2'],[2,'s2','p2'],[2,'s3','p3']])
  const md=markdown(book,book.blocks)
  assert.match(md,/## 第一章函数/)
  assert.match(md,/### 1.2 图像/)
  assert.equal(md.match(/#### 平移/g).length,1)
  assert.match(md,/PDF page 2 · block 3 -->\n平移一个单位。/)
  assert.match(md,/y=x²/)
})

test('bookmarks, table of contents, repeated headers, long lines and a footer in separate fragments',()=>{
  const pages=[sheet(1,'我的讲义'),{...sheet(2,'目录','Photosynthesis .... 4'),toc:true}]
  for(let i=3;i<=6;i++)pages.push(sheet(i,'作者姓名','Chapter of interest','Body section','【实验】'+('名称与条件。'.repeat(130)),'第 页，共 页',String(i)+' 6'))
  const opening=pages[2].lines
  opening[1].level=1
  opening[2].level=2
  for(const p of pages.slice(3))p.lines.splice(1,2)
  const result=segment(pages,'实验手册')
  assert.equal(result.chapters.length,2)
  assert.equal(result.chapters[0].cover,true)
  assert.equal(result.chapters[1].sections[0].title,'Body section')
  assert.ok(result.blocks.every(b=>b.text.length<=340))
  assert.equal(result.blocks.map(b=>b.text).join('').match(/名称与条件。/g).length,520)
  assert.doesNotMatch(markdown(result,result.blocks),/作者姓名|共页|Photosynthesis/)
})

test('invalid and textless input do not create an empty index',async()=>{
  await assert.rejects(()=>parsePDF(Buffer.from('hello'),'不是 PDF'),{status:422})
  await assert.rejects(()=>parsePDF(Buffer.from('%PDF-1.4 invalid'),'损坏'),{status:422})
  assert.equal(segment([sheet(1,'1')],'空').blocks.length,0)
})

test('grounding preserves exact math and resolves renumbered references only with unique evidence',()=>{
  const blocks=[{id:14,text:'定义在区间上。函数值为 x² + 1。',page:3},{id:18,text:'定义在区间上。求和公式与上例相同。',page:4}]
  const evidence=(id,quote)=>verifyEvidence([{id,quote}],blocks)
  assert.equal(evidence(0,'函数值为x²+1')[0].page,3)
  assert.equal(evidence(2,'定义在区间上'),null)
  assert.equal(evidence(14,'定义在区间上')[0].page,3)
  assert.equal(evidence(14,'函数值为x2+1'),null)
  assert.equal(evidence(18,'导数等于一'),null)
  assert.equal(verifyEvidence([],blocks),null)
  assert.equal(verifyEvidence([{id:14,quote:'定义在区间上'},{id:18,quote:'没有给出的定义'}],blocks),null)
})

test('due points have priority only in the selected scope, and answer data is withheld',()=>{
  const today=dayOf(Date.now())
  const chapter={id:'c1',sections:[{id:'s1',points:[{id:'p1'},{id:'p2'}]},{id:'s2',points:[{id:'p3'}]}]}
  const rows=[{kind:'book-progress',point:'p1',at:11,attempts:2},{kind:'book-progress',point:'p3',at:10,due:today}]
  assert.equal(targetFor({chapter},rows,today).id,'p3')
  assert.equal(targetFor({chapter,section:chapter.sections[0]},rows,today).id,'p2')
  assert.equal(bookResume([...rows,{kind:'attempt',at:20}]).point,'p3')
  const quiz=activityView({id:'q',mode:'quiz',prompt:'?',focus:{title:'topic'},answer:2,explanation:'abc',sources:[{id:4}],errors:['n']})
  assert.equal(quiz.answer,undefined)
  assert.equal(quiz.sources,undefined)
  assert.equal(quiz.explanation,undefined)
})

test('weak queries never reach the model, unsupported answers, ambiguous choices and digit-only edits stay blocked',{
  skip:existsSync(join(modelDir,'model_quantized.onnx'))?false:'run npm run rag:setup first'
},async t=>{
  const db=new Library()
  t.after(()=>db.close())
  const {book}=await db.import(await readFile(new URL('../../output/pdf/learnmind-sample.pdf',import.meta.url)),'测试教材')
  const scope=db.scope(book.id,{chapter:'c1',section:'s2',point:'p9'})
  const focus=targetFor(scope,[],1)
  const params={db,scope,focus,difficulty:'基础'}
  const evidence=[{id:9,quote:'向下倾斜时斜率为负'}]
  let calls=0
  const out=await teach({...params,mode:'ask',question:'恐龙在什么时候灭绝？',complete:()=>{calls++;return {insufficient:true}}})
  assert.equal(calls,0)
  assert.equal(out.insufficient,true)
  const unsupported=async(s,input,signal,review)=>{
    calls++
    return review?{supported:false,complete:true}:{text:'正数和负数没有区别。',evidence}
  }
  await assert.rejects(()=>teach({...params,mode:'ask',question:'切线斜率为负意味着什么？',complete:unsupported}),{status:422})
  assert.equal(calls,4)
  let number=3,unique=false,reviews=0
  const create=async(system,input,signal,review)=>{
    if(review){
      reviews++
      assert.equal(input.answer,undefined)
      assert.equal(Boolean(input.explanation),reviews===4)
      return {supported:true,complete:true,unique,answer:input.options.indexOf('向下')}
    }
    return {prompt:'在横坐标为'+number+'的位置导数为负，切线如何倾斜？',options:['向上','向下','水平','竖直'],
      answer:1,evidence,explanation:'负斜率向下倾斜。'}
  }
  const quiz=history=>teach({...params,mode:'quiz',history,complete:create})
  await assert.rejects(()=>quiz([]),{status:422})
  assert.equal(reviews,2)
  unique=true
  const first=await quiz([])
  assert.equal(reviews,4)
  number=9
  await assert.rejects(()=>quiz([first.key]),{status:422})
  assert.equal(reviews,4)
})
