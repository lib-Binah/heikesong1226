import {randomBytes,randomUUID} from 'node:crypto'
import {existsSync} from 'node:fs'
import {mkdir,readFile,rename,unlink,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {Library,ensure} from './store.mjs'
import {digest} from './embedding.mjs'
import {markdown} from './chapters.mjs'

const catalog=()=>resolve(process.env.LEARNMIND_DATA_DIR||'.data','catalog')
const valid=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value)
const invalid='教材索引不可用，请重新导入原 PDF。'
const unavailable='教材链接无效或已过期，请重新导入原 PDF。'
const maxBytes=64*1024*1024
const privateFile={flag:'wx',mode:0o600}

// Only the local CLI publishes a book. A viewer needs either the actual
// PDF or a random capability. The PDF checksum alone is never a public key.
export async function buildCatalog(pdf,title,progress){
  ensure(pdf.length>0&&pdf.length<=maxBytes,'PDF 须非空且不超过 64 MB。')
  const dir=catalog()
  await mkdir(dir,{recursive:true,mode:0o700})
  const hash=digest(pdf)
  const token=randomBytes(32).toString('hex')
  const indexPath=resolve(dir,hash+'.sqlite')
  const markdownPath=resolve(dir,hash+'.md')
  const tmp=resolve(dir,randomUUID()+'.tmp')
  await writeFile(tmp,'',privateFile)
  try{
    const source=new Library(tmp)
    let book,health
    try{
      ;({book}=await source.import(pdf,title,progress))
      health=source.health(book.id)
      ensure(health.ready,invalid,503)
      await writeFile(tmp+'.md',source.file(book.id,'markdown'),privateFile)
    }finally{source.close()}
    // A running server may still be reading the previous generation.
    // Publish only complete, closed SQLite files.
    await rename(tmp,indexPath)
    await rename(tmp+'.md',markdownPath)
    await writeFile(resolve(dir,digest(token)+'.ref'),hash,privateFile)
    return {book,health,indexPath,markdownPath,token}
  }finally{
    for(const file of [tmp,tmp+'.md'])await unlink(file).catch(()=>{})
  }
}

function copy(db,hash,progress,title){
  const existing=db.db.prepare('SELECT id FROM books WHERE digest=?').get(hash)
  if(existing)return {book:db.get(existing.id),duplicate:true}
  progress('核对本地教材索引',0,1)
  const path=resolve(catalog(),hash+'.sqlite')
  const source=new DatabaseSync(path,{readOnly:true})
  try{
    source.exec('PRAGMA trusted_schema=OFF; BEGIN')
    const records=source.prepare('SELECT id,meta,pdf,md,model FROM books WHERE digest=?').all(hash)
    ensure(records.length===1,invalid,422)
    const entry=records[0]
    const meta=JSON.parse(entry.meta)
    ensure(meta.id===entry.id&&entry.pdf.length<=maxBytes&&digest(entry.pdf)===hash,invalid,422)
    const blocks=source.prepare('SELECT * FROM fragments WHERE book=? ORDER BY id LIMIT 30001').all(entry.id)
    ensure(blocks.length===meta.count&&blocks.length<=30000&&entry.md===markdown(meta,blocks),invalid,422)
    const id=randomUUID()
    const book={...meta,id,created:Date.now(),title:title??meta.title}
    const md=title?markdown(book,blocks):entry.md
    db.db.exec('BEGIN IMMEDIATE')
    try{
      db.db.prepare('INSERT INTO books VALUES (?,?,?,?,?,?,?)').run(id,hash,JSON.stringify(book),entry.pdf,md,entry.model,book.created)
      const add=db.db.prepare('INSERT INTO fragments VALUES (?,?,?,?,?,?,?,?)')
      for(const row of blocks)add.run(id,row.id,row.chapter,row.section,row.point,row.page,row.text,row.embedding)
      // Use the same version, dimension, cosine and manifest checks as a
      // new upload, including the exact vector bytes for every fragment.
      ensure(db.health(id).ready,invalid,422)
      db.db.exec('COMMIT')
    }catch(e){db.db.exec('ROLLBACK');throw e}
    progress('核对本地教材索引',1,1)
    return {book,duplicate:false}
  }finally{source.close()}
}

export async function importIndexed(db,token,progress=()=>{}){
  ensure(valid(token),unavailable,404)
  const hash=await readFile(resolve(catalog(),digest(token)+'.ref'),'utf8').catch(()=>null)
  ensure(valid(hash),unavailable,404)
  try{return copy(db,hash,progress)}
  catch{ensure(false,invalid,422)}
}

export async function importPDF(db,bytes,title,progress=()=>{},rebuildId){
  if(!rebuildId){
    const hash=digest(bytes)
    if(existsSync(resolve(catalog(),hash+'.sqlite'))){
      try{return copy(db,hash,progress,title)}
      catch{/* A stale or damaged cache must not prevent a fresh upload. */}
    }
  }
  return db.import(bytes,title,progress,rebuildId)
}
