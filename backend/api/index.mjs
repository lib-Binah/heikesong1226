import { randomUUID } from 'node:crypto'
import { action, check, safeError, start } from './learning.mjs'
import {currentProject} from '../books/projects.mjs'
import {library} from '../books/store.mjs'
import { isAsyncRead } from '../books/api.mjs'
import { maxFiles, maxFileBytes, maxTotalBytes, validateMaterials } from '../books/projects.mjs'

const cookieName = 'learnmind'
const profileHeader = 'x-learnmind-profile'
const sessions = new Map()
const timeout = 12 * 60 * 60 * 1000
const persistentToken = /^(local|cloud-saved)-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/

async function projectUpload(contentType,bytes){
  let form
  try{form=await new Response(bytes,{headers:{'content-type':contentType}}).formData()}
  catch{check(false,'无法读取项目文件，请重新选择 PDF。')}
  check([...form.keys()].every(k=>['title','roles','files'].includes(k))&&
    form.getAll('title').length===1&&form.getAll('roles').length===1,'项目表单字段无效。')
  const title=form.get('title'),uploads=form.getAll('files')
  check(typeof title==='string'&&typeof form.get('roles')==='string','项目名称或资料类型无效。')
  check(uploads.length>=1&&uploads.length<=maxFiles,'每个项目请选择 1 到 8 份 PDF。')
  let roles
  try{roles=JSON.parse(form.get('roles'))}
  catch{check(false,'无法读取项目资料类型。')}
  check(Array.isArray(roles)&&roles.length===uploads.length,'请为每份 PDF 指定资料类型。')
  const files=[]
  for(const [index,file] of uploads.entries()){
    check(typeof file!=='string'&&file.size,'请选择非空 PDF。')
    check(file.size<=maxFileBytes,'单份 PDF 最大支持 64 MB。',413)
    const bytes=new Uint8Array(await file.arrayBuffer())
    files.push({bytes,filename:file.name,role:roles[index]})
  }
  validateMaterials(files)
  return {title,files}
}

