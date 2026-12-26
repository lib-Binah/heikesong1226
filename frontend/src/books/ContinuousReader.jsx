import React,{useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {BookOpen,LoaderCircle,Quote} from 'lucide-react'
import {api,useApp} from '../core'
import {MathText} from './MathText'
import {PdfDocument,PdfPage} from './PdfSheet'
import {pageMetrics,rowAt,visibleWindow} from '../../../shared/reader.mjs'

const emptyRows=new Map()

// Scrolling can pass dozens of pages. Request only the current window, and
// keep a small cache for reverse scrolling. Prefetch never records progress.
export function usePageWindow(book,project,pages,index,range){
 const [cache,setCache]=useState({id:null,rows:new Map()})
 const [error,setError]=useState(null),[retry,tryAgain]=useState(0)
 const active=pages[index]
 const wanted=range.book===book.id&&index>=range.first&&index<range.end
   ?pages.slice(range.first,range.end):pages.slice(Math.max(0,index-1),index+2)
 const rows=cache.id===book.id?cache.rows:emptyRows
 const missing=wanted.filter(p=>!rows.has(p))
 const request=missing.join(',')
 useEffect(()=>{
  if(!request)return
  let alive=true
  const id=book.id
  const load=async()=>{
   const {pages:batch}=await api('books/'+id+'/pages',{project:project.id,pages:missing.slice(0,12)})
   if(!alive)return
   setCache(old=>{
    const next=new Map(old.id===id?old.rows:[])
    for(const {page,blocks} of batch)next.set(page,blocks)
    for(const page of next.keys()){
     if(next.size<=36)break
     if(!wanted.includes(page))next.delete(page)
    }
    return {id,rows:next}
   })
   setError(null)
  }
  const timer=setTimeout(()=>load().catch(e=>{if(alive)setError({id,request,text:e.message})}),45)
  return ()=>{alive=false;clearTimeout(timer)}
 },[book.id,project.id,request,retry])
 return {rows,blocks:rows.get(active),error:error?.id===book.id&&error.request===request?error.text:'',
   retry:()=>{setError(null);tryAgain(n=>n+1)}}
}

export function useProgress({scope,project,book,page,ready,onRecord}){
 const {busy,data}=useApp()
 const [failed,fail]=useState(null),[retry,tryAgain]=useState(0)
 const key=[project.id,book.id,scope.chapter,scope.section,scope.point,page].join('/')
 const latest=useRef('')
 useEffect(()=>{
   if(!ready||busy||latest.current===key)return
   // Commit a stop, never every page we pass while dragging the scrollbar.
   const save=async()=>{
    latest.current=key
    const result=await api('books/'+book.id+'/read',{...scope,project:project.id,page,asyncProgress:data.mode==='cloud'})
    await onRecord(result.record,result.jobId)
    fail(f=>f?.key===key?null:f)
   }
   const timer=setTimeout(()=>save().catch(e=>{if(latest.current===key){latest.current='';fail({key,text:e.message})}}),500)
   return ()=>clearTimeout(timer)
 },[key,ready,busy,retry])
 return {error:failed?.key===key?failed.text:'',retry:()=>{fail(null);tryAgain(n=>n+1)}}
}

function Passage({blocks,onQuote,disabled,highlight}){
 const [selection,setSelection]=useState(null)
 const capture=e=>{
  const sel=window.getSelection()
  if(!sel?.rangeCount||sel.isCollapsed||!e.currentTarget.contains(sel.getRangeAt(0).commonAncestorContainer)){setSelection(null);return}
  const str=sel.toString().trim()
  const normalize=s=>s.replace(/\s+/gu,'')
  const index=blocks.findIndex(b=>normalize(b.text).includes(normalize(str)))
  setSelection(index>=0&&str.length>1&&str.length<=600?{str,index}:null)
 }
 return <article className="deskText" onMouseUp={capture} onTouchEnd={capture} onKeyUp={capture}>
   {blocks.map((b,i)=><section key={b.id} className={highlight===b.id?'cited':''} data-passage={b.id}>
    <div className="between">
     <b><MathText text={b.topic}/></b>
     <button className="link" disabled={disabled} onMouseDown={e=>e.preventDefault()} onClick={()=>{
       onQuote(selection?.index===i?selection.str:b.text,b)
       setSelection(null)
     }}><Quote size={14}/>{selection?.index===i?'引用选中内容':'引用这段'}</button>
    </div>
    <p><MathText text={b.text}/></p>
    {b.note&&<small className="editorNote">平台校注　{b.note}</small>}
   </section>)}
 </article>
}

function TextSheet({page,blocks,onHeight,onOriginal,disabled,highlight,onQuote}){
 const el=useRef(null)
 useLayoutEffect(()=>{
  if(!blocks)return
  const node=el.current
  const measure=()=>{if(node.offsetHeight)onHeight(page,node.offsetHeight)}
  measure()
  const observer=new ResizeObserver(measure)
  observer.observe(node)
  return ()=>observer.disconnect()
 },[page,blocks,onHeight])
 return <div ref={el}>
  {blocks?.length?<Passage {...{blocks,disabled,highlight,onQuote}}/>:
   <div className="unreadableSheet">{blocks?<><span>第 {page} 页没有可检索的文字。</span>
    <button className="soft" onClick={()=>onOriginal(page)}><BookOpen size={16}/>查看原版</button></>:
     <><LoaderCircle className="spin" size={16}/>正在读取第 {page} 页…</>}</div>}
 </div>
}

function useViewport(node){
 const [size,setSize]=useState({width:0,height:0})
 useLayoutEffect(()=>{
  const el=node.current
  const observer=new ResizeObserver(([e])=>{
   const width=Math.floor(e.contentRect.width),height=el.clientHeight
   if(width&&height)setSize(old=>old.width===width&&old.height===height?old:{width,height})
  })
  observer.observe(el)
  return ()=>observer.disconnect()
 },[])
 return size
}

// Keep an anchor relative to the current sheet. Changing column width, zoom,
// or a measured page height must not move the reader to a different page.
export function ContinuousReader({book,pages,index,place,zoom,text,rows,position,onRange,onScrollPage,onOriginal,
 onFallback,onQuote,disabled}){
 const well=useRef(null),oldLayout=useRef(null),lastTop=useRef(0),lastJump=useRef(null)
 const waitingForQuote=useRef(null)
 const {width,height}=useViewport(well)
 const paperWidth=text?width:Math.round(width*zoom)
 const [ratios,saveRatios]=useState({})
 const [measurements,saveHeights]=useState({size:'',data:{}})
 const size=width+'/'+zoom
 const heights=measurements.size===size?measurements.data:null
 const setRatio=React.useCallback((n,r)=>saveRatios(prev=>prev[n]===r?prev:{...prev,[n]:r}),[])
 const setHeight=React.useCallback((n,h)=>saveHeights(prev=>{
   const data=prev.size===size?prev.data:{}
   return data[n]===h?prev:{size,data:{...data,[n]:h}}
 }),[size])
 const layout=useMemo(()=>pageMetrics(pages,paperWidth,ratios,text?heights||{}:null),[pages,paperWidth,ratios,heights,text])
 const [range,setRange]=useState([Math.max(0,index-1),index+2])
 const row=layout.rows[index]
 function updateWindow(y){
   const [first,end]=visibleWindow(layout.rows,y,height)
   setRange(old=>old[0]===first&&old[1]===end?old:[first,end])
 }
 useLayoutEffect(()=>{
   onRange({book:book.id,first:range[0],end:range[1]})
 },[book.id,range,onRange])
 useLayoutEffect(()=>{
   const el=well.current
   if(!width||!height)return
   const old=oldLayout.current
   const jump=!old||lastJump.current!==place&&!place.scrolling
   lastJump.current=place
   let top=el.scrollTop
   if(jump){
     top=row.top+(place.restore??0)*row.height
     waitingForQuote.current=place.cited||null
     el.scrollLeft=0
   }else if(old!==layout){
     const before=old.rows[index]
     top=row.top+(lastTop.current-before.top)/before.height*row.height
   }
   oldLayout.current=layout
   const target=waitingForQuote.current
   if(target&&rows.has(row.page)){
     const blocks=rows.get(row.page)
     const offset=blocks.findIndex(b=>b.id===target)
     const cited=text&&el.querySelector('[data-passage="'+target+'"]')
     if(cited){
       top=cited.getBoundingClientRect().top-el.getBoundingClientRect().top+el.scrollTop-height*.2
       waitingForQuote.current=null
     }else if(!text&&offset>=0){
       const chars=items=>items.reduce((s,b)=>s+b.text.length,0)
       const fraction=(chars(blocks.slice(0,offset))+.5*blocks[offset].text.length)/chars(blocks)
       top=row.top+Math.max(0,Math.min(row.height-height,row.height*fraction-height*.5))
       waitingForQuote.current=null
     }
   }
   if(el.clientHeight){
    el.scrollTop=top
    lastTop.current=el.scrollTop
    position.current=(el.scrollTop-row.top)/row.height
    updateWindow(el.scrollTop)
   }
 },[layout,place,index,width,height,rows,range[0],range[1]])
 function scroll(e){
  const el=e.currentTarget
  const y=el.scrollTop
  if(!el.clientHeight||Math.abs(y-lastTop.current)<.5)return
  waitingForQuote.current=null
  lastTop.current=y
  const anchor=y>=el.scrollHeight-el.clientHeight-1?layout.rows.at(-1):rowAt(layout.rows,y+height*.34)
  position.current=(y-anchor.top)/anchor.height
  updateWindow(y)
  if(anchor.index!==index)onScrollPage(anchor.page)
 }
 const sheets=width>0&&layout.rows.slice(range[0],range[1]).map(r=>
  <div key={r.page} data-sheet={r.page} className="longSheet" style={{top:r.top,minHeight:text&&rows.has(r.page)?undefined:r.height}}>
   {text?<TextSheet page={r.page} blocks={rows.get(r.page)} onHeight={setHeight} highlight={place.cited}
      {...{onQuote,disabled,onOriginal}}/>:<PdfPage page={r.page} onRatio={setRatio}/>}
  </div>)
 return <div className="sheetWell" ref={well} style={{'--textZoom':zoom}} tabIndex={0} aria-label="教材内容" onScroll={scroll}>
   <div className="pageStack" style={{width:paperWidth,height:layout.height}}>
    {text?sheets:<PdfDocument book={book} onFallback={onFallback}>{sheets}</PdfDocument>}
   </div>
 </div>
}
