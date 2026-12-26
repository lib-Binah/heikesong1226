import {randomUUID} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {library,ensure} from './store.mjs'
import {importIndexed,importPDF} from './catalog.mjs'
import {blockLabels} from './chapters.mjs'
import {publicBlock} from './retrieval.mjs'
import {retrieveProject} from './linked.mjs'
import {listProjects,currentProject,activateProject,createProject,importProjectLink,setGoal} from './projects.mjs'
import {targetFor,teach,activityView} from './tutor.mjs'
import {dayOf} from '../teaching/reviews.mjs'

const progressKind='book-progress'
const intervals=[1,3,7,14]
const inProject=(r,id)=>r.kind===progressKind&&(r.project??r.book)===id
function projectRecords(db,rows,id){
  const records=db.resolveRecord?rows.map(db.resolveRecord):rows
  return records.filter(r=>inProject(r,id))
}
export function activeProgress(student,rows){
  if(!rows.some(r=>r.kind===progressKind))return []
  const db=library(student)
  const project=currentProject(db)
  return project?projectRecords(db,rows,project.id):[]
}
const readText=value=>{
  ensure(typeof value==='string'&&value.trim()&&value.trim().length<=320,'请输入 1 到 320 字的问题。')
  return value.trim()
}
const publicProgress=r=>{
  const {recent,submission,...rest}=r
  return {...rest,daysUntil:Number.isInteger(r.due)?r.due-dayOf(Date.now()):undefined}
}
export function bookResume(records){
  const recent=records.filter(r=>r.kind===progressKind).sort((a,b)=>b.at-a.at)
  const due=recent.filter(r=>Number.isInteger(r.due)&&r.due<=dayOf(Date.now())).sort((a,b)=>a.due-b.due)
  const row=due[0]??recent[0]
  return row?{...publicProgress(row),dueCount:due.length}:null
}
// Progress questions need the verified textbook record, not the unrelated
// daily exercise profile. Do not send the book title or history to the model.
export function bookProgressReply(rows){
  const books=rows.filter(r=>r.kind===progressKind)
  if(!books.length)return '当前项目还没有教材学习记录。进入「学习项目」，选一个小节开始阅读或练习吧。'
  const quizzes=books.filter(r=>r.attempts>0).sort((a,b)=>(b.lastAttemptAt??b.at)-(a.lastAttemptAt??a.at))
  const latest=quizzes[0]??books.sort((a,b)=>b.at-a.at)[0]
  const summary=quizzes.length
    ?'最近一次教材练习是《'+latest.bookTitle+'》的「'+latest.sectionTitle+'」中「'+latest.topic+'」。这个知识点独立做了 '+latest.attempts+' 题，答对 '+latest.correct+' 题。'
    :'最近学到《'+latest.bookTitle+'》的「'+latest.sectionTitle+'」，第 '+latest.page+' 页。还没有独立作答记录。'
  const next=books.filter(r=>r.weakness&&Number.isInteger(r.due)).sort((a,b)=>a.due-b.due)[0]
  if(!next)return summary+'可以回到教材做一道随堂练习，检验能否独立完成。'
  const days=next.due-dayOf(Date.now())
  const when=days<=0?'今天':days===1?'明天':days+' 天后'
  return summary+when+'复习'+(next.book===latest.book?'':'《'+next.bookTitle+'》的')+'「'+next.topic+'」，重点检查「'+next.weakness+'」。先独立作答，再对照教材依据。'
}
async function progress(student,project,book){
  const records=projectRecords(library(student),await student.memory.list(),project)
  return book?records.filter(r=>r.book===book):records
}
// Deliver the local page immediately. Writes still run in reading order,
// and other activities wait for the same verified progress as before.
function queueRead(student,project,mark){
  const jobId=randomUUID()
  const job={status:'pending',kind:'book-read',project}
  student.jobs.set(jobId,job)
  const previous=student.readSync
  const pending=Promise.resolve(previous).then(mark)
    .then(record=>Object.assign(job,{status:'completed',record}))
    .catch(()=>Object.assign(job,{status:'failed',error:'阅读位置尚未同步到 MemoraX，请重试。'}))
    .finally(()=>{
      if(student.readSync===pending)student.readSync=student.syncing=null
      const timer=setTimeout(()=>student.jobs.delete(jobId),180000)
      timer.unref()
    })
  student.readSync=student.syncing=pending
  return jobId
}

