import {randomUUID} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {ensure,Library} from './store.mjs'
import {importIndexed,importPDF} from './catalog.mjs'
import {digest} from './embedding.mjs'

export const maxFiles=8, maxFileBytes=64*1024*1024, maxTotalBytes=200*1024*1024
const roles=new Set(['main','answer','reference'])
const validToken=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)

function transaction(db,fn){
  db.db.exec('BEGIN IMMEDIATE')
  try{
    const result=fn()
    db.db.exec('COMMIT')
    return result
  }catch(error){
    db.db.exec('ROLLBACK')
    throw error
  }
}

// Old single-book progress is keyed by book ID. Register those books before
// reusing them in any other project so the original identity survives.
function registerLegacy(db){
  const unassigned=db.db.prepare(`SELECT id,json_extract(meta,'$.title') AS title,created FROM books
    WHERE NOT EXISTS (SELECT 1 FROM project_materials WHERE book=books.id)`).all()
  if(!unassigned.length)return
  const add=db.db.prepare('INSERT INTO projects(id,title,created) VALUES (?,?,?)')
  const link=db.db.prepare("INSERT INTO project_materials VALUES (?,?,'main',0)")
  for(const book of unassigned){
    add.run(book.id,book.title,book.created)
    link.run(book.id,book.id)
  }
}

export function listProjects(db,{readOnly=false}={}){
  const orphan=!readOnly&&db.db.prepare('SELECT 1 FROM books WHERE NOT EXISTS (SELECT 1 FROM project_materials WHERE book=books.id) LIMIT 1').get()
  if(orphan)transaction(db,()=>registerLegacy(db))
  const state=db.learner?'s':'p'
  const rows=db.db.prepare(`SELECT p.id,p.title,${state}.goal,${state}.active,m.book,m.role
    FROM projects p JOIN project_materials m ON m.project=p.id
    ${db.learner?'LEFT JOIN reader_state s ON s.project=p.id AND s.learner=?':''}
    ORDER BY p.created DESC,p.rowid DESC,m.position`).all(...(db.learner?[db.learner]:[]))
  const projects=new Map()
  for(const row of rows){
    if(!projects.has(row.id))projects.set(row.id,{
      id:row.id,title:row.title,materials:[],goal:row.goal?JSON.parse(row.goal):null,active:!!row.active
    })
    projects.get(row.id).materials.push({book:row.book,role:row.role})
  }
  const list=[...projects.values()]
  if(list.length&&!list.some(p=>p.active)){
    const first=list.find(p=>p.title!=='微积分入门 · 示例教材')??list[0]
    first.active=true
    // Pin the first selection. Another learner importing a book must not
    // move an existing reader to that new project on their next request.
    if(db.learner&&!readOnly)transaction(db,()=>select(db,first.id))
  }
  return list
}
export function currentProject(db){
  return listProjects(db).find(p=>p.active)??null
}
function getProject(db,id){
  const project=listProjects(db).find(p=>p.id===id)
  ensure(project,'学习项目不存在或没有访问权限。',404)
  return project
}
function select(db,id){
  if(db.learner){
    db.db.prepare('UPDATE reader_state SET active=0 WHERE learner=? AND active=1').run(db.learner)
    db.db.prepare(`INSERT INTO reader_state(learner,project,active) VALUES (?,?,1)
      ON CONFLICT(learner,project) DO UPDATE SET active=1`).run(db.learner,id)
    return
  }
  db.db.prepare('UPDATE projects SET active=0 WHERE active=1').run()
  ensure(db.db.prepare('UPDATE projects SET active=1 WHERE id=?').run(id).changes===1,'学习项目不存在。',404)
}
export function activateProject(db,id){
  const project=getProject(db,id)
  transaction(db,()=>select(db,id))
  return {...project,active:true}
}

export function setGoal(db,id,goal){
  const project=getProject(db,id)
  if(goal!==null){
    ensure(project.materials.some(m=>m.book===goal?.book),'目标教材不属于这个项目。')
    ensure(goal.chapter&&goal.chapter!=='all'&&!goal.point,'请选择具体章节或小节。')
    const {chapter,section}=db.scope(goal.book,goal)
    goal={book:goal.book,chapter:chapter.id,section:section?.id??''}
  }
  const value=goal?JSON.stringify(goal):null
  if(db.learner)db.db.prepare(`INSERT INTO reader_state(learner,project,goal) VALUES (?,?,?)
    ON CONFLICT(learner,project) DO UPDATE SET goal=excluded.goal`).run(db.learner,id,value)
  else db.db.prepare('UPDATE projects SET goal=? WHERE id=?').run(value,id)
  return {...project,goal}
}

export function deleteProject(db,id){
  ensure(!db.learner,'共享书库中只能清除自己的学习记录。',403)
  const project=getProject(db,id)
  transaction(db,()=>{
    db.db.prepare('DELETE FROM projects WHERE id=?').run(id)
    const used=db.db.prepare('SELECT 1 FROM project_materials WHERE book=? LIMIT 1')
    for(const {book} of project.materials)if(!used.get(book))db.remove(book)
  })
  return project
}

