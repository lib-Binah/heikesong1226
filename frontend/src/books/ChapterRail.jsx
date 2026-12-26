import React,{useId,useLayoutEffect,useRef,useState} from 'react'
import {ChevronRight,ListTree,PanelLeftClose,Search,X} from 'lucide-react'
import './chapterRail.css'

const compact=text=>text.normalize('NFKC').replace(/\s+/g,'').toLowerCase()

export function ChapterRail({book,...props}){
 // Chapter IDs restart at c1 in every book. Reset the filter and expanded
 // branches when the student switches between a textbook and its solutions.
 return <Directory key={book.id} book={book} {...props}/>
}

function Directory({book,chapter,sectionId,onJump,onClose,disabled}){
 const [query,setQuery]=useState('')
 const [expanded,setExpanded]=useState(()=>new Set([chapter?.id]))
 const [foldedResults,setFoldedResults]=useState(new Set())
 const search=useRef(null),list=useRef(null),prefix=useId()
 const filter=compact(query)
 const chapterId=chapter?.id
 const currentOpen=expanded.has(chapterId)

 useLayoutEffect(()=>{
  if(chapterId)setExpanded(open=>open.has(chapterId)?open:new Set(open).add(chapterId))
 },[chapterId,sectionId])

 useLayoutEffect(()=>{
  const container=list.current
  if(filter){container.scrollTop=0;return}
  const active=container.querySelector('[aria-current="location"]')||container.querySelector('.railActive .railHeading')
  if(!active)return
  // Never scroll the PDF or the whole workspace when the current section moves.
  const row=active.getBoundingClientRect(),box=container.getBoundingClientRect()
  if(row.top<box.top||row.bottom>box.bottom)
   container.scrollTop+=row.top-box.top-(box.height-row.height)/2
 },[chapterId,sectionId,currentOpen,filter])

 function changeQuery(value){
  setQuery(value)
  setFoldedResults(new Set())
 }
 function toggle(id){
  const set=filter?setFoldedResults:setExpanded
  set(previous=>{
   const next=new Set(previous)
   if(next.has(id))next.delete(id)
   else next.add(id)
   return next
  })
 }
 function entry(c,s){
  const item=s||c
  const page=book.pageAliases?.[item.from]??item.from
  const current=c.id===chapterId&&(s?s.id===sectionId:!sectionId)
  const note=page!==item.from?'（第 '+item.from+' 页的清晰副本）':''
  return <button className="railJump" disabled={disabled} aria-current={current?'location':undefined}
   title={item.title+' · PDF 第 '+page+' 页'+note}
   onClick={()=>{
    if(filter)changeQuery('')
    setExpanded(previous=>new Set(previous).add(c.id))
    onJump({chapter:c.id,section:s?.id??'',page})
   }}>
   <span>{item.title}</span>
   <small aria-label={'PDF 第 '+page+' 页'+note}>{page}</small>
  </button>
 }
 const chapters=book.chapters.map(c=>{
  const sections=!filter||compact(c.title).includes(filter)
    ?c.sections:c.sections.filter(s=>compact(s.title).includes(filter))
  if(filter&&!sections.length&&!compact(c.title).includes(filter))return null
  const open=filter?!foldedResults.has(c.id):expanded.has(c.id)
  const id=prefix+'-'+c.id
  return <li key={c.id} className={c.id===chapterId?'railActive':''}>
   <div className="railHeading">
    {sections.length>0&&<button className="railExpand" aria-expanded={open}
     aria-controls={id} aria-label={(open?'折叠':'展开')+c.title} onClick={()=>toggle(c.id)}>
     <ChevronRight size={15}/>
    </button>}
    {entry(c)}
   </div>
   {sections.length>0&&<ol id={id} hidden={!open}>
    {open&&sections.map(s=><li key={s.id}>{entry(c,s)}</li>)}
   </ol>}
  </li>
 }).filter(Boolean)

 return <section className="panel chapterRail" aria-label="教材目录"
  onKeyDown={e=>{
   if(e.key!=='Escape')return
   e.stopPropagation()
   if(query){changeQuery('');search.current.focus()}
   else onClose()
  }}>
  <header>
   <h2><ListTree/>教材目录</h2>
   <button aria-label="收起目录" title="收起目录" onClick={onClose}><PanelLeftClose size={17}/></button>
  </header>
  <div className="railSearch">
   <Search size={15}/>
   <input ref={search} type="text" aria-label="搜索章节" placeholder="搜索章、节或编号"
    value={query} onChange={e=>changeQuery(e.target.value)} autoComplete="off"/>
   {query&&<button aria-label="清除搜索" onClick={()=>{changeQuery('');search.current.focus()}}><X size={15}/></button>}
  </div>
  <div ref={list} className="railScroll">
   {chapters.length?<ol>{chapters}</ol>:<small role="status">没有匹配的章节</small>}
  </div>
 </section>
}
