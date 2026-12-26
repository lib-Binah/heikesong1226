import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomBytes} from 'node:crypto'
import {createServer} from 'node:http'
import {setTimeout as wait} from 'node:timers/promises'
import {handle} from '../api/index.mjs'
import {Library} from './store.mjs'
import {buildCatalog} from './catalog.mjs'
import {modelDir,digest} from './embedding.mjs'
import {createProject,listProjects,currentProject,setGoal,activateProject,deleteProject,importProjectLink} from './projects.mjs'

const encoder={skip:existsSync(join(modelDir,'model_quantized.onnx'))?false:'run npm run rag:setup first'}
async function setup(t){
  const previous=process.env.LEARNMIND_DATA_DIR
  const dir=await mkdtemp(join(tmpdir(),'learnmind-test-projects-'))
  process.env.LEARNMIND_DATA_DIR=dir
  t.after(async()=>{
    if(previous===undefined)delete process.env.LEARNMIND_DATA_DIR
    else process.env.LEARNMIND_DATA_DIR=previous
    await rm(dir,{recursive:true,force:true})
  })
  const bytes=await readFile(new URL('../../output/pdf/learnmind-sample.pdf',import.meta.url))
  // Distinguishable binary fixtures with the same valid PDF chapter IDs.
  const main={role:'main',bytes,filename:'教材.pdf'}
  const answer={role:'answer',bytes:Buffer.concat([bytes,Buffer.from('\n')]),filename:'配套详解.pdf'}
  return {dir,main,answer}
}

test('project inputs validate the main material, file count, roles and link syntax',async t=>{
  const {main,answer}=await setup(t)
  const db=new Library()
  t.after(()=>db.close())
  for(const files of [[],[answer],[main,main],[main,{...answer,role:'admin'}],[main,...Array(8).fill(answer)]]){
    await assert.rejects(createProject(db,{title:'无效',files}),{status:400})
  }
  for(const token of ['../','a'.repeat(63),'a'.repeat(64),{},null]){
    await assert.rejects(importProjectLink(db,token),{status:404})
  }
  assert.equal(currentProject(db),null)
})

test('project import publishes all materials atomically and rolls back on late failure',encoder,async t=>{
  const {main,answer}=await setup(t)
  const db=new Library()
  t.after(()=>db.close())
  const verifyInvisible=()=>{
    assert.deepEqual(db.list(),[])
    assert.deepEqual(listProjects(db),[])
  }
  const title='完整项目'
  await assert.rejects(createProject(db,{title,files:[main,{...answer,bytes:Buffer.from('damaged')}]},verifyInvisible),{status:422})
  await assert.rejects(createProject(db,{title,files:[main,{...main,role:'reference'}]}),{status:400})
  verifyInvisible()
  db.db.exec("CREATE TRIGGER fail_material BEFORE INSERT ON project_materials WHEN NEW.role='answer' BEGIN SELECT RAISE(ABORT,'simulate failure'); END")
  await assert.rejects(createProject(db,{title,files:[main,answer]},verifyInvisible),/simulate failure/)
  verifyInvisible()
  db.db.exec('DROP TRIGGER fail_material')
  const project=await createProject(db,{title,files:[answer,main]},verifyInvisible)
  assert.deepEqual(listProjects(db),[project])
  assert.deepEqual(project.materials.map(m=>m.role),['answer','main'])
  assert.equal(db.list().length,2)
  for(const {book} of project.materials)assert.ok(db.health(book).ready)
})

test('legacy IDs, shared sources, goals, rebuild and active selection survive reopen and deletion',encoder,async t=>{
  const {dir,main,answer}=await setup(t)
  const path=join(dir,'library.sqlite')
  let db=new Library(path)
  t.after(()=>db.close())
  const legacy=(await db.import(main.bytes,'单册')).book.id
  const a=await createProject(db,{title:'甲',files:[main,answer]})
  const b=await createProject(db,{title:'乙',files:[main]})
  assert.equal(listProjects(db).length,3)
  assert.equal(db.list().length,2)
  assert.deepEqual(a.materials[0],{role:'main',book:legacy})
  assert.equal(b.materials[0].book,legacy)
  assert.notEqual(a.id,b.id)
  assert.notEqual(a.id,legacy)
  assert.equal(currentProject(db).id,b.id)
  const goal={book:legacy,chapter:'c1',section:'s2'}
  assert.deepEqual(setGoal(db,a.id,goal).goal,goal)
  assert.equal(setGoal(db,legacy,{book:legacy,chapter:'c1'}).goal.section,'')
  for(const bad of [{...goal,book:a.materials[1].book},{...goal,section:'s999'},{...goal,chapter:'all'},{...goal,point:'p1'}]){
    assert.throws(()=>setGoal(db,b.id,bad),{status:400})
  }
  assert.throws(()=>activateProject(db,'bad'),{status:404})
  assert.equal(currentProject(db).id,b.id)
  assert.equal(currentProject(db).goal,null)
  activateProject(db,a.id)
  await db.import(main.bytes,'单册',()=>{},legacy)
  db.close()
  db=new Library(path)
  assert.deepEqual(currentProject(db),{...a,goal})
  assert.equal(setGoal(db,a.id,null).goal,null)
  deleteProject(db,a.id)
  assert.equal(db.list().length,1)
  assert.ok(db.health(legacy).ready)
  assert.equal(currentProject(db).id,b.id)
  deleteProject(db,b.id)
  assert.equal(currentProject(db).id,legacy)
  assert.equal(currentProject(db).goal.chapter,'c1')
  deleteProject(db,legacy)
  assert.equal(currentProject(db),null)
  assert.equal(db.list().length,0)
})

