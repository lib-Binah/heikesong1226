import React,{useEffect,useState,useRef,useMemo} from 'react'
import {PanelLeft,ChevronLeft,ChevronRight,ChevronDown,BookOpen,BookOpenCheck,Columns2,
  Rows2,Maximize2,Minimize2,Minus,Plus,ExternalLink,Target,ArrowLeft,MessageCircleMore,
  LibraryBig,X,Search,GraduationCap,ListChecks,FileText} from 'lucide-react'
import {useApp} from '../core'
import {ContinuousReader,usePageWindow,useProgress} from './ContinuousReader'
import {ChapterRail} from './ChapterRail'
import {pageSequence,pageLocation} from '../../../shared/reader.mjs'
import {roles} from './Projects'
import {ReaderChat} from './ReaderChat'
import './readerDesk.css'

const wideScreen='(min-width: 1200px)'

// Only presentation preferences are shared. No reading content is written here.
function preference(key,fallback){
 try{return localStorage.getItem('learnmind.reader.'+key)??fallback}catch{return fallback}
}
function remember(key,value){
 try{localStorage.setItem('learnmind.reader.'+key,String(value))}catch{}
}
export function useReadingLayout(){
 const [split,setSplit]=useState(()=>preference('layout','split')==='split')
 return [split,()=>{remember('layout',split?'classic':'split');setSplit(!split)}]
}
export function LayoutSwitch({split,toggleLayout,loading}){
 return <button className="soft layoutSwitch" onClick={toggleLayout} disabled={loading} title={split?'切换到原来的单栏布局':'左侧教材，右侧 AI 助教'}>
  {split?<Rows2 size={16}/>:<Columns2 size={16}/>}{split?'经典布局':'分栏学习'}
 </button>
}
const ratioLimit=v=>Math.max(45,Math.min(74,v||63))
function Divider({ratio,resize}){
 const adjust=value=>{const r=ratioLimit(value);resize(r);remember('ratio',r)}
 return <div role="separator" tabIndex={0} aria-label="调整教材和助教的宽度" aria-orientation="vertical"
  aria-valuemin={45} aria-valuemax={74} aria-valuenow={Math.round(ratio)} title="拖动调整宽度，双击还原"
  className="deskDivider" onDoubleClick={()=>adjust(63)}
  onKeyDown={e=>{
   if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return
   e.preventDefault()
   adjust(e.key==='Home'?45:e.key==='End'?74:ratio+(e.key==='ArrowRight'?2:-2))
  }}
  onPointerDown={e=>{if(e.button===0){e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId)}}}
  onPointerMove={e=>{
   if(!e.currentTarget.hasPointerCapture(e.pointerId))return
   const box=e.currentTarget.parentElement.getBoundingClientRect()
   resize(ratioLimit(100*(e.clientX-box.left)/box.width))
  }}
  onLostPointerCapture={()=>remember('ratio',ratio)}><i/></div>
}