async function parseBody(req,path) {
  if (req.method === 'GET') return {}
  const type=req.headers['content-type']||''
  const project=req.method==='POST'&&path==='/books/projects'
  const uploading=req.method==='POST'&&path==='/books'&&type==='application/pdf'
  if(project)check(/^multipart\/form-data\s*;/i.test(type),'请通过项目表单上传 PDF。',415)
  else check(uploading||/^application\/json(?:\s*;|$)/i.test(type), '请发送 JSON 或 PDF 请求', 415)
  // Multipart boundaries and filenames are outside the PDF byte budget.
  const max=project?maxTotalBytes+65536:uploading?maxFileBytes:16384
  const chunks = []
  let count = 0
  for await (const chunk of req) {
    count += chunk.length
    check(count <= max, project?'项目资料合计不能超过 200 MB。':uploading?'PDF 最大支持 64 MB':'请求内容过长', 413)
    chunks.push(chunk)
  }
  if(project)return projectUpload(type,Buffer.concat(chunks))
  if(uploading){
    let filename
    try{filename=decodeURIComponent(req.headers['x-book-name']||'我的教材.pdf')}
    catch{check(false,'文件名无效')}
    return {filename,bytes:Buffer.concat(chunks)}
  }
  let value
  try { value = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') }
  catch { check(false, 'JSON 格式无效') }
  check(value && typeof value === 'object' && !Array.isArray(value))
  for (const field of ['studentId','userId','correct','status','score','profile','records','version']) {
    check(!Object.hasOwn(value, field), '不能指定其他身份、分数或能力判断')
  }
  return value
}

function attach(res, previousToken, student) {
  const token = (student.persistentCloud ? 'cloud-saved' : student.mode) + '-' + student.studentId
  sessions.delete(previousToken)
  sessions.set(token, student)
  student.touched = Date.now()
  // A page keeps this generation in memory. Unlike the HttpOnly cookie, it
  // does not change automatically when a different tab switches profiles.
  student.profileTag = randomUUID()
  res.setHeader(profileHeader, student.profileTag)
  const age = student.mode === 'local' || student.persistentCloud ? '; Max-Age=7776000' : ''
  res.setHeader('Set-Cookie', cookieName + '=' + token + '; Path=/api; HttpOnly; SameSite=Strict' + age)
}

async function dispatch(req, res) {
  const origin = req.headers.origin
  check(!origin || origin === 'http://' + req.headers.host || origin === 'https://' + req.headers.host,
    '请从应用页面提交', 403)
  const path = new URL(req.url, 'http://localhost').pathname.slice(4)
  const body = await parseBody(req,path)
  const token = req.headers.cookie?.split(';').map(v => v.trim())
    .find(v => v.startsWith(cookieName + '='))?.slice(cookieName.length + 1)
  for (const [key, s] of sessions) {
    if (Date.now() - s.touched > timeout && !s.busy && !s.syncing && s.importJob?.state!=='running'){
      s.library?.close()
      s.previous?.library?.close()
      sessions.delete(key)
    }
  }
  let student = sessions.get(token)
  const expected = req.headers[profileHeader]
  if (expected !== undefined && expected !== student?.profileTag) {
    res.setHeader('X-LearnMind-Profile-Changed', '1')
    check(false, '学习档案已切换或会话已过期，请刷新页面后再试。', 409)
  }
  if (req.method === 'POST' && (path === '/sessions' || path === '/resume')) {
    check(!student?.busy && !student?.syncing && student?.importJob?.state!=='running', '上一次操作仍在同步，请稍候', 409)
    if (path === '/resume' || body.mode === 'resume') {
      check(student?.previous, '没有可恢复的学生', 404)
      student.library?.close()
      attach(res, token, student.previous)
    } else {
      const next = await start(body)
      if (student) {
        if(student.mode==='temporary')student.library?.close()
        else student.previous?.library?.close()
        next.previous = student.mode === 'temporary' ? student.previous : student
        if (next.previous) next.previous.previous = undefined
      }
      attach(res, token, next)
    }
    return { ok: true }
  }
  if (!student && (path === '/today'||path==='/overview') && req.method === 'GET') {
    // Only cloud profiles opened with server credentials can be recovered.
    const saved = token?.match(persistentToken)
    if (saved) {
      const cloud = saved[1] === 'cloud-saved'
      student = await start({mode:cloud?'cloud':'local',seeded:false},saved[2],true)
      if (cloud) check(student,'云端档案未恢复，请检查 MemoraX 配置和本地索引。',503)
    }
    if (!student) student = await start({})
    attach(res, token, student)
  }
  check(student, '会话已失效，请重新进入今日学习', 401)
  res.setHeader(profileHeader, student.profileTag)
  student.touched = Date.now()
  const jobId = path.match(/^\/jobs\/([\w-]+)$/)?.[1]
  if (req.method === 'GET' && jobId) {
    const job = student.jobs.get(jobId)
    check(job, '未找到同步任务', 404)
    if(job.kind==='book-read')check(job.project===currentProject(library(student))?.id,'学习项目已切换。',404)
    return job
  }
  // Read-only, local page batches must not wait on AI or cloud progress.
  if(req.method==='POST'&&/^\/books\/[\w-]+\/pages$/.test(path)){
    return action(student,req.method,path,body)
  }
  // Requests for one learner run in order. Polling stays available during cloud writes.
  const before = student.busy
  let release
  const done = new Promise(resolve => { release = resolve })
  student.busy = done
  try {
    if (before) await before
    if (student.syncing && !(student.syncing===student.readSync && isAsyncRead(student,req.method,path,body))) await student.syncing
    return await action(student, req.method, path, body, req.headers['idempotency-key'])
  } finally {
    release()
    if (student.busy === done) student.busy = undefined
  }
}

export async function handle(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  try {
    const result = await dispatch(req, res)
    if(result.download==='pdf'||result.download==='markdown'){
      const pdf=result.download==='pdf'
      res.setHeader('Content-Type',pdf?'application/pdf':'text/markdown; charset=utf-8')
      res.setHeader('Content-Disposition',pdf?'inline; filename="textbook.pdf"':'attachment; filename="textbook.md"')
      res.setHeader('X-Content-Type-Options','nosniff')
      res.end(result.data)
      return
    }
    res.end(JSON.stringify(result))
  } catch (e) {
    res.statusCode = Number.isInteger(e.status) && e.status >= 400 && e.status < 600 ? e.status : 502
    res.end(JSON.stringify({ error: safeError(e) }))
  }
}