export function isAsyncRead(student,method,path,body){
  return student.mode==='cloud'&&method==='POST'&&body.asyncProgress===true&&/^\/books\/[\w-]+\/read$/.test(path)
}
async function save(student,scope,point,changes,history){
  const label=blockLabels(scope.book.chapters).get(point.id)
  const project=scope.project.id
  // Reuse the student's own record, including migrated IDs. After a reset
  // MemoraX revokes deleted IDs, so a new attempt needs a fresh identity.
  const old=history.find(r=>r.book===scope.book.id&&r.point===point.id)
  const id=old?.id??'study-'+randomUUID()
  const row={id,kind:progressKind,book:scope.book.id,chapter:point.chapter??scope.chapter.id,
    section:point.section,point:point.id,page:point.from,topic:label.topic,
    sectionTitle:label.sectionTitle,bookTitle:scope.book.title,attempts:0,correct:0,guides:0,
    ...old,...changes,project,at:Date.now()}
  await student.memory.put(row)
  const verified=(await progress(student,project,row.book)).find(r=>r.id===row.id)
  ensure(verified?.at===row.at,'学习进度尚未确认，请重试。',503)
  return publicProgress(verified)
}

function startJob(student,start){
  ensure(student.importJob?.state!=='running','本档案已有导入任务。',409)
  const job=student.importJob={id:randomUUID(),state:'running',phase:'正在准备教材',done:0,total:1}
  const update=(phase,done,total)=>Object.assign(job,{phase,done,total})
  start(update).then(result=>{
    student.bookActivity=null
    student.bookDialog=null
    Object.assign(job,{state:'done',...result})
  }).catch(e=>{
    Object.assign(job,{state:'failed',error:e.status?e.message:'教材导入失败，请检查 PDF 和向量模型。'})
  })
  return {jobId:job.id}
}
function startImport(student,db,bytes,title,rebuildId,catalogToken){
  return startJob(student,async update=>{
    const {book,duplicate}=await (catalogToken?importIndexed(db,catalogToken,update):importPDF(db,bytes,title,update,rebuildId))
    const found=listProjects(db).filter(p=>p.materials.some(m=>m.book===book.id))
    const project=found.find(p=>p.active)||found.find(p=>p.id===book.id)||found[0]
    activateProject(db,project.id)
    return {bookId:book.id,projectId:project.id,duplicate}
  })
}

async function resetProgress(student,db,id){
  ensure(student.importJob?.state!=='running','请先等待导入完成。',409)
  ensure(listProjects(db).some(p=>p.id===id),'学习项目不存在。',404)
  let pending=false
  for(const row of await progress(student,id))if((await student.memory.remove(row.id))?.pending)pending=true
  setGoal(db,id,null)
  if(student.bookActivity?.project===id)student.bookActivity=null
  if(currentProject(db)?.id===id)student.bookDialog=null
  for(const key of student.shown?.keys()??[])if(key.startsWith(id+'/'))student.shown.delete(key)
  for(const [key,job] of student.jobs??[])if(job.kind==='book-read'&&job.record?.project===id)student.jobs.delete(key)
  if(student.importJob?.projectId===id)student.importJob=null
  return {ok:true,pending}
}

function checkActive(student,book,body,mode){
  const active=student.bookActivity
  ensure(active?.id===body.activity&&active?.book===book&&active?.mode===mode,
    '学习活动已更新，请回到当前教材重新开始。',409)
  return active
}

async function grade(student,scope,body,history){
  const active=checkActive(student,scope.book.id,body,'quiz')
  const {choice}=body
  ensure(Number.isInteger(choice)&&choice>=0&&choice<4,'请选择有效选项。')
  ensure(active.scope===scope.project.id+'/'+scope.args.join('/'),'当前练习与选择范围不一致。',409)
  const old=history.find(r=>r.point===active.focus.id)
  if(active.result){
    ensure(active.choice===choice,'该练习已提交。',409)
    return active.result
  }
  const correct=choice===active.answer, independent=!active.assisted
  const today=dayOf(Date.now())
  const change={submission:active.id,recent:[active.key,...(old?.recent??[])].slice(0,50)}
  if(independent){
    Object.assign(change,{attempts:(old?.attempts??0)+1,correct:(old?.correct??0)+Number(correct),lastCorrect:correct,lastAttemptAt:Date.now()})
    if(!correct)Object.assign(change,{weakness:active.errors[choice],stage:0,due:today+1})
    else if(Number.isInteger(old?.due)&&old.due<=today){
      const stage=old.stage+1
      Object.assign(change,stage<intervals.length?{stage,due:today+intervals[stage]}:{stage,due:null,weakness:''})
    }
  }else change.assisted=(old?.assisted??0)+1
  const record=old?.submission===active.id?publicProgress(old):await save(student,scope,active.focus,change,history)
  active.choice=choice
  active.result={correct,independent,answer:active.answer,explanation:active.explanation,sources:active.sources,record}
  return active.result
}

