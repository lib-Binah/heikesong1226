import {test} from 'node:test'
import assert from 'node:assert/strict'
import {retrieve} from './retrieval.mjs'

// Deterministic similarities deliberately rank some distractors above real hits.
// The scope filter mirrors Library.rows; no student profile, model or PDF is read.
function fixture(pages){
  const book={id:'book',chapters:[]},rows=[]
  for(const [page,chapter,section,point,topic,text,semantic=.14] of pages){
    let c=book.chapters.find(c=>c.id===chapter)
    if(!c)book.chapters.push(c={id:chapter,title:'章'+chapter,sections:[]})
    let s=c.sections.find(s=>s.id===section)
    if(!s)c.sections.push(s={id:section,title:'节'+section,points:[]})
    if(!s.points.some(p=>p.id===point))s.points.push({id:point,title:topic})
    rows.push({page,chapter,section,point,text,semantic,id:rows.length+1})
  }
  const db={
    health:()=>({ready:true}),
    rows:scope=>rows.filter(b=>(scope.chapter.id==='all'||scope.chapter.id===b.chapter)&&
      (!scope.section||scope.section.id===b.section)).map(b=>({...b})),
  }
  return (q,chapter='all',section=null)=>retrieve(db,{book,chapter:{id:chapter},section:section&&{id:section}},q,
    {vectorize:texts=>texts.map(()=>[1])})
}

const find=fixture([
  [12,'a','i','p1','第 2 题 · 单调性','设 f 在区间上连续，证明其单调性。'],
  [12,'a','i','p1','','解：先取任意两个不同的点。'],
  [13,'a','i','p1','','再应用拉格朗日中值定理。'],
  [13,'a','i','p1','','所以 f 单调递增。'],
  [13,'a','i','p2','第 12 题 · 数列','12. 求数列的极限。',.99],
  [14,'a','ii','p3','练习','２． 证明数列有界。'],
  [14,'a','ii','p3','','解：分两种情况。'],
  [14,'a','ii','p3','','3. 另一道题目。',.95],
  [15,'b','iii','p4','复习','2.1 是小数，另见第 9 题。',.99],
  [15,'b','iii','p5','第 5 题 · 积分','求积分。'],
  [15,'b','iv','p6','第 5 题 · 级数','判断敛散性。'],
])

test('exact exercise anchors include the stem and cross-page proof, but never question 12',async()=>{
  for(const q of ['PDF 第１２页，第２题怎么证明？','第十三页第二题用了哪个定理？']){
    const r=await find(q)
    assert.equal(r.weak,false)
    assert.equal(r.hits[0].id,1)
    assert.deepEqual(r.context.map(b=>b.id),[1,2,3,4])
    assert.ok(r.hits.every(b=>b.point==='p1'))
    assert.ok(r.dense.every(id=>id<=4))
  }
  const scoped=await find('第2题怎么证明？','a','ii')
  assert.deepEqual(scoped.context.map(b=>b.id),[6,7])
  assert.deepEqual((await find('第十二题')).context.map(b=>b.id),[5])
})

test('duplicate, absent, out-of-scope and conflicting anchors never fall back to another exercise',async()=>{
  for(const args of [['第2题'],['第2题','a'],['第15页第5题'],['第15页第2题'],['第9题'],
    ['第12页第12题'],['第14页','a','i'],['第0页'],['第2题和第3题'],['第12页和第13页']]){
    const result=await find(...args)
    assert.equal(result.weak,true,args[0])
    assert.ok(result.reason)
    assert.deepEqual(result.context,[])
    assert.deepEqual(result.hits,[])
    assert.equal(result.chars,0)
  }
})

test('a page alone never pulls in a neighbouring page and whole-book overviews sample chapters',async()=>{
  const page=await find('PDF 第十二页讲了什么？')
  assert.deepEqual(page.context.map(b=>b.id),[1,2])
  assert.ok(page.hits.every(b=>b.page===12))
  const all=await find('请总结全书')
  assert.ok(all.overview)
  assert.equal(new Set(all.hits.slice(0,2).map(b=>b.chapter)).size,2)
})

test('exercise labels protect numbered proof steps and older multiline blocks are excerpted exactly',async()=>{
  const lookup=fixture([
    [3,'c','s','p','第 4 题 · 极限','证明题。'],
    [4,'c','s','p','','1. 先证明有界。\n2. 再证明收敛。'],
    [5,'c','s','q','习题','12. 前一道\n1. 本题的题干\n解：本题的解析\n2. 后一道'],
  ])
  const labelled=await lookup('第4题')
  assert.deepEqual(labelled.context.map(b=>b.id),[1,2])
  const unlabelled=await lookup('第一题')
  assert.equal(unlabelled.context.length,1)
  assert.equal(unlabelled.context[0].text,'1. 本题的题干\n解：本题的解析')
  assert.equal(unlabelled.hits[0].text,unlabelled.context[0].text)
  assert.equal(unlabelled.hits[0].id,3)
})

test('long solution keeps the question and conclusion in a bounded source context',async()=>{
  const pages=Array.from({length:14},(_,i)=>[40+i,'c','s','p','第 1 题 · 长证明','证'.repeat(340)])
  const r=await fixture(pages)('PDF 第52页第1题')
  assert.equal(r.context[0].id,1)
  assert.equal(r.context.at(-1).id,14)
  assert.ok(r.context.some(b=>b.page===52))
  assert.ok(r.chars<=3200)
  assert.equal(r.chars,r.context.reduce((n,b)=>n+b.text.length,0))
})

test('superscripts, subscripts and adjacent digits remain distinct in lexical ranking',async()=>{
  const symbols=['x2','x²','x₂']
  const lookup=fixture(symbols.map((s,i)=>[1,'c','s','p'+i,'符号','说明 '+s+' 的意义。',.57]))
  for(const symbol of symbols){
    const r=await lookup(symbol)
    assert.equal(r.hits[0].id,symbols.indexOf(symbol)+1)
    assert.ok(r.hits[0].keyword>0)
    assert.ok(r.hits.slice(1).every(b=>b.keyword===0))
  }
})
