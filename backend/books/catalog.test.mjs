import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {mkdtemp,readFile,rm,stat} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {Library} from './store.mjs'
import {buildCatalog,importIndexed,importPDF} from './catalog.mjs'
import {digest,modelDir} from './embedding.mjs'

async function isolate(t){
  const previous=process.env.LEARNMIND_DATA_DIR
  const temp=await mkdtemp(join(tmpdir(),'learnmind-test-catalog-'))
  process.env.LEARNMIND_DATA_DIR=temp
  t.after(async()=>{
    if(previous===undefined)delete process.env.LEARNMIND_DATA_DIR
    else process.env.LEARNMIND_DATA_DIR=previous
    await rm(temp,{recursive:true,force:true})
  })
  return temp
}

test('private index links reject paths and unknown capabilities',async t=>{
  await isolate(t)
  const db=new Library()
  t.after(()=>db.close())
  for(const value of [undefined,{},'../outside','f'.repeat(63),'0'.repeat(64)]){
    await assert.rejects(()=>importIndexed(db,value),{status:404})
  }
  assert.deepEqual(db.list(),[])
})

test('local index copies are isolated, checked and reusable by uploading the same file',{
  skip:existsSync(join(modelDir,'model_quantized.onnx'))?false:'run npm run rag:setup first'
},async t=>{
  const temp=await isolate(t)
  const student=new Library(),other=new Library()
  t.after(()=>{student.close();other.close()})
  const pdf=await readFile(new URL('../../output/pdf/learnmind-sample.pdf',import.meta.url))
  const catalog=await buildCatalog(pdf,'本机示例')
  assert.match(catalog.token,/^[a-f0-9]{64}$/)
  assert.notEqual(catalog.token,digest(pdf))
  await assert.rejects(()=>importIndexed(student,digest(pdf)),{status:404})
  assert.ok(catalog.health.ready)
  if(process.platform!=='win32'){
    assert.equal((await stat(join(temp,'catalog'))).mode&0o777,0o700)
    for(const path of [catalog.indexPath,catalog.markdownPath])assert.equal((await stat(path)).mode&0o777,0o600)
  }
  const {book,duplicate}=await importIndexed(student,catalog.token)
  assert.equal(duplicate,false)
  assert.notEqual(book.id,catalog.book.id)
  assert.equal(student.file(book.id,'markdown'),await readFile(catalog.markdownPath,'utf8'))
  assert.equal(digest(student.file(book.id,'pdf')),digest(pdf))
  assert.deepEqual(student.health(book.id),catalog.health)
  assert.equal((await importIndexed(student,catalog.token)).duplicate,true)
  const phases=[]
  const uploaded=await importPDF(other,pdf,'另一个名字',phase=>phases.push(phase))
  assert.notEqual(uploaded.book.id,book.id)
  assert.equal(uploaded.book.title,'另一个名字')
  assert.match(other.file(uploaded.book.id,'markdown'),/^# 另一个名字/)
  assert.deepEqual([...new Set(phases)],['核对本地教材索引'])
  const rebuild={import:(...args)=>args.at(-1)}
  assert.equal(await importPDF(rebuild,pdf,'重建',undefined,book.id),book.id)
  student.remove(book.id)
  assert.equal(other.health(uploaded.book.id).ready,true)
  const file=new DatabaseSync(catalog.indexPath)
  try{
    file.exec('UPDATE fragments SET embedding=zeroblob(2048) WHERE id=1')
    await assert.rejects(()=>importIndexed(student,catalog.token),{status:422})
    assert.deepEqual(student.list(),[])
    assert.equal(student.db.prepare('SELECT count(*) n FROM fragments').get().n,0)
    file.exec("UPDATE books SET pdf=x'00'")
    await assert.rejects(()=>importIndexed(student,catalog.token),{status:422})
    assert.deepEqual(student.list(),[])
  }finally{file.close()}
  const fallback=await importPDF(student,pdf,'重新提取')
  assert.ok(student.health(fallback.book.id).ready)
})
