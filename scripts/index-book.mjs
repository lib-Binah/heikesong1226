import {readFile,stat} from 'node:fs/promises'
import {basename,resolve} from 'node:path'
import {buildCatalog,importIndexed} from '../backend/books/catalog.mjs'
import {library} from '../backend/books/store.mjs'
import {listProjects} from '../backend/books/projects.mjs'

async function run(){
  const [, ,filename,label]=process.argv
  if(!filename)throw Error('用法  npm run rag:index -- "文件.pdf" "可选的教材名称"')
  const path=resolve(filename)
  const info=await stat(path)
  if(!info.isFile()||!info.size||info.size>64*1024*1024)throw Error('请选择不超过 64 MB 的非空 PDF。')
  const title=(label||basename(path).replace(/\.pdf$/i,'')).replace(/[\u0000-\u001f/\\]/g,'').trim().slice(0,90)||'我的教材'
  let previous=''
  const progress=(phase,done,total)=>{
    const stage=phase+Math.floor(done*10/total)
    if(stage!==previous)console.error(phase,done+'/'+total)
    previous=stage
  }
  const result=await buildCatalog(await readFile(path),title,progress)
  const {book,health,indexPath,markdownPath,token}=result
  const db=library({mode:'temporary',studentId:'index-book'})
  try{
    await importIndexed(db,token)
    listProjects(db)
  }finally{db.close()}
  const port=Number(process.env.PORT||5180)
  console.log(JSON.stringify({title,pages:book.pages,chapters:book.chapters.length,
    sections:book.chapters.reduce((total,c)=>total+c.sections.length,0),points:book.points,
    notice:book.notice,health,indexPath,markdownPath},null,2))
  console.log('教材已加入本机共享书库。')
  console.log('http://127.0.0.1:'+port+'/#books')
}

run().catch(error=>{
  console.error('教材建库失败。'+error.message)
  process.exitCode=1
})
