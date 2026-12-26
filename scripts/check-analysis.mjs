// Offline acceptance checks for this edition. No student profile or AI key.
import {existsSync,readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
import {Library} from '../backend/books/store.mjs'
import {retrieve} from '../backend/books/retrieval.mjs'
import {digest} from '../backend/books/embedding.mjs'

const hash='5db3fb7d9d3f4d50c5b9ced9b7d7104e438dae546f7595761dbef8f0d10a96ce'
const file=resolve(process.env.LEARNMIND_DATA_DIR||'.data','catalog',hash)
assert.ok(existsSync(file+'.sqlite'),'请先用 npm run rag:index 导入对应版本的数学分析习题解答')
const db=new Library(file+'.sqlite')
try{
  const [book]=db.list()
  assert.equal(digest(db.file(book.id,'pdf')),hash)
  const health=db.health(book.id)
  assert.ok(health.ready)
  assert.equal(health.indexedPages,285)
  assert.equal(book.chapters.length,22)
  const all=db.scope(book.id,{chapter:'all'})
  const rows=db.rows(all)
  const md=readFileSync(file+'.md','utf8')
  assert.equal(db.file(book.id,'markdown'),md)
  assert.equal(md.match(/<!-- PDF page /g).length,rows.length)
  assert.doesNotMatch(md,/[\ufffd\ue000-\uf8ff]|khdaw/)
  assert.equal(md.match(/平台校注（非教材原文）/g).length,3)
  assert.equal(book.ocr.length,0)
  const queries=[
    [1,'不等式'],[15,'前四项'],[42,'下确界'],[50,'割线'],[76,'费尔马'],
    [104,'不定积分'],[117,'定积分的定义'],[129,'图形面积'],[142,'极限'],[160,'广义积分'],
    [176,'一致收敛'],[194,'富里埃'],[204,'充要条件'],[210,'偏导数'],[229,'极值'],
    [236,'隐函数存在定理'],[240,'含参变量'],[243,'广义积分'],[249,'中值定理'],
    [251,'二次积分'],[264,'曲线积分'],[273,'格林公式']
  ]
  for(const [index,[page,term]] of queries.entries()){
    const q='PDF 第 '+page+' 页'+(page===117?'':'第 1 题')+'的'+term
    const r=await retrieve(db,all,q)
    assert.ok(!r.weak&&r.context.length,q+' '+r.reason)
    assert.equal(r.hits[0].page,page,q)
    assert.ok(r.context.every(b=>b.chapter===book.chapters[index].id),q)
    assert.ok(r.context.some(b=>(b.chapterTitle+b.sectionTitle+b.text).includes(term)),q)
    assert.ok(r.chars<=3200)
  }
  console.log('章节与页码定位通过',queries.length)
  const open=[
    ['怎样用数学归纳法证明绝对值不等式',2],['下确界为何是唯一的',42],
    ['如何求隐函数在给定点的切线方程和法线方程',64],
    ['利用拉格朗日公式证明不等式',78],['怎样证明不定积分的线性换元公式',104],
    ['平面点列收敛与两个坐标分量各自收敛的关系',204],
    ['怎么把二重积分化为二次积分',251],['求向量沿螺线所作的功',284]
  ]
  let top=0,recall=0
  for(const [q,page] of open){
    const r=await retrieve(db,all,q)
    const first=r.hits[0]?.page
    const cited=r.context.some(b=>b.page===page)
    top+=Number(first===page);recall+=Number(cited)
    console.log(q,'期望页',page,'首条',first,'入选上下文',cited)
  }
  console.log({queries:open.length,top,recall})
  assert.equal(recall,open.length,'语义检索漏掉了预期页面')
  assert.ok(top>=7,'语义首条命中率下降')
  const span=await retrieve(db,all,'PDF 第1页第1题')
  assert.deepEqual([...new Set(span.context.map(b=>b.page))],[1,2])
  assert.ok(span.context.some(b=>b.text.includes('1/(x + 2)')))
  assert.ok(span.context.some(b=>b.text.includes('0 ≤ cos x ≤ 1/2')))
  assert.equal((await retrieve(db,all,'第285页')).hits[0].page,285)
  for(const q of ['第1题怎么做','第286页第1题','第42页第999题','恐龙何时灭绝','什么是光合作用']){
    const result=await retrieve(db,all,q)
    assert.ok(result.weak&&!result.context.length,q)
  }
  const wrong=db.scope(book.id,{chapter:book.chapters[1].id})
  assert.ok((await retrieve(db,wrong,'第42页第1题')).weak)
  console.log('原件、Markdown、向量、跨页、越界、重号与无关查询验证通过')
}finally{db.close()}
