import {DatabaseSync} from 'node:sqlite'
import * as vec from 'sqlite-vec'
import {mkdirSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {randomUUID,createHash} from 'node:crypto'
import {dimensions,modelId,revision,embed,digest} from './embedding.mjs'
import {blockLabels,markdown} from './chapters.mjs'
import {parsePDF} from './pdf.mjs'
import {bindShelf} from './shelf.mjs'

export function ensure(ok,message,status=400){
  if(!ok)throw Object.assign(new Error(message),{status})
}

const version=modelId+'@'+revision
// Bind the exact passage, its source coordinates and the bytes used for
// similarity search. Counting 512-dimensional vectors alone misses swaps.
function manifest(chapters,rows,vectors){
  const hash=createHash('sha256').update(JSON.stringify(chapters))
  let i=0
  for(const b of rows){
    hash.update(JSON.stringify([b.id,b.chapter,b.section,b.point,b.page,b.text]))
    hash.update(vectors?vectors[i++]:b.embedding)
  }
  return hash.digest('hex')
}
export function libraryPath(){
  const dir=resolve(process.env.LEARNMIND_DATA_DIR||'.data','books')
  mkdirSync(dir,{recursive:true,mode:0o700})
  return resolve(dir,'library.sqlite')
}
export function library(student){
  if(!student.library){
    const path=libraryPath()
    const db=new Library(path)
    try{bindShelf(db,dirname(path),student)}
    catch(error){db.close();throw error}
    student.library=db
  }
  return student.library
}

export class Library {
  #health=new Map()
  constructor(path=':memory:'){
    this.db=new DatabaseSync(path,{allowExtension:true})
    try {
      vec.load(this.db)
      this.db.enableLoadExtension(false)
      this.extension=this.db.prepare('SELECT vec_version() AS v').get().v
      this.db.exec(`PRAGMA busy_timeout=5000;
        PRAGMA foreign_keys=ON;
        PRAGMA secure_delete=ON;
        CREATE TABLE IF NOT EXISTS books(
          id TEXT PRIMARY KEY, digest TEXT UNIQUE, meta TEXT NOT NULL, pdf BLOB NOT NULL,
          md TEXT NOT NULL, model TEXT NOT NULL, created INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS fragments(
          book TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
          id INTEGER NOT NULL, chapter TEXT NOT NULL, section TEXT NOT NULL,
          point TEXT NOT NULL, page INTEGER NOT NULL, text TEXT NOT NULL,
          embedding BLOB NOT NULL CHECK(length(embedding)=2048),
          PRIMARY KEY(book,id)
        ) WITHOUT ROWID;
        CREATE INDEX IF NOT EXISTS by_scope ON fragments(book,chapter,section,point);
        CREATE TABLE IF NOT EXISTS projects(
          id TEXT PRIMARY KEY, title TEXT NOT NULL, created INTEGER NOT NULL,
          goal TEXT, active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0,1))
        );
        CREATE UNIQUE INDEX IF NOT EXISTS one_active_project ON projects(active) WHERE active=1;
        CREATE TABLE IF NOT EXISTS project_links(
          token_digest TEXT PRIMARY KEY,
          project TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS project_materials(
          project TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          book TEXT NOT NULL REFERENCES books(id) DEFERRABLE INITIALLY DEFERRED,
          role TEXT NOT NULL CHECK (role IN ('main','answer','reference')),
          position INTEGER NOT NULL,
          PRIMARY KEY(project,book), UNIQUE(project,position)
        );
        CREATE UNIQUE INDEX IF NOT EXISTS one_main_book ON project_materials(project) WHERE role='main';
        CREATE INDEX IF NOT EXISTS by_material ON project_materials(book);`)
    }catch{
      this.db.close()
      ensure(false,'SQLite 向量扩展加载失败，请检查 Node.js 和 sqlite-vec 的安装。',503)
    }
  }
  close(){this.db.close()}
  list(){
    return this.db.prepare('SELECT id,meta FROM books ORDER BY created DESC').all().map(r=>JSON.parse(r.meta))
  }
  get(id) {
    ensure(typeof id==='string','教材编号无效')
    const row=this.db.prepare('SELECT meta,model FROM books WHERE id=?').get(id)
    ensure(row,'教材不存在或没有访问权限。',404)
    return JSON.parse(row.meta)
  }
  file(id,type){
    this.get(id)
    const query=type==='pdf'?'SELECT pdf AS data FROM books WHERE id=?':'SELECT md AS data FROM books WHERE id=?'
    return this.db.prepare(query).get(id).data
  }
  remove(id){
    this.get(id)
    this.db.prepare('DELETE FROM books WHERE id=?').run(id)
    this.#health.delete(id)
  }
  health(id){
    const book=this.get(id)
    const {data_version}=this.db.prepare('PRAGMA data_version').get()
    const {writes}=this.db.prepare('SELECT total_changes() AS writes').get()
    const previous=this.#health.get(id)
    if(previous?.data_version===data_version&&previous.writes===writes)return previous.result
    const model=this.db.prepare('SELECT model FROM books WHERE id=?').get(id).model
    const info=this.db.prepare(`SELECT COUNT(*) AS vectors, COUNT(DISTINCT page) AS indexedPages,
      SUM(CASE WHEN vec_length(embedding)=? AND vec_distance_cosine(embedding,embedding)<0.0001 THEN 1 ELSE 0 END) AS valid
      FROM fragments WHERE book=?`).get(dimensions,id)
    const rows=this.db.prepare('SELECT * FROM fragments WHERE book=? ORDER BY id').iterate(id)
    const intact=manifest(book.chapters,rows)===book.manifest
    const result={engine:'sqlite-vec',version:this.extension,model:modelId,dimensions,...info,expected:book.count,intact,
      ready:intact&&model===version&&info.valid===book.count&&info.vectors===book.count&&book.count>0}
    this.#health.set(id,{data_version,writes,result})
    return result
  }
  async import(pdf,title,progress=()=>{},rebuildId){
    const hash=digest(pdf)
    const duplicate=this.db.prepare('SELECT id FROM books WHERE digest=?').get(hash)
    if(duplicate&&!rebuildId)return {book:this.get(duplicate.id),duplicate:true}
    const id=rebuildId??randomUUID()
    if(rebuildId)ensure(duplicate?.id===id,'重建目标不匹配。')
    const {blocks,...parsed}=await parsePDF(pdf,title,progress)
    ensure(blocks.length<=30000,'内容块太多，请按册拆分后导入。',413)
    const labels=blockLabels(parsed.chapters)
    const meta={...parsed,id,count:blocks.length,points:labels.size,created:Date.now()}
    // Keep all async work out of the transaction. Readers see a complete index or none.
    const vectors=[]
    for(let i=0;i<blocks.length;i+=8){
      const batch=blocks.slice(i,i+8)
      const strings=batch.map(b=>{
        const {sectionTitle,topic}=labels.get(b.point)
        return sectionTitle.slice(0,40)+' '+(b.text.startsWith(topic)?'':topic+' ')+b.text
      })
      vectors.push(...await embed(strings))
      progress('生成本地向量',vectors.length,blocks.length)
    }
    meta.manifest=manifest(meta.chapters,blocks,vectors)
    const md=markdown(meta,blocks)
    const add=this.db.prepare('INSERT INTO fragments VALUES (?,?,?,?,?,?,?,?)')
    this.db.exec('BEGIN IMMEDIATE')
    try{
      if(!rebuildId){
        const published=this.db.prepare('SELECT id FROM books WHERE digest=?').get(hash)
        if(published){
          this.db.exec('COMMIT')
          return {book:this.get(published.id),duplicate:true}
        }
      }else this.remove(id)
      this.db.prepare('INSERT INTO books VALUES (?,?,?,?,?,?,?)').run(id,hash,JSON.stringify(meta),pdf,md,version,meta.created)
      blocks.forEach(({id:n,chapter,section,point,page,text},i)=>{
        add.run(id,n,chapter,section,point,page,text,vectors[i])
      })
      ensure(this.health(id).ready,'写入的向量不完整，导入已回滚。',503)
      this.db.exec('COMMIT')
    }catch(e){this.db.exec('ROLLBACK');this.#health.delete(id);throw e}
    return {book:meta,duplicate:false}
  }
  scope(id,selection={}){
    const book=this.get(id)
    if(selection?.chapter==='all'){
      ensure(!selection.section&&!selection.point,'全书检索不能同时指定小节或知识点。')
      return {book,chapter:{id:'all',title:'全书',sections:book.chapters.flatMap(c=>c.sections)},
        section:null,point:null,where:'book=?',args:[id]}
    }
    const chapter=book.chapters.find(c=>c.id===selection?.chapter)
    ensure(chapter,'请先选择本书的章节。')
    const section=selection.section?chapter.sections.find(s=>s.id===selection.section):null
    ensure(!selection.section||section,'小节不属于当前章节。')
    const point=selection.point?section?.points.find(p=>p.id===selection.point):null
    ensure(!selection.point||point,'知识点不属于当前小节。')
    const where=['book=?','chapter=?'], args=[id,chapter.id]
    if(section){where.push('section=?');args.push(section.id)}
    if(point){where.push('point=?');args.push(point.id)}
    return {book,chapter,section,point,where:where.join(' AND '),args}
  }
  rows(scope,queryVector=null){
    // Exact cosine over the scoped subset avoids losing rare in-scope matches
    // by applying a chapter filter after a global top-K search.
    const distance=queryVector?',1-vec_distance_cosine(embedding,?) AS semantic':''
    const args=queryVector?[queryVector,...scope.args]:scope.args
    return this.db.prepare('SELECT id,chapter,section,point,page,text'+distance+
      ' FROM fragments WHERE '+scope.where+' ORDER BY id').all(...args)
  }
}
