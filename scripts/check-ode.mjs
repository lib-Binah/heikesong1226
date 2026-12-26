// Verify this edition offline, without changing the active student's library.
import {DatabaseSync} from 'node:sqlite'
import {existsSync} from 'node:fs'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
import {Library} from '../backend/books/store.mjs'
import {mainHash,answersHash} from '../backend/books/ode.mjs'
import {digest} from '../backend/books/embedding.mjs'
import {createProject,listProjects,setGoal} from '../backend/books/projects.mjs'
import {retrieveProject} from '../backend/books/linked.mjs'

const folder=resolve(process.env.LEARNMIND_DATA_DIR||'.data','catalog')
function pdf(hash,role){
  const file=resolve(folder,hash+'.sqlite')
  assert.ok(existsSync(file),'请先运行 npm run project:index 导入对应版次的教材和习题详解。')
  const db=new DatabaseSync(file,{readOnly:true})
  try{
    const {pdf:bytes}=db.prepare('SELECT pdf FROM books WHERE digest=?').get(hash)
    assert.equal(digest(bytes),hash)
    return {role,bytes,filename:role==='main'?'常微分方程.pdf':'习题详解.pdf'}
  }finally{db.close()}
}
const db=new Library('')
try{
  const project=await createProject(db,{title:'常微分方程',files:[pdf(mainHash,'main'),pdf(answersHash,'answer')]})
  assert.equal(listProjects(db).length,1)
  const [main,answer]=project.materials.map(m=>db.get(m.book))
  const sections=book=>book.chapters.slice(0,8).flatMap(c=>c.sections.map(s=>s.title))
  assert.equal(sections(main).length,26)
  assert.deepEqual(sections(main).slice(1),sections(answer))
  for(const [book,expected] of [[main,249],[answer,128]]){
    const h=db.health(book.id)
    assert.ok(h.intact&&h.ready)
    assert.equal(h.indexedPages,expected)
    assert.equal(h.valid,book.count)
    console.log(book.title,h.valid,'个有效向量，覆盖',h.indexedPages,'页')
  }
  const all={...db.scope(main.id,{chapter:'all'}),project,linked:true}
  async function search(q,scope=all){
    const result=await retrieveProject(db,scope,q)
    console.log(q,result.reason||result.context.map(b=>(b.role==='main'?'教材':'详解')+b.page).join(' '))
    return result
  }
  const q='习题1.2第1题中哪几个微分方程是线性的？'
  const r=await search(q)
  assert.ok(!r.weak)
  for(const [role,page] of [['main',23],['main',24],['answer',1]])
    assert.ok(r.context.some(b=>b.role===role&&b.page===page))
  assert.ok(r.context.every(b=>b.sectionTitle.startsWith('§1.2')))
  assert.ok((await search(q,{...all,linked:false})).context.every(b=>b.book===main.id))
  for(const [query,page] of [['变量分离方程的定义是什么？',26],['一阶线性微分方程的常数变易法',37]]){
    const found=await search(query)
    assert.ok(found.context.some(b=>b.book===main.id&&b.page===page))
  }
  for(const [alias,actual] of [[15,144],[97,226],[128,257]]){
    const hit=await search('习题详解第'+alias+'页讲了什么？')
    assert.ok(hit.hits.some(b=>b.book===answer.id&&b.page===actual))
  }
  const goal={book:main.id,chapter:main.chapters[1].id,section:main.chapters[1].sections[0].id}
  assert.deepEqual(setGoal(db,project.id,goal).goal,goal)
  const selected={...db.scope(main.id,goal),project,linked:true}
  assert.ok((await search(q,selected)).weak)
  assert.ok((await search('教材第61页讲了什么？')).weak)
  console.log('双册目录、题号、跨页、损坏页、检索范围与小节目标均通过')
}finally{db.close()}
