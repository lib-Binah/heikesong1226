import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {start,action} from '../api/learning.mjs'
import {modelDir} from './embedding.mjs'
import {createProject} from './projects.mjs'
import {library} from './store.mjs'

const encoder={skip:existsSync(join(modelDir,'model_quantized.onnx'))?false:'run npm run rag:setup first'}

async function setup(t){
  const dir=await mkdtemp(join(tmpdir(),'learnmind-shared-'))
  const previous=process.env.LEARNMIND_DATA_DIR
  const students=new Set()
  process.env.LEARNMIND_DATA_DIR=dir
  t.after(async()=>{
    for(const s of students)s.library?.close()
    if(previous===undefined)delete process.env.LEARNMIND_DATA_DIR
    else process.env.LEARNMIND_DATA_DIR=previous
    await rm(dir,{recursive:true,force:true})
  })
  async function profile(mode='local',id){
    const student=await start({mode,seeded:false},id,!!id)
    assert.ok(student)
    students.add(student)
    const post=(path,body={})=>action(student,'POST',path,body)
    return {
      db:library(student),
      shelf:()=>action(student,'GET','/books',{}),
      resume:async()=>(await action(student,'GET','/overview',{})).bookResume,
      choose:project=>post('/books/projects/'+project+'/activate'),
      goal:(project,goal)=>post('/books/projects/'+project+'/goal',{goal}),
      read:async(project,{book,...scope})=>(await post('/books/'+book+'/read',{project,...scope})).record,
      reset:project=>post('/books/projects/'+project+'/delete'),
      reopen:()=>{
        student.library.close()
        students.delete(student)
        return profile(mode,student.studentId)
      }
    }
  }
  const bytes=await readFile(new URL('../../output/pdf/learnmind-sample.pdf',import.meta.url))
  const main={role:'main',bytes,filename:'导数.pdf'}
  const answer={role:'answer',bytes:Buffer.concat([bytes,Buffer.from('\n')]),filename:'配套答案.pdf'}
  const owner=await profile()
  const first=await createProject(owner.db,{title:'预习',files:[main,answer]})
  const book=first.materials[0].book
  const goal1={book,chapter:'c1',section:'s1'}
  const goal2={book,chapter:'c1',section:'s2'}
  return {owner,profile,main,first,goal1,goal2}
}

const active=view=>view.projects.find(p=>p.active)
const projectIds=view=>view.projects.map(p=>p.id).sort()

test('ordinary library requests share published materials across local and temporary profiles',encoder,async t=>{
  const {owner,profile,main,first,goal1,goal2}=await setup(t)
  await owner.goal(first.id,goal1)
  const reading=await owner.read(first.id,goal1)
  const peer=await profile(),guest=await profile('temporary')
  for(const student of [peer,guest]){
    const view=await student.shelf()
    assert.equal(active(view).id,first.id)
    assert.deepEqual(active(view).materials,first.materials)
    assert.equal(active(view).goal,null)
    assert.deepEqual(view.progress,[])
    assert.equal(view.resume,null)
    assert.equal(view.books.length,2)
    assert.ok(view.books.every(b=>b.health.ready))
    assert.deepEqual(view.books.map(b=>b.id).sort(),first.materials.map(m=>m.book).sort())
  }
  await peer.choose(first.id)
  await guest.goal(first.id,goal2)
  await guest.read(first.id,goal2)
  const second=await createProject(owner.db,{title:'独立复习',files:[main]})
  assert.notEqual(second.id,first.id)
  assert.equal(second.materials[0].book,goal1.book)
  const refreshed=await peer.shelf()
  assert.deepEqual(projectIds(refreshed),[first.id,second.id].sort())
  assert.equal(refreshed.books.length,2)
  assert.equal(active(refreshed).id,first.id)
  assert.equal(active(refreshed).goal,null)
  assert.deepEqual(refreshed.progress,[])
  assert.equal(active(await owner.shelf()).id,second.id)
  await assert.rejects(peer.read(second.id,goal2),{status:409})
  await owner.choose(first.id)
  assert.deepEqual((await owner.shelf()).progress,[reading])
  assert.deepEqual(active(await owner.shelf()).goal,goal1)
  assert.deepEqual(active(await guest.shelf()).goal,goal2)
  const newGuest=await profile('temporary')
  const fresh=await newGuest.shelf()
  assert.deepEqual(projectIds(fresh),projectIds(refreshed))
  assert.ok(fresh.projects.every(p=>p.goal===null))
  assert.deepEqual(fresh.progress,[])
})

test('project reset clears only one learner and one project, even when the same PDF is reused',encoder,async t=>{
  const {owner,profile,main,first,goal1,goal2}=await setup(t)
  const peer=await profile()
  const other=await createProject(owner.db,{title:'复习',files:[main]})
  await owner.goal(other.id,goal2)
  const otherRead=await owner.read(other.id,goal2)
  await owner.choose(first.id)
  await owner.goal(first.id,goal1)
  const firstRead=await owner.read(first.id,goal1)
  await peer.choose(first.id)
  assert.equal(await peer.resume(),null)
  await peer.goal(first.id,goal2)
  const peerRead=await peer.read(first.id,goal2)
  assert.deepEqual(await owner.resume(),{...firstRead,dueCount:0})
  assert.deepEqual(active(await owner.shelf()).goal,goal1)
  await owner.reset(first.id)

  const reopened=await owner.reopen(),reopenedPeer=await peer.reopen()
  await reopened.choose(first.id)
  const cleared=await reopened.shelf()
  assert.deepEqual(projectIds(cleared),[first.id,other.id].sort())
  assert.deepEqual(active(cleared).materials,first.materials)
  assert.equal(active(cleared).goal,null)
  assert.deepEqual(cleared.progress,[])
  assert.equal(await reopened.resume(),null)
  await reopened.choose(other.id)
  const preserved=await reopened.shelf()
  assert.deepEqual(preserved.progress,[otherRead])
  assert.deepEqual(active(preserved).goal,goal2)
  const independent=await reopenedPeer.shelf()
  assert.equal(active(independent).id,first.id)
  assert.deepEqual(active(independent).goal,goal2)
  assert.deepEqual(independent.progress,[peerRead])
  assert.deepEqual(await reopenedPeer.resume(),{...peerRead,dueCount:0})
  await reopenedPeer.choose(other.id)
  assert.equal(active(await reopenedPeer.shelf()).goal,null)
  assert.deepEqual((await reopenedPeer.shelf()).progress,[])
})
