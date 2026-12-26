import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Readable} from 'node:stream'
import {mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {handle} from '../api/index.mjs'
import {booksAction} from './api.mjs'
import {activateProject} from './projects.mjs'
import {Library} from './store.mjs'

function populate(db){
  const sections=[1,2].map(n=>({id:'s'+n,title:'小节'+n,points:[{id:'p'+n,title:'知识点'+n}]}))
  for(const id of ['one','two']){
    const book={id,title:'书'+id,pages:15,pageAliases:{2:14},chapters:[{id:'c',title:'章节',sections}]}
    db.db.prepare("INSERT INTO books VALUES (?,?,?,x'00','','test',0)").run(id,id,JSON.stringify(book))
    // A chapter boundary can appear in the middle of a physical page.
    const add=db.db.prepare("INSERT INTO fragments VALUES (?,?,'c',?,?,?,?,zeroblob(2048))")
    add.run(id,2,'s2','p2',1,'第二节开头')
    add.run(id,1,'s1','p1',1,'第一节结尾')
    add.run(id,3,'s2','p2',14,'补全页')
  }
  db.db.exec(`
    INSERT INTO projects(id,title,created,active) VALUES ('a','甲',1,1),('b','乙',2,0);
    INSERT INTO project_materials VALUES ('a','one','main',0),('b','two','main',0),('b','one','answer',1);
  `)
}

test('page prefetch spans section boundaries, retains physical PDF pages and leaves progress and quizzes untouched',async t=>{
  const db=new Library()
  t.after(()=>db.close())
  populate(db)
  const student={library:db,bookActivity:{mode:'quiz',project:'a',assisted:false}}
  const changes=()=>db.db.prepare('SELECT total_changes() AS n').get().n
  const before=changes()
  const {pages}=await booksAction(student,'POST','/books/one/pages',{project:'a',pages:[14,2,1]})
  assert.deepEqual(pages.map(p=>p.page),[14,2,1])
  assert.equal(pages[0].blocks[0].text,'补全页')
  assert.deepEqual(pages[1].blocks,[])
  assert.deepEqual(pages[2].blocks.map(b=>[b.id,b.section,b.topic]),[[1,'s1','知识点1'],[2,'s2','知识点2']])
  for(const b of pages[2].blocks){
    assert.equal(b.role,'main')
    assert.equal(b.book,'one')
    assert.equal(b.bookTitle,'书one')
    assert.ok(!Object.hasOwn(b,'embedding'))
  }
  assert.equal(changes(),before)
  assert.equal(student.bookActivity.assisted,false)
  assert.equal(student.readSync,undefined)
})

test('page batches reject stale projects, unlinked materials and invalid page lists',async t=>{
  const db=new Library()
  t.after(()=>db.close())
  populate(db)
  const request=(project,pages,book='one')=>booksAction({library:db},'POST','/books/'+book+'/pages',{project,pages})
  for(const pages of [null,'1',[],Array(13).fill(1),[1,0],[2.5],['1'],[16]]){
    await assert.rejects(request('a',pages),{status:400})
  }
  assert.equal((await request('a',Array.from({length:12},(_,i)=>i+1))).pages.length,12)
  await assert.rejects(request(undefined,[1]),{status:400})
  await assert.rejects(request('a',[1],'two'),{status:409})
  await assert.rejects(request('b',[1]),{status:409})
  activateProject(db,'b')
  await assert.rejects(request('a',[1]),{status:409})
  assert.equal((await request('b',[1])).pages[0].blocks[0].role,'answer')
})

test('an in-flight AI request does not block local page prefetch',{timeout:4000},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'learnmind-prefetch-'))
  const previous=process.env.LEARNMIND_DATA_DIR
  process.env.LEARNMIND_DATA_DIR=dir
  let shelf
  t.after(async()=>{
    shelf?.close()
    if(previous===undefined)delete process.env.LEARNMIND_DATA_DIR
    else process.env.LEARNMIND_DATA_DIR=previous
    await rm(dir,{recursive:true,force:true})
  })
  // Exercise the real session queue without a network listener or model.
  const started=Promise.withResolvers(),release=Promise.withResolvers()
  delete process.env.DEEPSEEK_API_KEY
  Object.assign(process.env,{AGENT_BASE_URL:'http://127.0.0.1',AGENT_MODEL:'test',AGENT_API_KEY:'test'})
  t.mock.method(globalThis,'fetch',async()=>{
    started.resolve()
    await release.promise
    return Response.json({choices:[{message:{content:'已回答'}}]})
  })
  let cookie
  async function call(url,body){
    const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[])
    Object.assign(req,{url:'/api'+url,method:body?'POST':'GET',headers:{cookie,'content-type':'application/json'}})
    const res={statusCode:200,setHeader(k,v){if(k==='Set-Cookie')cookie=v.split(';')[0]},end(v){this.value=JSON.parse(v)}}
    await handle(req,res)
    assert.equal(res.statusCode,200,res.value.error)
    return res.value
  }
  t.mock.method(Library.prototype,'list',function(){
    populate(this)
    shelf=this
    activateProject(this,'a')
    return []
  },{times:1})
  await call('/sessions',{mode:'temporary',seeded:false})
  await call('/books')
  const waiting=call('/teacher-questions',{role:'math',question:'如何学习导数？'})
  try{
    await started.promise
    const {pages}=await call('/books/one/pages',{project:'a',pages:[14]})
    assert.equal(pages[0].blocks[0].text,'补全页')
  }finally{release.resolve()}
  await waiting
})
