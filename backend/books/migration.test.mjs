import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {mkdtemp,mkdir,rm,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {start,action} from '../api/learning.mjs'
import {digest,modelDir} from './embedding.mjs'
import {Library,library} from './store.mjs'
import {setGoal,activateProject,listProjects,createProject} from './projects.mjs'

test('merge old libraries once, retaining learner-specific goals and record IDs for identical books and project links',{
  skip:!existsSync(join(modelDir,'model_quantized.onnx'))
},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'learnmind-upgrade-'))
  const previous=process.env.LEARNMIND_DATA_DIR
  process.env.LEARNMIND_DATA_DIR=dir
  const students=[]
  t.after(async()=>{
    for(const student of students)student.library?.close()
    if(previous===undefined)delete process.env.LEARNMIND_DATA_DIR
    else process.env.LEARNMIND_DATA_DIR=previous
    await rm(dir,{recursive:true,force:true})
  })
  const folder=join(dir,'books','local')
  await mkdir(folder,{recursive:true})
  const bytes=await readFile(new URL('../../output/pdf/learnmind-sample.pdf',import.meta.url))
  const oldIDs=[]
  for(let i=0;i<2;i++){
    const student=await start({mode:'local',seeded:false})
    students.push(student)
    const path=join(folder,digest(student.studentId)+'.sqlite')
    const old=new Library(path)
    try{
      const {book}=await old.import(bytes,'导数')
      const project=await createProject(old,{title:'配套课',files:[{role:'main',bytes}]},()=>{},digest('same-link'))
      setGoal(old,book.id,{book:book.id,chapter:'c1',section:i?'s1':'s2'})
      activateProject(old,i?project.id:book.id)
      const row={id:'study-'+book.id+'-p9',kind:'book-progress',book:book.id,chapter:'c1',section:'s2',
        point:'p9',page:3,at:1,read:true,attempts:i+1,correct:0,weakness:'错因'+i}
      await student.memory.put(row)
      await student.memory.put({...row,id:'study-'+project.id+'-'+book.id+'-p9',project:project.id,attempts:10+i})
      oldIDs.push(row.id)
    }finally{old.close()}
  }
  const get=s=>action(s,'GET','/books',{})
  const [a,b]=students
  for(const [i,s] of students.entries()){
    const view=await get(s)
    assert.equal(view.books.length,1)
    assert.equal(view.projects.length,2)
    const book=view.books[0].id
    const standalone=view.projects.find(p=>p.id===book)
    assert.deepEqual(standalone.goal,{book,chapter:'c1',section:i?'s1':'s2'})
    assert.equal(standalone.active,i===0)
    assert.equal(view.progress[0].attempts,i?11:1)
    assert.equal(view.progress[0].book,book)
    activateProject(library(s),book)
    const {record}=await action(s,'POST','/books/'+book+'/read',{project:book,chapter:'c1',section:'s2',point:'p9',page:3})
    assert.equal(record.id,oldIDs[i])
    assert.equal(record.weakness,'错因'+i)
    assert.equal((await get(s)).progress.length,1)
    assert.equal((await action(s,'GET','/overview',{})).bookResume.project,book)
  }
  assert.equal((await get(a)).books[0].id,(await get(b)).books[0].id)
  const guest=await start({mode:'temporary',seeded:false})
  students.push(guest)
  const shelf=await get(guest)
  assert.equal(shelf.progress.length,0)
  assert.equal(shelf.projects.length,2)
  assert.ok(shelf.projects.every(p=>p.goal===null))
  assert.equal(library(guest).db.prepare('SELECT COUNT(*) AS n FROM migrated_libraries').get().n,2)
  assert.equal(listProjects(library(a)).length,2)
})