// The reader preloads neighbouring pages without marking them as studied.
// This path runs synchronously outside the learner's write queue. Keep even
// legacy project registration in the normal library routes, not in prefetch.
function previewPages(db,book,{project,pages}){
  ensure(typeof project==='string'&&project.length,'请指定学习项目。')
  const active=listProjects(db,{readOnly:true}).find(p=>p.active&&p.id===project)
  const material=active?.materials.find(m=>m.book===book.id)
  ensure(material,'当前项目不包含这份资料，请刷新。',409)
  ensure(Array.isArray(pages)&&pages.length>0&&pages.length<=12&&
    pages.every(n=>Number.isInteger(n)&&n>0&&n<=book.pages),'请指定 1 到 12 个有效的 PDF 页码。')
  // The viewer has already resolved any replacement page to its actual PDF
  // number. Preserve that number and requested order, including empty pages.
  const grouped=new Map(pages.map(page=>[page,[]]))
  const labels=blockLabels(book.chapters)
  const rows=db.rows({where:'book=? AND page IN ('+pages.map(()=>'?').join(',')+')',args:[book.id,...pages]})
  for(const b of rows)grouped.get(b.page).push({
    ...publicBlock(b,labels),book:book.id,bookTitle:book.title,role:material.role
  })
  return {pages:pages.map(page=>({page,blocks:grouped.get(page)}))}
}

