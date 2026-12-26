import React,{createContext,useContext,useEffect,useLayoutEffect,useRef,useState} from 'react'
import {BookOpen,LoaderCircle} from 'lucide-react'
import {profileHeaders} from '../core'
import './PdfSheet.css'

const Source=createContext(null)

// PDF.js caches a page proxy by number. A rapid jump or a page that is shared
// between sections can temporarily give two mounted views the same proxy.
function sharedDocument(pdf,TextLayer){
 const pages=new Map()
 return {TextLayer,acquire(number){
  let entry=pages.get(number)
  if(!entry){
   entry={ready:pdf.getPage(number),users:0}
   pages.set(number,entry)
  }
  entry.users++
  return {ready:entry.ready,release(){
   if(--entry.users)return
   pages.delete(number)
   entry.ready.then(sheet=>{
    if(!pages.has(number)&&!sheet.destroyed)sheet.cleanup()
   }).catch(()=>{})
  }}
 }}
}

export function PdfDocument({book,onFallback,children}){
 return <DocumentSource key={book.id} id={book.id} onFallback={onFallback}>{children}</DocumentSource>
}

// One document (and one worker) remains open as the virtual list recycles
// sheets. Only changing the material or leaving the PDF view closes it.
function DocumentSource({id,onFallback,children}){
 const [doc,setDoc]=useState(null),[failed,setFailed]=useState(false)

 useEffect(()=>{
  let closed=false,task
  const fail=()=>{
   if(closed)return
   closed=true
   clearTimeout(timer)
   task?.destroy().catch(()=>{})
   setFailed(true)
  }
  const timer=setTimeout(fail,35000)
  async function open(){
   const base=new URL('/pdfjs/',location.origin).href
   const api=await import(/* @vite-ignore */ base+'pdf.min.mjs')
   if(closed)return
   api.GlobalWorkerOptions.workerSrc=base+'pdf.worker.min.mjs'
   task=api.getDocument({
    url:'/api/books/'+encodeURIComponent(id)+'/pdf',httpHeaders:profileHeaders(),disableRange:true,
    cMapUrl:base+'cmaps/',standardFontDataUrl:base+'standard_fonts/',
    wasmUrl:base+'wasm/',iccUrl:base+'iccs/',useWorkerFetch:true,
    maxImageSize:30000000,disableWorkerRendering:true,verbosity:0
   })
   const pdf=await task.promise
   clearTimeout(timer)
   if(!closed)setDoc(sharedDocument(pdf,api.TextLayer))
  }
  open().catch(fail)
  return ()=>{
   clearTimeout(timer)
   if(!closed)task?.destroy().catch(()=>{})
   closed=true
  }
 },[id])

 return <Source.Provider value={{doc,failed,onFallback}}>{children}</Source.Provider>
}

function clearFrame(node){
 const canvas=node.querySelector('canvas')
 if(canvas)canvas.width=canvas.height=0
 node.replaceChildren()
}

export function PdfPage({page,onRatio}){
 const {doc,failed:unavailable,onFallback}=useContext(Source)
 const host=useRef(null),paper=useRef(null),notify=useRef(onRatio)
 const [width,setWidth]=useState(0)
 const [rendered,setRendered]=useState(null),[error,setError]=useState(null)

 useLayoutEffect(()=>{notify.current=onRatio},[onRatio])
 useLayoutEffect(()=>{
  const node=paper.current
  setRendered(null)
  return ()=>clearFrame(node)
 },[page])

 useLayoutEffect(()=>{
  const node=host.current
  let timer,lastWidth=node.clientWidth
  setWidth(lastWidth)
  const observer=new ResizeObserver(()=>{
   if(node.clientWidth===lastWidth)return
   lastWidth=node.clientWidth
   clearTimeout(timer)
   timer=setTimeout(()=>setWidth(lastWidth),85)
  })
  observer.observe(node)
  return ()=>{observer.disconnect();clearTimeout(timer)}
 },[])

 useEffect(()=>{
  if(!doc||!width||!page)return
  const lease=doc.acquire(page)
  let cancelled=false,painting,layer
  function cancel(){
   if(cancelled)return
   cancelled=true
   clearTimeout(timer)
   painting?.cancel()
   layer?.cancel()
   lease.release()
  }
  function fail(){
   if(cancelled)return
   cancel()
   setError(page)
  }
  const timer=setTimeout(fail,25000)
  setError(null)
  async function paint(){
   const sheet=await lease.ready
   if(cancelled)return
   const scale=width/sheet.getViewport({scale:1}).width
   const viewport=sheet.getViewport({scale})
   const w=viewport.width,h=viewport.height
   if(!(w>0&&h>0&&Number.isFinite(w*h)))throw Error('无效的页面尺寸')
   // Several sheets may be visible at once. Limit each backing buffer to
   // about 24 MB, even when the document is zoomed on a high-DPI screen.
   const ratio=Math.min(Math.max(1.5,window.devicePixelRatio||1),2,8192/Math.max(w,h),Math.sqrt(6e6/(w*h)))
   const canvas=document.createElement('canvas')
   canvas.width=Math.ceil(w*ratio)
   canvas.height=Math.ceil(h*ratio)
   canvas.setAttribute('aria-label','教材 PDF 第 '+page+' 页')
   painting=sheet.render({canvas,viewport,transform:[ratio,0,0,ratio,0,0]})
   await painting.promise
   if(cancelled)return
   painting=null
   clearTimeout(timer)
   // Swap a completed frame in one operation, never draw into the live page.
   clearFrame(paper.current)
   paper.current.append(canvas)
   setRendered(page)
   notify.current?.(page,h/w)
   try{
    const text=document.createElement('div')
    text.className='pdfSheetText'
    text.style.setProperty('--total-scale-factor',String(scale*sheet.userUnit))
    layer=new doc.TextLayer({textContentSource:sheet.streamTextContent(),container:text,viewport})
    await layer.render()
    layer=null
    if(!cancelled&&text.childElementCount)paper.current.append(text)
   }catch{/* Scanned PDFs and invalid text layers can still display the image. */}
  }
  paint().catch(fail)
  return cancel
 },[doc,width,page])

 const failed=unavailable||error===page
 const busy=!failed&&rendered!==page
 return <div ref={host} className="pdfSheet" aria-busy={busy} data-pdf-page={page}>
  <div ref={paper} className="pdfSheetPaper" hidden={failed||busy}/>
  {busy&&<div className="pdfSheetMessage" role="status"><LoaderCircle size={18} className="spin"/>正在打开 PDF 第 {page} 页…</div>}
  {failed&&<div className="pdfSheetMessage" role="alert">
   <span>{unavailable?'暂时无法打开原版 PDF。':'PDF 第 '+page+' 页无法显示。'}</span>
   {onFallback&&<button type="button" className="soft" onClick={()=>onFallback(page)}><BookOpen size={16}/>切换到文字</button>}
  </div>}
 </div>
}