export function validateMaterials(files){
  ensure(Array.isArray(files)&&files.length>=1&&files.length<=maxFiles,'每个项目请选择 1 到 8 份 PDF。')
  ensure(files.every(f=>roles.has(f?.role)),'资料类型无效。')
  ensure(files.filter(f=>f.role==='main').length===1,'请选择且只选择一份主教材。')
  let size=0
  for(const f of files){
    if(f.token!=null)ensure(validToken(f.token)&&!f.bytes,'资料链接无效。')
    else{
      ensure(f.bytes instanceof Uint8Array&&f.bytes.length,'请选择非空 PDF。')
      ensure(f.bytes.length<=maxFileBytes,'单份 PDF 最大支持 64 MB。',413)
      size+=f.bytes.length
    }
  }
  ensure(size<=maxTotalBytes,'单次导入的 PDF 合计不能超过 200 MB。',413)
}

// Publish a fully indexed file without re-parsing it. Shared source bytes
// and vectors are immutable study material. Progress belongs to a project.
function publishBook(db,stage,entry){
  const existing=db.db.prepare('SELECT id FROM books WHERE digest=?').get(entry.hash)
  if(existing){
    ensure(db.health(existing.id).ready,'这份已有资料的索引需要重建。',409)
    return existing.id
  }
  const row=stage.db.prepare('SELECT * FROM books WHERE id=?').get(entry.book)
  ensure(row,'资料已变更，请重新导入。',409)
  db.db.prepare('INSERT INTO books VALUES (?,?,?,?,?,?,?)').run(row.id,row.digest,row.meta,row.pdf,row.md,row.model,row.created)
  const add=db.db.prepare('INSERT INTO fragments VALUES (?,?,?,?,?,?,?,?)')
  for(const b of stage.db.prepare('SELECT * FROM fragments WHERE book=?').iterate(row.id)){
    add.run(b.book,b.id,b.chapter,b.section,b.point,b.page,b.text,b.embedding)
  }
  ensure(db.health(row.id).ready,'项目资料的向量校验失败。',422)
  return row.id
}

export async function createProject(db,{title,files},progress=()=>{},linkDigest){
  ensure(typeof title==='string'&&title.trim()&&title.trim().length<=90&&!/[\u0000-\u001f]/.test(title),'请填写 1 到 90 字的项目名称。')
  validateMaterials(files)
  // An empty SQLite filename creates a private, automatically removed temp
  // database. No partially imported books appear in listProjects or db.list.
  const stage=new Library('')
  const entries=[],seen=new Set()
  const existing=db.db.prepare('SELECT id FROM books WHERE digest=?')
  let total=0
  try{
    for(const [i,f] of files.entries()){
      const prefix='资料 '+(i+1)+'/'+files.length+' · '
      const report=(phase,done,max)=>progress(prefix+phase,done,max)
      report('检查资料',0,1)
      let hash,book
      if(f.token!=null){
        const imported=await importIndexed(stage,f.token,report)
        book=imported.book.id
        const row=stage.db.prepare('SELECT digest,length(pdf) AS size FROM books WHERE id=?').get(book)
        hash=row.digest
        total+=row.size
      }else{
        hash=digest(f.bytes)
        total+=f.bytes.length
        book=existing.get(hash)?.id
        if(!book){
          const name=String(f.filename||'').replace(/\.pdf$/i,'').replace(/[\u0000-\u001f/\\]/g,'').trim().slice(0,90)||'我的教材'
          book=(await importPDF(stage,f.bytes,name,report)).book.id
        }
      }
      ensure(total<=maxTotalBytes,'单次导入的 PDF 合计不能超过 200 MB。',413)
      ensure(!seen.has(hash),'同一项目内请勿重复选择相同的 PDF。')
      seen.add(hash)
      entries.push({hash,book,role:f.role})
    }
    progress('保存学习项目',0,1)
    return transaction(db,()=>{
      if(linkDigest){
        const existing=db.db.prepare('SELECT project FROM project_links WHERE token_digest=?').get(linkDigest)
        if(existing){
          select(db,existing.project)
          return listProjects(db,{readOnly:true}).find(p=>p.id===existing.project)
        }
      }
      registerLegacy(db)
      const id=randomUUID(),name=title.trim()
      db.db.prepare('INSERT INTO projects(id,title,created) VALUES (?,?,?)').run(id,name,Date.now())
      const link=db.db.prepare('INSERT INTO project_materials VALUES (?,?,?,?)')
      const materials=entries.map((entry,index)=>{
        const book=publishBook(db,stage,entry)
        link.run(id,book,entry.role,index)
        return {book,role:entry.role}
      })
      if(linkDigest)db.db.prepare('INSERT INTO project_links VALUES (?,?)').run(linkDigest,id)
      select(db,id)
      return {id,title:name,materials,goal:null,active:true}
    })
  }finally{stage.close()}
}

// Existing links open the shared project while selecting it only for this learner.
export async function importProjectLink(db,token,progress=()=>{}){
  const unavailable='学习项目链接无效或已过期。'
  ensure(validToken(token),unavailable,404)
  const hash=digest(token)
  const previous=db.db.prepare('SELECT project FROM project_links WHERE token_digest=?').get(hash)
  if(previous)return activateProject(db,previous.project)
  const path=resolve(process.env.LEARNMIND_DATA_DIR||'.data','catalog',hash+'.project')
  let value
  try{value=JSON.parse(await readFile(path,'utf8'))}
  catch{ensure(false,unavailable,404)}
  ensure(Array.isArray(value?.files)&&value.files.every(f=>validToken(f?.token)),unavailable,404)
  const files=value.files.map(({token,role})=>({token,role}))
  return createProject(db,{title:value.title,files},progress,hash)
}
