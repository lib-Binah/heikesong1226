import {fileURLToPath} from 'node:url'
import {dirname,join,sep} from 'node:path'
import {access,readFile} from 'node:fs/promises'
import {modelDir,digest} from './embedding.mjs'
import {edition} from './ode.mjs'
import {segment} from './chapters.mjs'
import {restoreTeX,horizontalRules,texLines,annotateEdition} from './tex.mjs'

const pdfRoot=dirname(fileURLToPath(import.meta.resolve('pdfjs-dist/package.json')))
const assets=name=>join(pdfRoot,name)+sep
const failure=message=>Object.assign(new Error(message),{status:422})
const compact=s=>s.normalize('NFKC').replace(/\s/g,'').toLowerCase()

async function makeOCR(lang){
  const {createWorker}=await import('tesseract.js')
  const langPath=join(modelDir,'..','ocr')
  try{
    await access(join(langPath,lang+'.traineddata.gz'))
    return await createWorker(lang,1,{langPath,cacheMethod:'none',errorHandler:()=>{}})
  }catch{throw failure('扫描页识别组件未就绪，请先运行 npm run rag:setup。')}
}
async function scan(page,workers){
  const {createCanvas}=await import('@napi-rs/canvas')
  const box=page.getViewport({scale:1})
  const scale=Math.min(3,2400/Math.max(box.width,box.height))
  const viewport=page.getViewport({scale})
  const canvas=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height))
  await page.render({canvas,canvasContext:canvas.getContext('2d'),viewport}).promise
  const png=canvas.toBuffer('image/png')
  workers.zh??=await makeOCR('chi_sim')
  let {data}=await workers.zh.recognize(png)
  // Run a second pass only on predominantly Latin pages. A combined language
  // model can mistake Chinese headings and formula labels for English.
  const latin=data.text.match(/[a-z]/gi)?.length??0
  if(latin>24&&latin>(data.text.match(/\p{Script=Han}/gu)?.length??0)*3){
    workers.en??=await makeOCR('eng')
    const other=await workers.en.recognize(png)
    if(other.data.confidence>=data.confidence)data=other.data
  }
  return {lines:data.text.split(/\r?\n/).map(text=>({text:text.replace(/ +(?=[，。！？；、】])/g,'').replace(/【 +/g,'【')})),confidence:data.confidence}
}

async function outlines(doc){
  const result=new Map()
  let count=0
  async function walk(entries,depth=1){
    if(depth>3)return
    for(const entry of entries??[]){
      if(++count>3000)break
      try{
        const dest=typeof entry.dest==='string'?await doc.getDestination(entry.dest):entry.dest
        if(dest?.length&&entry.title){
          const n=1+(Number.isInteger(dest[0])?dest[0]:await doc.getPageIndex(dest[0]))
          if(!result.has(n))result.set(n,[])
          result.get(n).push({text:entry.title.trim(),level:depth})
        }
      }catch{/* Ignore broken bookmarks and retain the page's printed headings. */}
      await walk(entry.items,depth+1)
    }
  }
  await walk(await doc.getOutline().catch(()=>[]))
  return result
}

// Some PDF writers append text boxes and tables after the main body.
// Insert them only into an empty vertical interval, preserving cell order
// and leaving the original column order intact where the ranges overlap.
function orderRegions(lines){
  const runs=[]
  for(const line of lines){
    if(!runs.length||Math.abs(line.y-runs.at(-1).at(-1).y)>line.size*3)runs.push([])
    runs.at(-1).push(line)
  }
  if(runs.length>800)return lines
  const ordered=[]
  for(const run of runs){
    const top=run[0].y+run[0].size*.5
    const bottom=run.at(-1).y-run.at(-1).size*.5
    const at=ordered.findIndex(l=>l.y<bottom)
    if(at>=0&&!ordered.some(l=>l.y>=bottom&&l.y<=top))ordered.splice(at,0,...run)
    else ordered.push(...run)
  }
  for(let i=1;i<ordered.length;i++){
    const prev=ordered[i-1],line=ordered[i]
    line.gap=prev.y-line.y-prev.size
    line.sameRow=Math.abs(line.y-prev.y)<prev.size*.3&&line.x>=prev.end
  }
  return ordered
}

