import {randomBytes} from 'node:crypto'
import {readFile,writeFile,stat} from 'node:fs/promises'
import {resolve,basename} from 'node:path'
import {buildCatalog} from '../backend/books/catalog.mjs'
import {digest} from '../backend/books/embedding.mjs'
import {maxFiles,maxFileBytes,maxTotalBytes,importProjectLink} from '../backend/books/projects.mjs'
import {library} from '../backend/books/store.mjs'

async function run(){
  const [title,...paths]=process.argv.slice(2)
  if(!title?.trim()||title.length>90||!paths.length||paths.length>maxFiles)
    throw Error('用法 npm run project:index -- "项目名称" 主教材.pdf 配套答案.pdf 参考书.pdf')
  const folder=resolve(process.env.LEARNMIND_DATA_DIR||'.data','catalog')
  const stats=await Promise.all(paths.map(p=>stat(p)))
  if(stats.some(s=>!s.isFile()||!s.size||s.size>maxFileBytes)||stats.reduce((n,s)=>n+s.size,0)>maxTotalBytes)
    throw Error('请检查文件大小。单份最多 64 MB，合计最多 200 MB。')
  const files=[],seen=new Set()
  for(const [i,path] of paths.entries()){
    const bytes=await readFile(path)
    const hash=digest(bytes)
    if(seen.has(hash))throw Error('不可重复添加相同文件。')
    seen.add(hash)
    const name=basename(path).replace(/\.pdf$/i,'').slice(0,90)
    const role=i===0?'main':/详解|解析|解答|答案|solutions?|answers?/i.test(name)?'answer':'reference'
    let previous=''
    const result=await buildCatalog(bytes,name,(phase,done,total)=>{
      const stage=phase+Math.floor(10*done/total)
      if(stage!==previous)console.error(name,phase,done+'/'+total)
      previous=stage
    })
    const {book,health}=result
    console.error({role,pages:book.pages,indexed:health.indexedPages,sections:book.chapters.reduce((n,c)=>n+c.sections.length,0),vectors:health.valid,ready:health.ready,notice:book.notice})
    files.push({role,token:result.token})
  }
  const token=randomBytes(32).toString('hex')
  await writeFile(resolve(folder,digest(token)+'.project'),JSON.stringify({title,files}),{mode:0o600,flag:'wx'})
  const db=library({mode:'temporary',studentId:'index-project'})
  try{await importProjectLink(db,token)}finally{db.close()}
  console.log('项目已加入本机共享书库。')
  console.log('http://127.0.0.1:'+(Number(process.env.PORT)||5180)+'/#books')
}
run().catch(e=>{console.error(e.message);process.exitCode=1})
