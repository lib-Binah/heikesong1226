import {existsSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {digest} from './embedding.mjs'

// The shared file owns the content. Never copy a learner's choice or goal
// into projects. Those legacy columns remain for stand-alone index files.
const stateColumns=`(
  learner TEXT NOT NULL, project TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 0 CHECK(active IN (0,1)),
  goal TEXT, PRIMARY KEY(learner,project)
) WITHOUT ROWID`
const schema=`
  PRAGMA busy_timeout=5000;
  CREATE TABLE IF NOT EXISTS reader_state ${stateColumns};
  CREATE UNIQUE INDEX IF NOT EXISTS one_selection ON reader_state(learner) WHERE active=1;
  CREATE TABLE IF NOT EXISTS migrated_libraries(learner TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS legacy_ids(
    learner TEXT NOT NULL, kind TEXT NOT NULL, original TEXT NOT NULL, canonical TEXT NOT NULL,
    PRIMARY KEY(learner,kind,original)
  ) WITHOUT ROWID;`

// Existing MemoraX records cannot be edited in place during a database
// migration. Keep their record IDs, translating references on read only.
export function bindShelf(library,dir,student){
  const db=library.db
  db.exec(schema)
  const done=db.prepare('SELECT 1 FROM migrated_libraries WHERE learner=?')
  for(const mode of ['local','cloud']){
    const path=join(dir,mode)
    if(!existsSync(path))continue
    for(const file of readdirSync(path,{withFileTypes:true})){
      if(!file.isFile()||!/^([a-f0-9]{64})\.sqlite$/.test(file.name))continue
      const learner=mode+'/'+file.name.slice(0,-7)
      if(!done.get(learner))migrate(library,join(path,file.name),learner)
    }
  }
  library.learner=student.mode+'/'+digest(student.studentId)
  if(student.mode==='temporary'){
    // Shadow only this connection's state table. The shared books stay on disk.
    db.exec(`CREATE TEMP TABLE reader_state ${stateColumns};
      CREATE UNIQUE INDEX temp.one_selection ON reader_state(learner) WHERE active=1;`)
  }
  const ids=db.prepare('SELECT kind,original,canonical FROM legacy_ids WHERE learner=?').all(library.learner)
  if(ids.length){
    const aliases=new Map(ids.map(r=>[r.kind+'/'+r.original,r.canonical]))
    library.resolveRecord=row=>{
      if(row.kind!=='book-progress')return row
      const project=row.project??row.book
      return {...row,book:aliases.get('book/'+row.book)??row.book,
        project:aliases.get('project/'+project)??project}
    }
  }
}

function migrate(library,file,learner){
  const db=library.db
  const old=new DatabaseSync(file,{readOnly:true})
  try{
    old.exec('PRAGMA trusted_schema=OFF; BEGIN')
    db.exec('BEGIN IMMEDIATE')
    try{
      const added=db.prepare('INSERT OR IGNORE INTO migrated_libraries VALUES (?)').run(learner)
      if(added.changes)copyLibrary(library,old,learner)
      db.exec('COMMIT')
    }catch(error){db.exec('ROLLBACK');throw error}
  }finally{old.close()}
}

function copyLibrary(library,old,learner){
  const db=library.db
  const has=name=>!!old.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name)
  if(!has('books'))return
  const alias=db.prepare('INSERT INTO legacy_ids VALUES (?,?,?,?)')
  const books=new Map()
  const source=old.prepare('SELECT * FROM books ORDER BY created,id').iterate()
  const insert=db.prepare('INSERT INTO books VALUES (?,?,?,?,?,?,?)')
  const add=db.prepare('INSERT INTO fragments VALUES (?,?,?,?,?,?,?,?)')
  for(const b of source){
    const match=db.prepare('SELECT id FROM books WHERE digest=?').get(b.digest)
    if(!match){
      if(digest(b.pdf)!==b.digest||JSON.parse(b.meta).id!==b.id)throw Error('旧书库的 PDF 或教材编号校验失败。')
      insert.run(b.id,b.digest,b.meta,b.pdf,b.md,b.model,b.created)
      for(const r of old.prepare('SELECT * FROM fragments WHERE book=? ORDER BY id').iterate(b.id)){
        add.run(b.id,r.id,r.chapter,r.section,r.point,r.page,r.text,r.embedding)
      }
      if(!library.health(b.id).intact)throw Error('旧书库的教材索引校验失败。')
    }
    const id=match?.id??b.id
    if(id!==b.id)alias.run(learner,'book',b.id,id)
    books.set(b.id,{id,title:JSON.parse(b.meta).title,created:b.created})
  }
  const assigned=new Set()
  const projects=has('projects')?old.prepare('SELECT * FROM projects ORDER BY created,rowid').all():[]
  for(const p of projects){
    p.materials=old.prepare('SELECT book,role FROM project_materials WHERE project=? ORDER BY position').all(p.id)
    for(const m of p.materials)assigned.add(m.book)
    p.link=has('project_links')?old.prepare('SELECT token_digest FROM project_links WHERE project=?').get(p.id)?.token_digest:null
  }
  for(const [id,b] of books)if(!assigned.has(id)){
    projects.push({id,title:b.title,created:b.created,materials:[{book:id,role:'main'}]})
  }
  for(const p of projects){
    if(!p.materials.length)continue
    // Only a matching import link or an original single-book ID proves
    // two copies are the same project. Reusing a PDF alone does not.
    const linked=p.link&&db.prepare('SELECT project FROM project_links WHERE token_digest=?').get(p.link)
    const standalone=p.materials.length===1&&p.id===p.materials[0].book
    const id=linked?.project??(standalone?books.get(p.id).id:p.id)
    if(id!==p.id)alias.run(learner,'project',p.id,id)
    const materials=p.materials.map(m=>({book:books.get(m.book).id,role:m.role}))
    if(db.prepare('INSERT OR IGNORE INTO projects(id,title,created) VALUES (?,?,?)').run(id,p.title,p.created).changes){
      const link=db.prepare('INSERT INTO project_materials VALUES (?,?,?,?)')
      materials.forEach((m,i)=>link.run(id,m.book,m.role,i))
    }else{
      const existing=db.prepare('SELECT book,role FROM project_materials WHERE project=? ORDER BY position').all(id)
      if(JSON.stringify(existing)!==JSON.stringify(materials))throw Error('旧书库项目资料不匹配。')
    }
    if(p.link&&!linked)db.prepare('INSERT INTO project_links VALUES (?,?)').run(p.link,id)
    const goal=p.goal?JSON.parse(p.goal):null
    if(goal)goal.book=books.get(goal.book).id
    if(goal||p.active)db.prepare('INSERT INTO reader_state(learner,project,active,goal) VALUES (?,?,?,?)')
      .run(learner,id,p.active?1:0,goal?JSON.stringify(goal):null)
  }
}