test('private project links reactivate a learner copy and never share learner identities',encoder,async t=>{
  const {dir,main,answer}=await setup(t)
  const db=new Library(),other=new Library()
  t.after(()=>{db.close();other.close()})
  const files=[]
  for(const f of [main,answer]){
    files.push({role:f.role,token:(await buildCatalog(f.bytes,f.filename)).token})
  }
  const token=randomBytes(32).toString('hex')
  await writeFile(join(dir,'catalog',digest(token)+'.project'),JSON.stringify({title:'学习项目',files}))
  const imported=await importProjectLink(db,token)
  assert.equal(listProjects(db).length,1)
  assert.equal(imported.materials.length,2)
  const goal={book:imported.materials[0].book,chapter:'c1',section:'s2'}
  setGoal(db,imported.id,goal)
  await createProject(db,{title:'另一项目',files:[main]})
  assert.deepEqual(await importProjectLink(db,token),{...imported,goal})
  assert.equal(currentProject(db).id,imported.id)
  assert.equal(listProjects(db).length,2)
  const separate=await importProjectLink(other,token)
  assert.notEqual(separate.id,imported.id)
  assert.equal(separate.goal,null)
  assert.throws(()=>activateProject(other,imported.id),{status:404})
  deleteProject(db,imported.id)
  const replaced=await importProjectLink(db,token)
  assert.notEqual(replaced.id,imported.id)
  assert.equal(replaced.goal,null)
  assert.equal(listProjects(other).length,1)
})

test('multipart accepts real bytes in file order and rejects ambiguous material metadata',encoder,async t=>{
  const {main,answer}=await setup(t)
  const server=createServer(handle)
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  const base='http://127.0.0.1:'+server.address().port+'/api/'
  const session=await fetch(base+'sessions',{method:'POST',headers:{'content-type':'application/json'},body:'{"mode":"temporary"}'})
  assert.equal(session.status,200)
  const headers={cookie:session.headers.get('set-cookie').split(';')[0]}
  const upload=(roleList,extra=false)=>{
    const body=new FormData()
    body.append('title','数学与习题')
    body.append('roles',JSON.stringify(roleList))
    for(const f of [answer,main])body.append('files',new Blob([f.bytes],{type:'application/pdf'}),f.filename)
    if(extra)body.append('token','a'.repeat(64))
    return fetch(base+'books/projects',{method:'POST',headers,body})
  }
  assert.equal((await upload(['main'])).status,400)
  assert.equal((await upload(['main','main'])).status,400)
  assert.equal((await upload(['answer','main'],true)).status,400)
  const ok=await upload(['answer','main'])
  assert.equal(ok.status,200)
  const {jobId}=await ok.json()
  let job
  for(let i=0;i<100;i++){
    job=(await (await fetch(base+'books/import',{headers})).json()).job
    if(job?.state!=='running')break
    await wait(50)
  }
  assert.equal(job.id,jobId)
  assert.equal(job.state,'done',job.error)
  const {books,projects}=await (await fetch(base+'books',{headers})).json()
  assert.equal(books.length,2)
  assert.equal(projects.length,1)
  assert.equal(projects[0].title,'数学与习题')
  assert.equal(projects[0].id,job.projectId)
  assert.deepEqual(projects[0].materials.map(m=>m.role),['answer','main'])
  assert.equal(books.find(b=>b.id===job.bookId).title,'教材')
  for(const [i,m] of projects[0].materials.entries()){
    const pdf=await fetch(base+'books/'+m.book+'/pdf',{headers})
    assert.equal(digest(Buffer.from(await pdf.arrayBuffer())),digest([answer,main][i].bytes))
  }
})