// PDF.js yields fragments, including individual glyphs.
function extract(items){
  const lines=[]
  let line=null
  for(const item of items){
    if(typeof item.str!=='string')continue
    const {str,transform,width,height,hasEOL}=item
    const x=transform[4], y=transform[5], size=Math.max(height,1)
    const gap=line?x-line.end:0
    if(line&&(Math.abs(y-line.y)>Math.max(size,line.size)*.55||gap>size*5||gap < -size*2)){
      line=null
    }
    if(str.trim()){
      if(!line){
        line={text:'',x,y,size}
        lines.push(line)
      }
      const space=line.text&&gap>size*.19&&!/[\s]$/.test(line.text)
      const raised=y-line.y>size*.2&&size<line.size*.9&&/^[0-9]+$/.test(str)
      const value=raised?str.replace(/\d/g,d=>'⁰¹²³⁴⁵⁶⁷⁸⁹'[d]):str
      line.text+=(space?' ':'')+value
      line.end=x+width
    }else if(line&&str)line.text+=' '
    if(hasEOL)line=null
  }
  return orderRegions(lines)
}

export async function parsePDF(bytes,title,progress=()=>{}){
  if(!Buffer.from(bytes.subarray(0,1024)).includes('%PDF-'))throw failure('请选择有效的 PDF 文件。')
  const {getDocument,OPS}=await import('pdfjs-dist/legacy/build/pdf.mjs')
  const restored=await restoreTeX(bytes).catch(()=>null)
  const task=getDocument({data:restored??new Uint8Array(bytes),isEvalSupported:false,useSystemFonts:false,
    cMapUrl:assets('cmaps'),cMapPacked:true,standardFontDataUrl:assets('standard_fonts'),wasmUrl:assets('wasm'),
    maxImageSize:30000000,verbosity:0})
  const workers={}
  const pages=[],ocr=[],empty=[],uncertain=[]
  try{
    const doc=await task.promise
    if(doc.numPages>1200)throw failure('单次最多导入 1200 页，请按册拆分后导入。')
    const hash=digest(bytes),layout=edition(hash)
    const folder=join(process.env.LEARNMIND_DATA_DIR||'.data','scans',hash)
    const prepared=await access(folder).then(()=>true,()=>false)
    const marks=layout?new Map():await outlines(doc)
    const damaged=[]
    const pageAliases={}
    let characters=0,compatibilityGlyphs=0
    for(let n=1;n<=doc.numPages;n++){
      progress('提取正文',n,doc.numPages)
      if(layout?.skip(n)){if(n===61)empty.push(n);continue}
      const source=layout?.sourcePage(n)??n
      if(source!==n)pageAliases[n]=source
      let page
      try{
        const cached=prepared?await readFile(join(folder,source+'.json'),'utf8').then(JSON.parse,()=>null):null
        if(!cached?.text){
          try{page=await doc.getPage(source)}
          catch{damaged.push(source);empty.push(source);continue}
        }
        const text=page?await page.getTextContent({disableNormalization:true}):null
        let lines=!page?cached.text.split(/\r?\n/).map(text=>({text})):
          restored?texLines(text.items,horizontalRules(await page.getOperatorList(),OPS)):extract(text.items)
        if(!page){
          ocr.push(n)
          if(cached.confidence<75||cached.uncertain)uncertain.push(n)
        }
        const raw=lines.map(l=>l.text).join('')
        compatibilityGlyphs+=raw.match(/[\u2f00-\u2fd5]/g)?.length??0
        const unreadable=!/[\p{L}\p{N}]/u.test(raw.replace(/^\s*\d+\s*$/,''))||
            (raw.match(/[\ufffd\ue000-\uf8ff\u0000-\u0008\u000e-\u001f]/g)?.length??0)>Math.max(1,raw.length*.08)
        // A scan may still contain a selectable page number or running header.
        let imageBody=false
        if(page&&!unreadable&&compact(raw).length<48){
          const {fnArray,argsArray}=await page.getOperatorList()
          imageBody=fnArray.some((op,i)=>{
            const args=argsArray[i]
            return (op===OPS.paintImageXObject&&args[1]*args[2]>180000)||
              (op===OPS.paintInlineImageXObject&&args[0]?.width*args[0]?.height>180000)
          })
        }
        if(page&&(unreadable||imageBody||layout)){
          progress('本地识别扫描页',n,doc.numPages)
          const result=await scan(page,workers)
          const length=compact(result.lines.map(l=>l.text).join('')).length
          if(length&&(layout||unreadable||length>compact(raw).length)){
            lines=result.lines;ocr.push(n)
            if(result.confidence<65)uncertain.push(n)
          }else if(unreadable)lines=[]
        }
        if(layout)lines=layout.format(n,lines)
        const toc=!layout&&(lines.slice(0,5).some(l=>/^(?:目录|contents|tableofcontents)$/i.test(compact(l.text)))||
          lines.filter(l=>/[.·…]{3,}\s*\d+\s*$/.test(l.text)).length>=3)
        if(!lines.some(l=>/[\p{L}]/u.test(l.text)))empty.push(n)
        const bookmarks=marks.get(n)??[]
        for(const mark of bookmarks){
          if(/\.pdf$/i.test(mark.text))continue
          const same=lines.find(l=>compact(l.text)===compact(mark.text))
          if(same)same.level=mark.level
          else if(bookmarks.length===1&&!toc&&lines.length&&!lines.some(l=>/^第.+[章节]|^\d+\.\d+/.test(l.text)))
            lines.unshift(mark)
        }
        characters+=lines.reduce((a,l)=>a+l.text.length,0)
        if(characters>4000000)throw failure('提取的文字过多，请分册导入。')
        pages.push({page:n,lines,toc})
      }finally{page?.cleanup()}
    }
    const result=segment(pages,title)
    if(layout)result.notice.push(layout.notice,'公式来自扫描识别，分式、指数、导数和图表请核对原页。')
    if(damaged.length)result.notice.push('无法解码 PDF 第 '+damaged.join('、')+' 页，未参与检索。')
    if(restored)annotateEdition(bytes,result)
    if(restored)result.notice.push('旧版 TeX 中文字体已恢复。复杂公式、图形和分式按版面推断，请对照 PDF 原页。')
    if(compatibilityGlyphs>8)result.notice.push('已转换 PDF 字体中的兼容部首，形近字和符号请核对原页。')
    const covered=new Set(result.blocks.map(b=>b.page))
    const missing=pages.filter(p=>!p.toc&&!covered.has(p.page)&&!empty.includes(p.page)).map(p=>p.page)
    if(missing.length)result.notice.push('未找到可索引的正文段落，涉及第 '+missing.join('、')+' 页。')
    if(!result.blocks.length)throw failure('未识别到可用正文。请检查是否只有目录、图片或加密内容。')
    const actual=n=>pageAliases[n]??n
    if(Object.keys(pageAliases).length){
      result.pageAliases=pageAliases
      for(const b of result.blocks)b.page=actual(b.page)
    }
    return {...result,pages:doc.numPages,ocr:ocr.map(actual),empty:empty.map(actual),uncertain:uncertain.map(actual)}
  }catch(e){
    if(e.status)throw e
    if(e.name==='PasswordException')throw failure('PDF 已加密，请先使用可阅读的版本。')
    throw failure('无法解析这份 PDF，请检查文件是否完整或更换可复制文字的版本。')
  }finally{
    for(const worker of Object.values(workers))await worker.terminate()
    await task.destroy().catch(()=>{})
  }
}