function PageNumber({page,max,go,disabled}){
 const [value,edit]=useState(null)
 return <form className="deskPage" onSubmit={e=>{
  e.preventDefault()
  const target=Number(value)
  if(value&&Number.isInteger(target))go(target)
  edit(null)
  e.currentTarget.querySelector('input').blur()
 }}>
  <input aria-label="PDF 页码" inputMode="numeric" autoComplete="off" disabled={disabled}
   value={value??String(page||'')} onFocus={e=>e.target.select()} onBlur={()=>edit(null)}
   onChange={e=>edit(e.target.value.replace(/\D/g,'').slice(0,4))}/>
  <span>/ {max}</span>
 </form>
}
const tools=[['ask','AI 答疑',MessageCircleMore],['guide','老师问我',GraduationCap],['quiz','随堂练习',ListChecks],['search','检索',Search]]
export function ReaderDesk({book,project,materials,scope,chapter,section,place,select,setPlace,switchMaterial,
 linked,setLinked,sidebar,stats,goal,onRecord,Activity}){
 const {busy,toast}=useApp()
 const [wide,setWide]=useState(()=>matchMedia(wideScreen).matches)
 const [pinned,setPinned]=useState(()=>preference('directory','open')==='open')
 const [floating,setFloating]=useState(false)
 const railOpen=wide?pinned:floating
 const [preferred,resize]=useState(()=>Number(preference('ratio','0')))
 const ratio=ratioLimit(preferred||(wide&&pinned?69:63))
 const toggleRail=()=>{
  if(wide){remember('directory',pinned?'closed':'open');setPinned(!pinned)}
  else setFloating(!floating)
 }
 useEffect(()=>{
  const media=matchMedia(wideScreen)
  const change=()=>{setWide(media.matches);setFloating(false)}
  media.addEventListener('change',change)
  return ()=>media.removeEventListener('change',change)
 },[])
 const [showText,setText]=useState(()=>preference('view','pdf')==='text')
 const [zoom,setZoom]=useState(1),[focus,setFocus]=useState(false)
 const [drawer,setDrawer]=useState(false),[mobileChat,setMobileChat]=useState(false)
 const [mode,setMode]=useState(place.mode==='quiz'?'quiz':'ask')
 const [whole,setWhole]=useState(place.chapter==='all')
 const [back,setBack]=useState(null),[prefill,setPrefill]=useState(null)
 const [search,setSearch]=useState('')
 const position=useRef(0)
 const [range,setRange]=useState({})
 const pages=useMemo(()=>pageSequence(book.pages,book.pageAliases),[book.pages,book.pageAliases])
 const point=section?.points.find(p=>p.id===scope.point)
 const targetPage=place.page??point?.from??section?.from??chapter.from
 const index=Math.max(0,pages.indexOf(book.pageAliases?.[targetPage]??targetPage))
 const page=pages[index]
 const identity=[project.id,book.id,scope.chapter,scope.section,scope.point,page].join('/')
 const windowData=usePageWindow(book,project,pages,index,range)
 const ready=windowData.blocks?.some(b=>b.chapter===chapter.id&&(!section||b.section===section.id)&&(!point||b.point===point.id))??false
 const progress=useProgress({scope,project,book,page,ready,onRecord})
 const error=windowData.error||progress.error
 const retry=windowData.error?windowData.retry:progress.retry
 const material=materials.find(m=>m.id===book.id)
 const label=place.outside?'PDF 第 '+page+' 页':section?.title||chapter.title
 // Track the visible section in the directory even when AI is scoped to the whole chapter.
 const railSection=section?.id||(place.scrolling&&!place.outside?pageLocation(book,page).section:'')
 const queryScope=whole?{book:book.id,chapter:'all',section:'',point:''}:scope
 const isGoal=project.goal?.book===book.id&&project.goal.chapter===chapter.id&&project.goal.section===scope.section
 const drawerButton=useRef(null)
 useEffect(()=>{
  const escape=e=>{
   if(e.key!=='Escape')return
   if(drawer){setDrawer(false);drawerButton.current?.focus()}
   else if(floating)setFloating(false)
   else setFocus(false)
  }
  window.addEventListener('keydown',escape)
  return ()=>window.removeEventListener('keydown',escape)
 },[drawer,floating])
 useEffect(()=>{
   if(place.scrolling)return
   setDrawer(false)
   setFloating(false)
   if(place.mode==='quiz'||place.mode==='search'){setMode(place.mode);setMobileChat(true)}
 },[place])
 function goPage(n,scrolling=false){
   if(!Number.isInteger(n)||n<1||n>book.pages){toast('请输入 1 到 '+book.pages+' 之间的页码');return}
   const actual=book.pageAliases?.[n]??n
   setPlace({...pageLocation(book,actual,scope),scrolling})
 }
 function jump(target){
   setWhole(false)
   setPlace({book:book.id,...target})
   setFloating(false)
   setMobileChat(false)
 }
 function openSource(b){
   setBack({...scope,page,restore:position.current})
   setPlace({book:b.book||book.id,chapter:b.chapter,section:b.section,page:b.page,cited:b.id})
   setMobileChat(false)
 }
 function tab(next,text=''){
   if(next==='search')setSearch(text)
   if(next==='ask'&&text)setPrefill({text,identity})
   setMode(next);setMobileChat(true)
 }
 function quote(excerpt,b){
   const selected={book:book.id,chapter:b.chapter,section:b.section,point:scope.point===b.point?b.point:'',page:b.page}
   setWhole(false)
   setPlace({...selected,scrolling:true})
   setPrefill({excerpt,identity:[project.id,book.id,selected.chapter,selected.section,selected.point,b.page].join('/')})
   tab('ask')
 }
 function toggleView(){
   remember('view',showText?'pdf':'text')
   setText(!showText)
 }
 const changeZoom=step=>setZoom(z=>Math.round(Math.min(2,Math.max(.65,z+step))*100)/100)
 return <div className={'readerDesk'+(focus?' focusDesk':'')+(mobileChat?' showChat':'')+(railOpen?' railOpen':'')} style={{'--readerWidth':ratio+'%'}}>
  <div className="mobileDeskTabs"><button aria-pressed={!mobileChat} onClick={()=>setMobileChat(false)}><BookOpen size={16}/>教材</button>
    <button aria-pressed={mobileChat} onClick={()=>setMobileChat(true)}><MessageCircleMore size={16}/>AI 助教</button></div>
  {railOpen&&<>
   {!wide&&<button className="railShade" aria-label="关闭目录遮罩" onClick={toggleRail}/>}
   <ChapterRail book={book} chapter={place.outside?null:chapter} sectionId={railSection} disabled={busy} onJump={jump} onClose={toggleRail}/>
  </>}
  <section className="panel deskLeft" aria-label="教材阅读">
   <div className="deskBar">
    <button className="deskCatalog" aria-label="目录" ref={drawerButton} aria-expanded={railOpen} onClick={toggleRail}><PanelLeft size={18}/>目录</button>
    <div className="deskTitle">
     <button title="展开或收起教材目录" onClick={toggleRail}><strong>{label}</strong><ChevronDown size={15}/></button>
     <small>{place.outside?'原版资料':chapter.title}{point?' · '+point.title:''}</small>
    </div>
    <button className={'deskGoal'+(isGoal?' active':'')} aria-label="学习目标" title={isGoal?'查看学习目标':'设置本章或本节的学习目标'} onClick={()=>setDrawer('goal')}>
      <Target size={17}/><span>{isGoal?'当前目标':'学习目标'}</span>
    </button>
    <button className="deskIcon" title={focus?'退出专注模式':'专注模式'} aria-label={focus?'退出专注模式':'专注模式'} onClick={()=>setFocus(!focus)}>{focus?<Minimize2/>:<Maximize2/>}</button>
   </div>
   <div className="sheetTools">
    {back&&<button className="deskIcon backToRead" title="返回之前的阅读位置" aria-label="返回之前的阅读位置" onClick={()=>{setPlace(back);setBack(null)}} disabled={busy}><ArrowLeft/></button>}
    <label className="materialSwitch" title={book.title}><BookOpenCheck size={16}/>{roles[material.role]}<ChevronDown size={14}/>
     <select aria-label="切换项目资料" value={book.id} disabled={busy} onChange={e=>switchMaterial(e.target.value)}>
      {materials.map(m=><option value={m.id} key={m.id}>{roles[m.role]} · {m.title}</option>)}
     </select>
    </label>
    <button className="deskIcon manageReading" aria-label="项目资料与管理" title="项目资料与管理" onClick={()=>setDrawer('books')}><LibraryBig/></button>
    <div className="pageTools">
     <button className="deskIcon" aria-label="上一页" disabled={busy||index<1} onClick={()=>goPage(pages[index-1])}><ChevronLeft/></button>
     <PageNumber page={page} max={book.pages} go={goPage} disabled={busy||!page}/>
     <button className="deskIcon" aria-label="下一页" disabled={busy||index<0||index>=pages.length-1} onClick={()=>goPage(pages[index+1])}><ChevronRight/></button>
    </div>
    <div className="zoomTools">
     <button className="deskIcon" disabled={zoom<=.65} aria-label="缩小" onClick={()=>changeZoom(-.15)}><Minus/></button>
     <button className="zoomFactor" title="恢复适宽" onClick={()=>setZoom(1)}>{Math.round(zoom*100)}%</button>
     <button className="deskIcon" disabled={zoom>=2} aria-label="放大" onClick={()=>changeZoom(.15)}><Plus/></button>
    </div>
    <button className="switchText" onClick={toggleView} title={showText?'切换到 PDF 原版':'切换为文字，可选段提问'}>{showText?<BookOpen size={16}/>:<FileText size={16}/>}{showText?'原版':'文字'}</button>
    <a className="deskIcon" aria-label="在新标签页打开原 PDF" title="在新标签页打开原 PDF" href={'/api/books/'+book.id+'/pdf#page='+(page||1)} target="_blank" rel="noreferrer"><ExternalLink/></a>
   </div>
   <ContinuousReader key={book.id} {...{book,pages,index,place,zoom,position}} text={showText} rows={windowData.rows}
    onRange={setRange} onScrollPage={n=>goPage(n,true)} onFallback={()=>setText(true)} disabled={busy} onQuote={quote}
    onOriginal={n=>{setText(false);goPage(n)}}/>
   <div className="sheetFoot">
    {error?<button onClick={retry}>{error} · 重试</button>:<small>
     {windowData.blocks&&!ready?'本页无可检索正文':(showText?'连续阅读 · 文字':'连续阅读 · PDF')}
     {book.ocr.includes(page)&&' · '+(showText?'扫描识别，公式请核对原版':'扫描版')}{book.pageAliases&&Object.values(book.pageAliases).includes(page)&&' · 清晰副本'}</small>}
    <button disabled={busy||!ready} onClick={()=>tab('ask','请解释这一页的主要内容。')}><MessageCircleMore size={14}/>就本页提问</button>
   </div>
  </section>
  <Divider ratio={ratio} resize={resize}/>
  <section className="panel deskRight" aria-label="AI 助教">
   <div className="deskTabs">
    {tools.map(([key,name,Icon])=><button key={key} aria-pressed={mode===key} disabled={busy} onClick={()=>tab(key)} title={key==='search'?'检索检查':undefined}>
     <Icon size={16}/>{name}</button>)}
   </div>
   <div className="dockContext">
    <label className="scopeSelect"><BookOpen size={14}/><span>{whole&&['ask','search'].includes(mode)?'全书':point?'当前知识点':section?'当前小节':'当前章节'}</span>
     <ChevronDown size={13}/>
     <select aria-label="学习范围" value={whole&&['ask','search'].includes(mode)?'all':scope.point||scope.section||chapter.id} disabled={busy}
      onChange={e=>{
       const id=e.target.value
       setWhole(id==='all')
       if(id==='all')return
       const sec=chapter.sections.find(s=>s.id===id)
       if(id===chapter.id)select(chapter.id)
       else if(sec)select(chapter.id,sec.id)
       else if(section)select(chapter.id,section.id,id)
      }}>
      {['ask','search'].includes(mode)&&<option value="all">全书检索</option>}
      <option value={chapter.id}>整章 · {chapter.title}</option>
      {chapter.sections.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}
      {section&&<optgroup label="本节知识点">{section.points.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}</optgroup>}
     </select>
    </label>
    {mode==='ask'&&materials.length>1?<label className="linkToggle"><input type="checkbox" checked={linked} disabled={busy} onChange={e=>setLinked(e.target.checked)}/>联查项目资料</label>:
     <small>{roles[material.role]} · {page?'第 '+page+' 页':'读取中'}</small>}
   </div>
   <ReaderChat {...{book,project,linked,identity,mode,prefill,onRecord,tab,page}}
    scope={queryScope} onOpen={openSource} title={label} ready={ready}/>
   {mode!=='ask'&&<div className="activityScroll" key={mode}>
     <Activity key={[book.id,scope.chapter,scope.section,scope.point,mode,mode==='search'&&whole,search].join('/')}
      {...{book,project,linked,setLinked,mode,onRecord}} scope={mode==='search'?queryScope:scope} onTab={tab} onOpen={openSource} prompt={mode==='search'?search:''}/>
   </div>}
  </section>
  {drawer&&<div className="catalogShade" onClick={e=>{if(e.target===e.currentTarget)setDrawer(false)}}>
   <section className="panel deskDrawer" aria-label="教材目录与学习目标">
    <div className="between drawerTop"><h2><BookOpen size={18}/>{drawer==='goal'?'目标与进度':'项目资料与管理'}</h2><button className="icon" onClick={()=>setDrawer(false)} aria-label="关闭面板"><X size={18}/></button></div>
    {drawer==='goal'?<>{goal}{stats}</>:<>{sidebar}{goal}{stats}</>}
   </section>
  </div>}
 </div>
}
