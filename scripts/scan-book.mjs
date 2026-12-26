// Optional, offline parallel OCR pass for image-only PDFs. Results are
// private and keyed by exact file contents, never by a student-supplied name.
import {readFile,mkdir,writeFile,rename} from 'node:fs/promises'
import {join,resolve,dirname,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs'
import {createCanvas} from '@napi-rs/canvas'
import {createWorker} from 'tesseract.js'
import {digest,modelDir} from '../backend/books/embedding.mjs'

const inputs=process.argv.slice(2)
if(!inputs.length)throw Error('请指定待识别的 PDF')
const dir=resolve(process.env.LEARNMIND_DATA_DIR||'.data','scans')
await mkdir(dir,{recursive:true,mode:0o700})
const queue=[],tasks=[]
const jobs=Math.max(1,Math.min(Number(process.env.SCAN_JOBS)||4,12))
for(const file of inputs){
  const data=new Uint8Array(await readFile(file))
  const id=digest(data)
  const folder=join(dir,id)
  await mkdir(folder,{recursive:true,mode:0o700})
  const wasmUrl=join(dirname(fileURLToPath(import.meta.resolve('pdfjs-dist/package.json'))),'wasm')+sep
  const task=getDocument({data,verbosity:0,wasmUrl,useSystemFonts:false,isEvalSupported:false,maxImageSize:30000000})
  const doc=await task.promise
  tasks.push(task)
  for(let n=1;n<=doc.numPages;n++)queue.push({doc,n,path:join(folder,n+'.json')})
}
let completed=0
async function run(){
  const worker=await createWorker('chi_sim',1,{langPath:join(modelDir,'..','ocr'),cacheMethod:'none'})
  try{
    while(queue.length){
      const {doc,n,path}=queue.shift()
      let page
      try{
        if(await readFile(path).then(r=>JSON.parse(r).text).catch(()=>null))continue
        page=await doc.getPage(n)
        const v=page.getViewport({scale:1})
        const viewport=page.getViewport({scale:Math.min(3,1730/Math.max(v.width,v.height))})
        const canvas=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height))
        await page.render({canvas,canvasContext:canvas.getContext('2d'),viewport}).promise
        const {data:{text,confidence}}=await worker.recognize(canvas.toBuffer('image/png'))
        await writeFile(path+'.tmp',JSON.stringify({text,confidence}),{mode:0o600})
        await rename(path+'.tmp',path)
      }catch{console.warn('无法识别',n)}
      finally{page?.cleanup();if(++completed%20===0)console.log('完成',completed,'剩余',queue.length)}
    }
  }finally{await worker.terminate()}
}
try{await Promise.all(Array.from({length:jobs},run))}
finally{for(const task of tasks)await task.destroy()}
