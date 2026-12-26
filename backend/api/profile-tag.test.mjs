import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { handle } from './index.mjs'

test('a stale tab cannot write to a new learner using the browser’s shared cookie',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'learnmind-profile-tag-'))
  const previous=process.env.LEARNMIND_DATA_DIR
  process.env.LEARNMIND_DATA_DIR=dir
  t.after(async()=>{
    if(previous===undefined)delete process.env.LEARNMIND_DATA_DIR
    else process.env.LEARNMIND_DATA_DIR=previous
    await rm(dir,{recursive:true,force:true})
  })
  let cookie
  async function call(path,tag,body,method=body?'POST':'GET'){
    const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[])
    const headers={cookie,'content-type':'application/json'}
    if(tag)headers['x-learnmind-profile']=tag
    Object.assign(req,{url:'/api/'+path,method,headers})
    const res={statusCode:200,headers:{},setHeader(k,v){this.headers[k.toLowerCase()]=v},end(v){this.value=JSON.parse(v)}}
    await handle(req,res)
    if(res.headers['set-cookie'])cookie=res.headers['set-cookie'].split(';')[0]
    return {status:res.statusCode,tag:res.headers['x-learnmind-profile'],changed:res.headers['x-learnmind-profile-changed'],body:res.value}
  }
  const first=await call('overview')
  assert.equal(first.status,200)
  assert.ok(first.tag&&!cookie.includes(first.tag))
  assert.equal((await call('overview')).tag,first.tag)
  const next=await call('sessions',first.tag,{mode:'temporary',name:'第二名学生'})
  assert.equal(next.status,200)
  assert.ok(next.tag&&next.tag!==first.tag)
  const stale=await call('preferences',first.tag,{name:'旧标签误写'},'PATCH')
  assert.equal(stale.status,409)
  assert.equal(stale.changed,'1')
  assert.match(stale.body.error,/刷新/)
  assert.equal((await call('books/one/read',first.tag,{project:'p'})).status,409)
  assert.equal((await call('books/one/pages',first.tag,{project:'p',pages:[1]})).status,409)
  assert.equal((await call('resume',first.tag,{})).status,409)
  assert.equal((await call('overview',next.tag)).body.settings.name,'第二名学生')
  const resumed=await call('resume',next.tag,{})
  assert.equal(resumed.status,200)
  assert.ok(resumed.tag&&resumed.tag!==first.tag&&resumed.tag!==next.tag)
  assert.equal((await call('overview',resumed.tag)).body.settings.name,first.body.settings.name)
  assert.equal((await call('overview',next.tag)).status,409)
  assert.equal((await call('overview')).status,200)
})