export async function booksAction(student,method,path,body){
  const db=library(student)
  if(path==='/books'&&method==='GET'){
    const projects=listProjects(db)
    const project=projects.find(p=>p.active)
    const state=project?await progress(student,project.id):[]
    return {projects,books:db.list().map(book=>({...book,health:db.health(book.id)})),
      progress:state.map(publicProgress),resume:bookResume(state),job:student.importJob}
  }
  if(path==='/books/import'&&method==='GET')return {job:student.importJob}
  if((path==='/books/projects'||path==='/books/projects/catalog')&&method==='POST'){
    const fromLink=path.endsWith('/catalog')
    if(!fromLink)ensure(Array.isArray(body.files)&&body.files.every(f=>f.bytes instanceof Uint8Array&&!f.token),'请上传项目 PDF。')
    return startJob(student,async update=>{
      const project=fromLink?await importProjectLink(db,body.token,update):await createProject(db,body,update)
      return {projectId:project.id,bookId:project.materials.find(m=>m.role==='main').book}
    })
  }
  const route=path.match(/^\/books\/projects\/([\w-]+)\/(goal|activate|delete)$/)
  if(route&&method==='POST'){
    const [,id,operation]=route
    ensure(student.importJob?.state!=='running','请先等待导入完成。',409)
    if(operation==='delete')return resetProgress(student,db,id)
    if(operation==='goal')return {project:setGoal(db,id,body.goal)}
    student.bookActivity=null
    student.bookDialog=null
    return {project:activateProject(db,id)}
  }
  if(path==='/books/catalog'&&method==='POST'){
    ensure(typeof body.token==='string'&&/^[a-f0-9]{64}$/.test(body.token),'教材链接不完整。')
    return startImport(student,db,null,null,null,body.token)
  }
  if(path==='/books'&&method==='POST'){
    ensure(body.bytes instanceof Uint8Array&&body.bytes.length,'请选择 PDF 教材。')
    const title=body.filename.replace(/\.pdf$/i,'').replace(/[\u0000-\u001f/\\]/g,'').trim().slice(0,90)||'我的教材'
    return startImport(student,db,body.bytes,title)
  }
  if(path==='/books/sample'&&method==='POST'){
    return startImport(student,db,await readFile(new URL('../../output/pdf/learnmind-sample.pdf',import.meta.url)),'微积分入门 · 示例教材')
  }
  const match=path.match(/^\/books\/([\w-]+)\/([a-z]+)$/)
  ensure(match,'未找到教材操作。',404)
  const [,id,op]=match
  const book=db.get(id)
  if(method==='POST'&&op==='pages')return previewPages(db,book,body)
  const project=currentProject(db)
  ensure(project&&project.materials.some(m=>m.book===id),'请先切换到该资料所在的学习项目。',409)
  ensure(!body.project||body.project===project.id,'当前学习项目已切换，请刷新。',409)
  if(method==='GET'&&['pdf','markdown'].includes(op)){
    const active=student.bookActivity
    if(active?.project===project.id&&active.mode==='quiz'&&!active.result)active.assisted=true
    return {download:op,data:db.file(id,op)}
  }
  ensure(method==='POST','教材操作不支持此请求方式。',405)
  if(op==='delete'||op==='rebuild'){
    ensure(student.importJob?.state!=='running','请先等待导入完成。',409)
    student.bookActivity=null
    student.bookDialog=null
    if(op==='rebuild')return startImport(student,db,db.file(id,'pdf'),book.title,id)
    ensure(project.id===id&&project.materials.length===1,'请从学习项目管理中移除资料。',409)
    return resetProgress(student,db,id)
  }
  const scope={...db.scope(id,body),project,linked:body.linked===true}
  ensure(scope.chapter.id!=='all'||['search','ask'].includes(op),'请先选择具体章节再阅读或练习。')
  const key=project.id+'/'+scope.args.join('/')
  const current=student.bookActivity
  if(current?.mode==='quiz'&&!current.result&&current.project===project.id&&['read','search','ask','guide'].includes(op))current.assisted=true
  if(op==='read'){
    const labels=blockLabels(book.chapters)
    const blocks=db.rows(scope)
    const page=scope.book.pageAliases?.[body.page]??body.page??blocks[0].page
    const selected=blocks.filter(b=>b.page===page)
    ensure(selected.length,'页码不在所选范围内。')
    const point=scope.chapter.sections.find(s=>s.id===selected[0].section).points.find(p=>p.id===selected[0].point)
    const mark=async()=>{
      const all=await progress(student,project.id)
      const last=all.reduce((prev,r)=>!prev||r.at>prev.at?r:prev,null)
      if(last?.book===id&&last.point===point.id&&last.read&&last.page===page&&dayOf(last.at)===dayOf(Date.now())){
        return publicProgress(last)
      }
      return save(student,scope,{...point,section:selected[0].section},{page,read:true},all)
    }
    const role=project.materials.find(m=>m.book===id).role
    const result={blocks:selected.map(b=>({...publicBlock(b,labels),book:id,bookTitle:book.title,role})),pages:[...new Set(blocks.map(b=>b.page))]}
    if(isAsyncRead(student,method,path,body))return {...result,jobId:queueRead(student,project.id,mark)}
    return {...result,record:await mark()}
  }
  if(op==='search')return retrieveProject(db,scope,readText(body.question))
  const history=await progress(student,project.id,id)
  if(op==='grade')return grade(student,scope,body,history)
  ensure(['guide','quiz','ask','reply'].includes(op),'未知学习活动。',404)
  const prior=op==='reply'?checkActive(student,id,body,'guide'):null
  if(prior)ensure(prior.scope===key,'请选择原来的小节。',409)
  const question=['reply','ask'].includes(op)?readText(body.question):undefined
  const focus=op==='ask'?null:prior?.focus??targetFor(scope,history,dayOf(Date.now()))
  const old=focus&&history.find(r=>r.point===focus.id)
  const difficulty=body.difficulty??'自动'
  ensure(['自动','基础','进阶','挑战'].includes(difficulty),'请选择有效难度。')
  const recent=history.flatMap(r=>r.recent??[])
  const shown=student.shown??=new Map()
  const seen=shown.get(project.id+'/'+id)??[]
  // The browser only names the previous answer. Neither conversation text
  // nor citations supplied by a client are trusted as previous model output.
  let reader
  if(op==='ask'){
    const {readingPage,excerpt,followUp}=body
    ensure(readingPage==null||Number.isInteger(readingPage)&&readingPage>0&&readingPage<=book.pages,
      '当前 PDF 页码无效，请重新打开教材。')
    ensure(excerpt==null||typeof excerpt==='string'&&excerpt.length<=600,'选段最多支持 600 字，请缩短后再提问。')
    const page=book.pageAliases?.[readingPage]??readingPage
    const dialogKey=JSON.stringify([project.id,...scope.args,scope.linked,page])
    const last=student.bookDialog
    const previous=last&&last.id===followUp&&last.key===dialogKey&&Date.now()-last.at<20*60*1000?last:null
    reader={key:dialogKey,page,excerpt:excerpt?.trim(),followUp,previous}
  }
  const item=await teach({db,scope,mode:op,question,prior,focus,
    reader,
    difficulty:difficulty==='自动'?(old?.weakness?'基础':old?.correct>=2?'进阶':'基础'):difficulty,
    history:[...seen,...recent],weakness:old?.weakness??''})
  if(item.insufficient)return item
  const view=activityView(item)
  if(op==='guide'||op==='quiz'){
    student.bookActivity={...item,project:project.id,book:id,scope:key}
    if(op==='quiz')shown.set(project.id+'/'+id,[item.key,...seen].slice(0,120))
  }
  if(op!=='quiz'){
    const cited=item.sources[0]
    const target={id:cited.point,chapter:cited.chapter,section:cited.section,from:cited.page}
    const changes=op==='guide'?{guides:(old?.guides??0)+1}:{page:cited.page}
    const other=cited.book&&cited.book!==id
    const source=other?{...db.scope(cited.book,target),project}:scope
    view.record=await save(student,source,target,changes,other?await progress(student,project.id,cited.book):history)
  }
  if(op==='ask'){
    const priorTurns=item.continued?reader.previous.turns.slice(-1):[]
    student.bookDialog={id:item.id,key:reader.key,at:Date.now(),anchor:item.anchor,
      turns:[...priorTurns,{question,answer:item.text}]}
  }
  return view
}
