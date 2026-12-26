import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Library} from './store.mjs'
import {retrieveProject} from './linked.mjs'

// These faux books deliberately reuse local point/block IDs but disagree
// about physical page numbers, chapter IDs and ordering of sections.
function fixture(){
  const books=new Map(),rows=new Map(),accessed=[]
  let embeddings=0
  function add(id,chapter,section,number,page,text){
    if(!books.has(id)){
      books.set(id,{id,title:'书名'+id,chapters:[]})
      rows.set(id,[])
    }
    const b=books.get(id),list=rows.get(id)
    let c=b.chapters.find(c=>c.title===chapter)
    if(!c)b.chapters.push(c={id:id+'C'+b.chapters.length,title:chapter,sections:[]})
    let s=c.sections.find(s=>s.title===section)
    if(!s)c.sections.push(s={id:id+'S'+c.sections.length,title:section,points:[]})
    const pid='p'+number+(s===c.sections[0]?'':'-'+s.id)
    let p=s.points.find(p=>p.id===pid)
    if(!p)s.points.push(p={id:pid,title:'第 '+number+' 题 · '+id})
    list.push({id:list.length+1,page,chapter:c.id,section:s.id,point:p.id,text,semantic:.77})
  }
  add('T','第二章 初等解法','§2.1 变量分离',1,20,'试用变量分离法。')
  add('A','第2章 初等解法','习题 2.1',1,5,'解答过程。')
  add('A','第2章 初等解法','习题 2.1',1,6,'代回原式。')
  add('A','第2章 初等解法','§2.2 线性方程',1,20,'同号陷阱。')
  add('A','第2章 初等解法','§2.2 线性方程',2,21,'另一个小节。')
  add('R','第二章 初等解法','§2.1 不相关主题',1,20,'参考资料小节标题冲突。')
  add('X','第二章 初等解法','§2.1 变量分离',1,20,'其他项目。')
  const project={id:'project1',materials:[{book:'T',role:'main'},{book:'A',role:'answer'},{book:'R',role:'reference'}]}
  const db={
    get:id=>books.get(id),scope:Library.prototype.scope,health:()=>({ready:true}),
    rows(scope){
      accessed.push(scope.book.id)
      return rows.get(scope.book.id).filter(b=>(scope.chapter.id==='all'||b.chapter===scope.chapter.id)&&
        (!scope.section||b.section===scope.section.id)&&(!scope.point||b.point===scope.point.id)).map(b=>({...b}))
    }
  }
  function find(q,{id='T',all=false,point,linked=true}={}){
    const c=db.get(id).chapters[0]
    const scope=db.scope(id,all?{chapter:'all'}:{chapter:c.id,section:c.sections[0].id,point})
    return retrieveProject(db,{...scope,linked,project},q,{vectorize:q=>{embeddings++;return q.map(()=>[1])}})
  }
  return {add,find,accessed,project,embeddings:()=>embeddings}
}

test('related material has to be in the project, aligned and explicitly enabled',async()=>{
  const {find,accessed,project,embeddings}=fixture()
  project.materials.push({book:'A',role:'answer'})
  const r=await find('第一题怎么解？',{point:'p1'})
  assert.deepEqual(accessed,['T','A'])
  assert.equal(embeddings(),1)
  assert.equal(r.searched,3)
  for(const blocks of [r.hits,r.context]){
    assert.equal(blocks.length,3)
    assert.deepEqual(blocks.filter(b=>b.id===1).map(b=>b.book).sort(),['A','T'])
    for(const b of blocks){
      assert.equal(b.bookTitle,'书名'+b.book)
      assert.equal(b.role,b.book==='A'?'answer':'main')
    }
  }
  assert.deepEqual((await find('第 1 题',{linked:false})).context.map(b=>b.book),['T'])
  await assert.rejects(find('第 1 题',{id:'X'}),{status:403})
})

test('PDF locators are per volume, including explicit answer and textbook locators',async()=>{
  const {find}=fixture()
  for(const q of ['配套答案第 5 页','习题详解中的 PDF 第五页','答案册第５页']){
    const r=await find(q)
    assert.deepEqual(r.context.map(b=>[b.book,b.page]),[['A',5]])
  }
  assert.deepEqual((await find('教材第 20 页',{id:'A'})).context.map(b=>b.book),['T'])
  assert.deepEqual((await find('第20页第1题答案',{all:true})).context.map(b=>b.book),['T'])
  assert.equal((await find('答案第 20 页')).weak,true)
  assert.equal((await find('答案第 5 页',{linked:false})).weak,true)
  assert.equal((await find('答案第 5 页和教材第 5 页')).weak,true)
  assert.equal((await find('参考书第20页')).weak,true)
})

test('whole project can query all materials but ambiguous exercise numbers never mix',async()=>{
  const {find,add}=fixture()
  assert.deepEqual(new Set((await find('变量分离方法',{all:true})).context.map(b=>b.book)),new Set(['T','A','R']))
  assert.equal((await find('第一题',{all:true})).weak,true)
  add('T','第二章 初等解法','§2.1 变量分离',2,22,'第2题。')
  const mismatch=await find('第2题',{all:true})
  assert.equal(mismatch.weak,true)
  assert.deepEqual(mismatch.context,[])
  assert.deepEqual((await find('第2题')).context.map(b=>b.book),['T'])
  assert.equal((await find('第88题')).weak,true)
})

test('explicit chapter or numbered section narrows a project but never widens the UI selection',async()=>{
  const {find}=fixture()
  for(const q of ['习题 2.1 第1题','第二章第一节的第一题','§２.１ 第 1 题','第2.1节第1题']){
    const r=await find(q,{all:true})
    assert.equal(r.weak,false,q)
    assert.deepEqual(r.context.map(b=>b.page).sort((a,b)=>a-b),[5,6,20])
  }
  for(const q of ['第二章第二节第1题','习题 2.2 第1题','第一章习题2.1第1题']){
    const r=await find(q)
    assert.ok(r.weak&&r.context.length===0&&r.reason)
  }
})

test('long matching exercises preserve both stems and conclusions under one global limit',async()=>{
  const {find,add}=fixture()
  for(let i=0;i<20;i++){
    add('T','第二章 初等解法','§2.1 变量分离',1,21+i,'长'.repeat(338)+i)
    add('A','第2章 初等解法','习题 2.1',1,7+i,'解'.repeat(338)+i)
  }
  const r=await find('第一题')
  assert.ok(r.chars<=3200&&r.context.length<=10&&r.hits.length<=6)
  assert.equal(r.chars,r.context.reduce((a,b)=>a+b.text.length,0))
  assert.equal(r.context.filter(b=>b.text.endsWith('19')).length,2)
  assert.equal(r.context.filter(b=>b.id===1).length,2)
})
