import React,{useEffect,useRef,useState} from 'react'
import {BookOpen,LibraryBig,UploadCloud,FileText,ArrowRight,LoaderCircle,Database,ChevronDown,ChevronLeft,ChevronRight,ExternalLink,RefreshCw,Trash2,MessageCircleMore,Search,GraduationCap,ListChecks,Send,Check,ArrowUpRight} from 'lucide-react'
import {useApp,api,modes,RoleIcon,teachers} from '../core'
import {MathText} from './MathText'
import {ReaderDesk,LayoutSwitch,useReadingLayout} from './ReaderDesk'
import './books.css'
import {ProjectImport,ProjectShelf,GoalBar,roles,materialsFor,memberships,summary,projectPath} from './Projects'
import {matchingScope} from '../../../shared/headings.mjs'

const Materials=React.createContext([])
const blockKey=b=>[b.book,b.id].join('/')
function SourceName({block}){
 const materials=React.useContext(Materials)
 const material=materials.find(m=>m.id===block.book)
 const role=material?.role||block.role
 return materials.length>1?<><span className={'sourceTag '+role}>{roles[role]}</span>{material?.title||block.bookTitle} · </>:null
}

const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const tabs=[['read','阅读',BookOpen],['guide','老师问我',GraduationCap],['ask','我问老师',MessageCircleMore],['quiz','随堂练习',ListChecks],['search','检索检查',Search]]
const bookTabs=tabs.filter(([id])=>id==='ask'||id==='search')
const route=(book,op)=>'books/'+book.id+'/'+op
const pageRange=({from,to})=>from?'第 '+from+(to&&to!==from?'–'+to:'')+' 页':''
const chapterCount=book=>book.chapters.filter(c=>!c.cover&&!/^(?:附录|索引|参考文献)/.test(c.title)).length

function LessonTeacher({role,children}){
 return <div className="lessonTeacher"><RoleIcon role={role}/><div><b>{teachers[role][0]}</b><small>{children}</small></div></div>
}
function PageLink({book,page}){
 const original=Object.entries(book.pageAliases||{}).find(([,p])=>p===page)?.[0]
 return <a target="_blank" rel="noreferrer" className="pageLink" href={'/api/'+route(book,'pdf')+'#page='+page}>{original?'第 '+original+' 页的清晰副本 · ':book.ocr.includes(page)?'扫描页 · ':''}PDF 第 {page} 页 <ArrowUpRight size={14}/></a>
}
function Note({block}){
 return block.note?<small className="editorNote"><b>平台校注</b>　{block.note}</small>:null
}
function QuotedText({block,items}){
 const fragments=items.filter(b=>blockKey(b)===blockKey(block)&&b.quote).map(b=>b.quote.replace(/\s/g,''))
 const compact=block.text.replace(/\s/g,'')
 const covered=new Set()
 for(const quote of fragments){
   const i=compact.indexOf(quote)
   if(i>=0)for(let j=i;j<i+quote.length;j++)covered.add(j)
 }
 return <p><MathText text={block.text} covered={covered}/></p>
}
function SourceLinks({book,block,onOpen}){
 const {busy}=useApp()
 const materials=React.useContext(Materials)
 const source=block.book?materials.find(b=>b.id===block.book):book
 if(!source)return <small>原资料不可用</small>
 return <div className="sourceLinks">
   <button className="link" disabled={busy} onClick={()=>onOpen(block)}>读原文 <ChevronRight size={14}/></button>
   <PageLink book={source} page={block.page}/>
 </div>
}
function Evidence({book,items,onOpen}){
 const materials=React.useContext(Materials)
 if(!items?.length)return null
 const unique=[...new Map(items.map(b=>[blockKey(b),b])).values()]
 return <div className="bookEvidence"><b>教材依据</b>{unique.map(b=><div key={blockKey(b)}>
  <div className="between"><small><SourceName block={b}/>#{b.id} · <MathText text={[b.chapterTitle,b.sectionTitle,b.topic].filter(Boolean).join(' · ')}/></small><SourceLinks book={book} block={b} onOpen={onOpen}/></div>
  <QuotedText block={b} items={items}/>
  <Note block={b}/>
  {(materials.find(m=>m.id===b.book)||book).ocr.includes(b.page)&&<small className="warn">文字来自扫描识别，请对照原 PDF 核实数字与符号。</small>}
 </div>)}</div>
}
function Diagnostics({book}){
 const {health:h}=book
 return <details className="ragDetails"><summary><Database size={15}/>{h.ready?'向量索引就绪':'索引需要重建'} · {h.valid||0}/{h.expected} <ChevronDown size={14}/></summary>
   <small>{h.engine} {h.version} · {h.dimensions} 维</small><small>{h.model}</small>
   <small>正文覆盖 {h.indexedPages} / {book.pages} 页 · 本地识别 {book.ocr.length} 页</small>
   {book.empty.length>0&&<small>未提取到文字的页码　{book.empty.join('、')}</small>}
   {book.uncertain.length>0&&<small>需核对的扫描页　{book.uncertain.join('、')}</small>}
   {book.notice.map(n=><small key={n}>{n}</small>)}
   <small>{h.intact?'正文、页码与向量对应关系通过完整性校验。':'索引与导入时的数据不符，请在管理中重建。'}复杂排版、公式和图表请查看原 PDF。</small>
 </details>
}
function Retrieval({book,result,onOpen,onTab,query}){
 const {busy}=useApp()
 const materials=React.useContext(Materials)
 if(!result)return null
 const why=result.hits[0]?.why
 const summary=result.reason||(result.weak?'相关性偏低，系统不会据此自动回答。':
   result.overview?'从不同章节或知识点抽取代表段落，概览可能无法覆盖所有细节。':
   why==='题号定位'?'已定位题号，检索范围包含该题的跨页解答。':
   why==='页码定位'?'已按 PDF 页码筛选，再按相关性排序。':'按语义和关键词匹配，多个问题分别检索。')
 return <div className="retrieval">
  <div className="notice" role="status">{summary}<small>范围内 {result.searched} 段 · 最终上下文 {result.context.length} 段，共 {result.chars} 字
   {materials.length===1&&result.dense.length>0&&<><br/>纯向量排序　{result.dense.map(n=>'#'+n).join('、')}</>}</small></div>
  {result.hits.map((hit,i)=><article key={blockKey(hit)}>
   <div className="between"><b>{i+1}. <MathText text={hit.topic}/></b><SourceLinks book={book} block={hit} onOpen={onOpen}/></div>
   <small><SourceName block={hit}/>#{hit.id} · {hit.chapterTitle} · {hit.sectionTitle} · {hit.why} · 语义 {hit.semantic.toFixed(3)} · 关键词 {hit.keyword.toFixed(3)}</small><p><MathText text={hit.text}/></p>
   <Note block={hit}/>
  </article>)}
  {result.context.length>0&&<details><summary>查看答疑会使用的段落，含相邻原文</summary>{result.context.map(b=><p key={blockKey(b)}><b><SourceName block={b}/>#{b.id} · 第 {b.page} 页　</b><MathText text={b.text}/></p>)}</details>}
  {!result.weak&&<button className="soft" disabled={busy} onClick={()=>onTab('ask',query)}><MessageCircleMore size={16}/>把这个问题带去问老师</button>}
 </div>
}

function Activity({book,project,linked,setLinked,scope,mode,onTab,onRecord,onOpen,initialPage,prompt}){
 const {run,busy,data}=useApp()
 const [input,setInput]=useState(prompt||''),[level,setLevel]=useState('自动')
 const [result,setResult]=useState(null),[choice,select]=useState(-1),[grade,setGrade]=useState(null)
 const [student,setStudent]=useState(''),[reply,setReply]=useState(null),[working,setWorking]=useState(false)
 const [error,setError]=useState('')
 const alive=useRef(true),readNumber=useRef(0)
 const canLink=project.materials.length>1&&['ask','search'].includes(mode)
 const body={project:project.id,chapter:scope.chapter,section:scope.section,point:scope.point,...(canLink?{linked}:{})}
 const read=async page=>{
  const n=++readNumber.current
  const current=()=>alive.current&&readNumber.current===n
  setWorking('read');setError('')
  try{
   const value=await api(route(book,'read'),{...body,page,asyncProgress:data.mode==='cloud'})
   if(current()){setResult(value);setWorking(false)}
   if(value.jobId){
     const record=await onRecord(null,value.jobId)
     if(current())setResult({...value,record})
   }else if(current())onRecord(value.record)
  }catch(e){if(current())setError(e.message)}
  finally{if(current())setWorking(false)}
 }
 useEffect(()=>{
   alive.current=true
   if(mode==='read')read(initialPage)
   return ()=>{alive.current=false}
 },[])
 const act=op=>run(async()=>{
   setWorking(op);setError('')
   try{
    const r=await api(route(book,op),{...body,question:input.trim(),activity:result?.id,difficulty:level,choice})
    if(!alive.current)return
    if(r.record)onRecord(r.record)
    if(op==='grade')setGrade(r)
    else if(op==='reply'){setReply(r);setStudent(input);setInput('')}
    else{
     setResult(r);setGrade(null);setReply(null);select(-1)
     if(op==='guide')setInput('')
     if(op==='ask'||op==='search')setStudent(input)
     if(op==='ask'&&!r.insufficient)setInput('')
    }
   }catch(e){setError(e.message)}
   finally{setWorking(false)}
 })
 const askForm=(op,placeholder,label)=> <form className="bookForm" onSubmit={e=>{e.preventDefault();if(input.trim())act(op)}}>
  <textarea aria-label={placeholder} placeholder={placeholder} value={input} maxLength={320} onChange={e=>setInput(e.target.value)} disabled={busy}/>
  <div className="between"><small>{op==='search'?'仅在本机检索，不调用 AI':'仅发送相关片段和问题 · '+(data.provider||'未配置模型')}</small>
   <button className="primary" type="submit" disabled={busy||!input.trim()}>{op==='search'?<Search size={16}/>:<Send size={16}/>}{label}</button>
  </div>
 </form>
 const bad=result?.insufficient
 const page=result?.blocks?.[0]?.page,index=result?.pages?.indexOf(page)
 const active=busy||working
 return <div className="bookActivity">
 {canLink&&<div className="scopeToggle">
  <label className="inline"><input type="checkbox" checked={linked} disabled={active} onChange={e=>{setLinked(e.target.checked);setResult(null);setError('')}}/>联查项目资料</label>
  <small>{linked?'限本项目 · 同时检索匹配的配套内容':'仅检索当前资料'}</small>
 </div>}
 {mode==='read'&&result&&<>
  <div className="between readerHead"><PageLink book={book} page={page}/>
    <div><button aria-label="上一页" className="icon" disabled={active||index<=0} onClick={()=>read(result.pages[index-1])}><ChevronLeft size={17}/></button>
    <small>{index+1} / {result.pages.length}</small>
    <button aria-label="下一页" className="icon" disabled={active||index>=result.pages.length-1} onClick={()=>read(result.pages[index+1])}><ChevronRight size={17}/></button></div>
  </div>
  {book.ocr.includes(page)&&<small className="warn">本页通过 OCR 识别，符号和公式请与原页核对。</small>}
  {result.blocks.map(b=><article className="passageBlock" key={b.id}><div className="between"><b><MathText text={b.topic}/></b>
    <button className="link" disabled={active} onClick={()=>onTab('ask',('请解释 PDF 第 '+b.page+' 页「'+b.topic+'」的这段内容。'+b.text).slice(0,300))}><MessageCircleMore size={15}/>就这段提问</button></div>
    <p><MathText text={b.text.replace(/^【[^】]+】/,'')}/></p><Note block={b}/></article>)}
  <div className="between actionsBook"><small role="status">{result.record?'阅读位置已记录 · '+modes[data.mode]:error?'阅读位置未确认':'正在同步阅读位置到 MemoraX…'}</small><button className="primary" onClick={()=>onTab('guide')} disabled={active}>请老师提问 <ArrowRight size={16}/></button></div>
 </>}
 {mode==='ask'&&<>
   {askForm('ask',scope.chapter==='all'?(canLink&&linked?'例如，教材与习题详解分别如何解释这个概念？':'想在这本书里了解什么？也可以问“PDF 第 12 页第 3 题为什么这样做？”'):'对这节课有什么疑问？可注明 PDF 第几页、第几题。','提问')}
   {result&&!bad&&<><small>你的问题　<MathText text={student}/></small><p className="notice"><MathText text={result.text}/></p><Evidence book={book} items={result.sources} onOpen={onOpen}/></>}
   {bad&&<button className="link" disabled={active} onClick={()=>onTab('search',student)}>检查这个问题的检索结果 <ArrowRight size={15}/></button>}
 </>}
 {mode==='search'&&<>
   <Diagnostics book={book}/>
   {askForm('search','输入问题或“PDF 第 12 页第 3 题”，检查命中段落与检索范围','检查检索')}
   <Retrieval book={book} result={result} onOpen={onOpen} onTab={onTab} query={student}/>
 </>}
 {mode==='guide'&&<>
   <div className="between"><LessonTeacher role="practice">根据所选内容提问，回答不计入独立得分。</LessonTeacher><button className={result?'soft':'primary'} disabled={active} onClick={()=>act('guide')}>{result?'换个问题':'开始提问'}</button></div>
   {result&&!bad&&<><h3><MathText text={result.text}/></h3>
    {!reply?askForm('reply','说说你的想法，或者写下卡住的地方','提交想法'):
     <><small>你的回答　<MathText text={student}/></small><div className="notice"><MathText text={reply.text}/></div>
     <Evidence book={book} items={reply.sources} onOpen={onOpen}/><button className="primary" onClick={()=>onTab('quiz')}>接着练习 <ArrowRight size={16}/></button></>}
   </>}
 </>}
 {mode==='quiz'&&<>
   <div className="between"><label className="pick">难度 · {level}<ChevronDown size={14}/><select value={level} aria-label="教材练习难度" onChange={e=>setLevel(e.target.value)} disabled={active}>
    {['自动','基础','进阶','挑战'].map(n=><option key={n}>{n}</option>)}</select></label>
    <button className={result?'soft':'primary'} disabled={active} onClick={()=>act('quiz')}>{result?'出下一题':'开始出题'}<ArrowRight size={16}/></button>
   </div>
   {!result&&<p className="notice">优先复习到期薄弱点，再练还没做过的知识点。题目通过教材引文检查和二次审题后才会展示。</p>}
   {result&&!bad&&<><LessonTeacher role={grade?'grading':'practice'}><MathText text={result.topic}/> · 单选题</LessonTeacher><h3><MathText text={result.prompt}/></h3><div className="options long">
    {result.options.map((text,i)=><button key={i} className={'bookOption '+(grade?(i===grade.answer?'right':i===choice?'wrong':''):i===choice?'chosen':'')}
      aria-pressed={i===choice} disabled={active||!!grade} onClick={()=>select(i)}><span>{'ABCD'[i]}</span><b><MathText text={text}/></b>{grade?.answer===i&&<Check size={17}/>}</button>)}
    </div>
    {grade?<><div className={'feedback '+(grade.correct?'':'incorrect')}><b>{grade.correct?'回答正确':'正确选项为 '+'ABCD'[grade.answer]}</b>
     <p><MathText text={grade.explanation}/></p><small>{!grade.independent?'本题按辅助练习记录':grade.record.weakness?'复习重点 · '+grade.record.weakness+'　'+when(grade.record.daysUntil):'已记录独立作答'}</small></div>
     <Evidence book={book} items={grade.sources} onOpen={onOpen}/></>:<button className="primary" disabled={choice<0||active} onClick={()=>act('grade')}>{working==='grade'?'正在批改并同步…':'提交答案'}</button>}
   </>}
 </>}
 {bad&&<p className="notice"><MathText text={result.text}/></p>}
 {working&&working!=='grade'&&<p className="busyBook" role="status"><LoaderCircle size={18} className="spin"/>{mode==='read'?'正在读取教材…':mode==='search'?'正在检索向量索引…':'正在检索教材并核对原文…'}</p>}
 {error&&<p className="warn" role="alert">{error} {mode==='read'&&<button className="link" onClick={()=>read(page)}>重试</button>}</p>}
 </div>
}
function when(n){return n<=0?'现在复习':n===1?'明天复习':n+' 天后复习'}

function CatalogSearch({book,onOpen,disabled}){
 const [query,setQuery]=useState('')
 const details=useRef(null)
 const text=query.trim().toLowerCase()
 const page=Number(text.match(/^(?:第\s*)?(\d+)\s*页?$/)?.[1])
 const directoryPage=Number(Object.entries(book.pageAliases||{}).find(([,p])=>p===page)?.[0]??page)
 const matches=[]
 if(text)for(const c of book.chapters){
   if(!page&&c.title.toLowerCase().includes(text)){
     matches.push({chapter:c.id,title:c.title,range:pageRange(c)})
     continue
   }
   for(const s of c.sections){
     if(page?directoryPage>=s.from&&directoryPage<=s.to:s.title.toLowerCase().includes(text)){
       matches.push({chapter:c.id,section:s.id,page:page&&!book.empty.includes(page)&&!book.unavailable?.includes(page)?page:undefined,title:s.title,parent:c.title,range:pageRange(s)})
     }
   }
 }
 return <details className="catalogSearch" ref={details}>
   <summary><Search size={14}/>按标题或 PDF 页码找章节</summary>
   <input type="search" aria-label="查找章节或小节" placeholder="章节名、小节名或 PDF 页码" value={query} onChange={e=>setQuery(e.target.value)}/>
   {text&&<div className="catalogMatches">
    {!matches.length&&<small>未找到对应章节，请核对名称或 PDF 页码。</small>}
    {matches.map(m=><button key={m.section||m.chapter} disabled={disabled} onClick={()=>{
      onOpen(m);details.current.open=false;setQuery('')
    }}><b>{m.title}</b><small>{[m.parent,m.range].filter(Boolean).join(' · ')}</small></button>)}
   </div>}
 </details>
}


function BookActions({book}){
 return <div className="bookActions">
  <a href={'/api/'+route(book,'markdown')} download={book.title+'.md'}><FileText size={15}/>导出 Markdown</a>
  <a href={'/api/'+route(book,'pdf')} target="_blank" rel="noreferrer">原 PDF <ExternalLink size={14}/></a>
 </div>
}

function initialLocation(materials,records,project){
 const due=records.filter(r=>r.weakness&&Number.isInteger(r.daysUntil)&&r.daysUntil<=0).sort((a,b)=>a.due-b.due)
 if(due[0])return {...due[0],mode:'quiz'}
 const goal=project.goal
 if(goal){
  const last=records.find(r=>r.book===goal.book&&r.chapter===goal.chapter&&(!goal.section||goal.section===r.section)&&r.read)
  return {...goal,page:last?.page}
 }
 return records[0]?{...records[0],point:''}:{book:materials[0].id}
}

function Classroom({project,materials,records,onRecord,manage,setGoal,split}){
 const {busy,go,toast}=useApp()
 const [place,setPlace]=useState(()=>initialLocation(materials,records,project))
 const [linked,setLinked]=useState(true)
 const book=materials.find(b=>b.id===place.book)||materials[0]
 const all=!split&&place.chapter==='all'
 const chapter=all?null:book.chapters.find(c=>c.id===place.chapter)||book.chapters.find(c=>!c.cover)||book.chapters[0]
 const ch=chapter?.id||'all'
 const section=chapter&&(place.section===undefined?chapter.sections[0]:chapter.sections.find(s=>s.id===place.section))
 const point=section?.points.find(p=>p.id===place.point)?.id||''
 const current={book:book.id,chapter:ch,section:section?.id||''}
 const scope={...current,point}
 const {page,prompt,mode='read'}=place
 const {read,correct,attempts,weak}=summary(records)
 const select=(c,s='',p='',tab='read',pageNumber)=>setPlace({
  book:book.id,chapter:c,section:s,point:p,page:pageNumber,
  mode:c==='all'?(mode==='search'?'search':'ask'):tab
 })
 const onOpen=b=>setPlace({book:b.book||book.id,chapter:b.chapter,section:b.section,page:b.page})
 const onTab=(tab,text='')=>setPlace({...scope,mode:tab,prompt:text})
 const switchMaterial=id=>{
  if(id===book.id)return
  const target=materials.find(b=>b.id===id)
  if(all){setPlace({book:id,chapter:'all',mode});return}
  const selected=section?.points.find(p=>p.id===point)
  const match=matchingScope({chapter,section,point:selected},target)||
    (selected&&matchingScope({chapter,section},target))
  if(match){
   setPlace({book:id,...match})
   return
  }
  const recent=records.find(r=>r.book===id)
  toast(recent?'未找到唯一对应章节，已回到这份资料上次的学习位置':'未找到唯一对应章节，已打开这份资料的开头')
  setPlace({book:id,chapter:recent?.chapter,section:recent?.section,page:recent?.page})
 }
 const sidebar=<aside className="panel bookSidebar">
    <div className="materials">
     <div className="materialHeading"><h2><LibraryBig/>项目资料</h2><button className="textbtn" disabled={busy} onClick={manage}>管理</button></div>
     {materials.map(m=><button key={m.id} aria-pressed={book.id===m.id} onClick={()=>switchMaterial(m.id)} disabled={busy}>
      <small className={m.role}>{roles[m.role]}</small><span>{m.title}</span>
     </button>)}
    </div>
    <CatalogSearch key={book.id} book={book} onOpen={onOpen} disabled={busy}/>
    <select className={all?'wholeBook':''} aria-label="教材章节" title={chapter?.title||'全书检索'} value={ch} disabled={busy} onChange={e=>select(e.target.value)}>
      {!split&&<option value="all">全书检索</option>}
      {book.chapters.map(c=><option value={c.id} key={c.id}>{c.title} · {pageRange(c)}</option>)}
    </select>
    {!all&&<>
     <div className="bookSections" key={ch}>
      <button disabled={busy} aria-pressed={!section} onClick={()=>select(ch)}>整章学习 <small>{chapter.count} 段</small></button>
      {chapter.sections.map(s=><button key={s.id} disabled={busy} aria-pressed={s===section} onClick={()=>select(ch,s.id)}><span>{s.title}</span><small>{pageRange(s)}</small></button>)}
     </div>
     <select className="sectionPicker" aria-label="教材小节" disabled={busy} value={scope.section} onChange={e=>select(ch,e.target.value)}>
       <option value="">整章学习</option>{chapter.sections.map(s=><option key={s.id} value={s.id}>{s.title} · {pageRange(s)}</option>)}
     </select>
    </>}
    <BookActions book={book}/>
    <div className="between"><button className="link" disabled={busy} onClick={()=>onTab('search')}><Database size={15}/>{book.health.ready?'索引就绪':'索引不完整'} · {book.health.valid}/{book.count}</button>
      <small>{book.pages} 页 · {chapterCount(book)} 章</small></div>
  </aside>
 const stats=<section className="panel bookStats projectReview">
   <h2><ListChecks/>项目学习记录</h2>
   <small>已开始 {read} 节 · 独立答对 {correct} / {attempts} 题</small>
   {weak.map(r=><button disabled={busy} key={r.id} className="reviewEntry" onClick={()=>setPlace({...r,mode:'quiz'})}>
    <span className="grow"><b><MathText text={r.topic}/></b><small>{r.bookTitle} · {r.weakness}</small></span><span>{when(r.daysUntil)}</span>
   </button>)}
   {!weak.length&&<small>独立答错后，这里会按知识点安排复习。</small>}
   <button className="textbtn goToProject" disabled={busy} onClick={()=>go('memory')}>查看项目记忆 <ChevronRight size={14}/></button>
  </section>
 const goal=<GoalBar {...{project,materials,records,current,setGoal,open:onOpen}}/>
 if(split&&!all)return <Materials.Provider value={materials}>
  <ReaderDesk {...{project,materials,book,scope,chapter,section,place,select,setPlace,onRecord,switchMaterial,linked,setLinked,sidebar,stats,goal,Activity}}/>
 </Materials.Provider>
 return <Materials.Provider value={materials}>
 {goal}
 <div className="studyGrid">
  {sidebar}
  <section className="panel lesson">
   <div className="between">
    {all?<div className="grow"><h2>全书检索</h2><small>跨章节查找相关段落。选择具体章节后可阅读、请老师提问或做练习。</small></div>:
     <div className="grow"><small>{section?chapter.title:'本章所有小节'} · PDF {pageRange(section||chapter)}</small><h2>{section?.title||chapter.title}</h2></div>}
    {section&&<select aria-label="教材知识点" value={point} disabled={busy} onChange={e=>select(ch,section.id,e.target.value,mode)}>
     <option value="">本节全部知识点</option>{section.points.map(p=><option key={p.id} value={p.id}>{p.title} · {pageRange(p)}</option>)}
    </select>}
   </div>
   <div className="studyTabs">{(all?bookTabs:tabs).map(([id,name,Icon])=><button key={id} aria-pressed={mode===id} disabled={busy} onClick={()=>onTab(id)}><Icon size={16}/>{name}</button>)}</div>
   <Activity key={[book.id,ch,scope.section,point,mode,page].join('/')} {...{book,project,scope,linked,setLinked,mode,onTab,onOpen,onRecord,prompt,initialPage:page}}/>
  </section>
  {stats}
 </div>
 </Materials.Provider>
}

function ManageProject({project,materials,onBack,onClear,onRebuild}){
 const {data,busy}=useApp()
 const [confirm,setConfirm]=useState(false)
 return <section className="panel bookManage">
  <div className="between"><h2><LibraryBig/>管理项目</h2><button className="soft" disabled={busy} onClick={onBack}>返回学习</button></div>
  <small>教材和检索索引由本机书库共享，重建索引会更新这份教材在所有项目中的检索内容。</small>
  <div className="projectManageList">{materials.map(book=><article key={book.id}>
   <div className="between">
    <div className="grow"><span className={'sourceTag '+book.role}>{roles[book.role]}</span><b>{book.title}</b><small>{book.pages} 页 · {chapterCount(book)} 章 · {book.points} 个知识点</small></div>
    <div className="bookToolbar"><BookActions book={book}/>
     <button className="secondary" disabled={busy} onClick={()=>onRebuild(book)}><RefreshCw size={16}/>重建索引</button></div>
   </div>
   <Diagnostics book={book}/>
  </article>)}</div>
  {!confirm?<button className="danger" onClick={()=>setConfirm(true)} disabled={busy}><Trash2 size={16}/>清除我的学习记录</button>:
   <div className="warn">将清除当前档案在「{project.title}」中的学习目标、阅读进度、练习和复习记录，无法撤销。书库资料、其他项目和其他用户的记录都会保留。{data.mode==='cloud'?'云端记录仍需在 MemoraX 控制台核验删除。':''}
    <div className="between"><button disabled={busy} onClick={()=>setConfirm(false)}>取消</button><button disabled={busy} className="danger" onClick={()=>{setConfirm(false);onClear()}}>确认清除</button></div>
   </div>}
 </section>
}

export function Books(){
 const {data,busy,run,toast,bookUpdate}=useApp()
 const [view,setView]=useState(null),[job,setJob]=useState()
 const [split,toggleLayout]=useReadingLayout()
 const [builder,setBuilder]=useState(null),[manage,setManage]=useState(false),[failure,setFailure]=useState('')
 const [shelf,setShelf]=useState(false)
 const alive=useRef(true),started=useRef(false),current=useRef(null)
 const project=view?.projects.find(p=>p.active)
 const materials=materialsFor(view,project)
 const records=memberships(project,view?.progress||[])
 const loading=busy||job?.state==='running'
 async function onRecord(row,jobId){
   while(jobId&&alive.current&&current.current?.id===project.id){
     await wait(650)
     if(!alive.current||current.current?.id!==project.id)return
     const job=await api('jobs/'+jobId)
     if(job.status==='failed')throw Error(job.error)
     if(job.status==='completed'){row=job.record;break}
   }
   // A delayed cloud acknowledgement cannot cross a project or profile boundary.
   if(!row||!alive.current||current.current?.id!==project.id||!memberships(project,[row]).length)return
   const latest=current.current.records
   const old=latest.find(r=>r.id===row.id)
   if(old?.at>row.at)return old
   const next=memberships(project,[row,...latest.filter(r=>r.id!==row.id)])
   current.current.records=next
   setView(v=>({...v,progress:next}))
   const due=next.filter(r=>r.weakness&&Number.isInteger(r.daysUntil)&&r.daysUntil<=0).sort((a,b)=>a.due-b.due)
   bookUpdate({...(due[0]||next[0]),dueCount:due.length})
   return row
 }
 async function load(){
   const next=await api('books')
   if(!alive.current)return
   const active=next.projects.find(p=>p.active)
   current.current={id:active?.id,records:memberships(active,next.progress)}
   setView(next)
   bookUpdate(next.resume)
   if(next.job?.state==='running')await poll(next.job.id)
 }
 async function poll(id,{more=false,paired=false}={}){
   setJob({state:'running',phase:'准备导入',done:0,total:1})
   while(alive.current){
     const {job:state}=await api('books/import')
     if(!state||state.id!==id)throw Error('导入任务已更新，请刷新项目。')
     if(state.state==='failed')throw Error(state.error)
     if(state.state==='done'){
       if(more)return
       await load()
       if(alive.current){
         setJob(state)
         setBuilder(null)
         toast(paired?'导入完成，可在本机书库切换项目':state.duplicate?'已打开已有项目':'学习项目已就绪')
       }
       return
     }
     setJob(state)
     await wait(900)
   }
 }
 async function init(links=[]){
   setFailure('')
   try{
     if(!links.length)return await load()
     if(links.some(link=>!/^[a-f0-9]{64}$/i.test(link.token)))throw Error('无效的索引链接，请检查链接或直接导入 PDF。')
     // Each profile permits one import job at a time. Mount the reader only
     // after the last import so it won't record a visit to the other subject.
     for(const [i,{path,token}] of links.entries()){
       if(!alive.current)return
       setJob({state:'running',phase:'正在打开本地索引',done:0,total:1})
       const {jobId}=await api(path,{token:token.toLowerCase()})
       if(!alive.current)return
       await poll(jobId,{more:i+1<links.length,paired:links.length>1})
     }
   }catch(e){
     if(!alive.current)return
     setJob(null);setFailure(e.message)
     if(links.length)await load().catch(err=>setFailure(err.message))
   }
 }
 useEffect(()=>{
   alive.current=true
   if(!started.current){
     started.current=true
     const url=new URL(location.href)
     const links=[]
     for(const [param,path] of [['textbook','books/catalog'],['project','books/projects/catalog']]){
       if(url.searchParams.has(param))links.push({path,token:url.searchParams.get(param)})
     }
     if(links.length){
       url.searchParams.delete('project')
       url.searchParams.delete('textbook')
       history.replaceState(history.state,'',url)
     }
     init(links)
   }
   return()=>{alive.current=false}
 },[])
 function startImport(form,rebuild){
  run(async()=>{
    try{
     setManage(false);setFailure('')
     setJob({state:'running',phase:form?'上传项目资料到本机':rebuild?'准备重建索引':'准备示例教材',done:0,total:1})
     const info=form?await api('books/projects',form):
       await api(rebuild?route(rebuild,'rebuild'):'books/sample',rebuild?{project:project.id}:{})
     if(alive.current)await poll(info.jobId)
    }catch(e){if(alive.current){setJob(null);setFailure(e.message)}}
  })
 }
 const update=(target,action,body)=>run(async()=>{
   const result=await api(projectPath(target,action),body)
   if(!alive.current)return
   if(action!=='goal'){current.current=null;bookUpdate(null)}
   // Stay in management after clearing. Remounting the reader immediately
   // would count the opening page as a new visit.
   if(action==='activate')setManage(false)
   setFailure('')
   await load()
   if(action==='delete')toast(result.pending?'已清除我的学习记录，云端记录需在 MemoraX 控制台核验。':'已清除我的学习目标和记录，教材仍在本机书库中')
   if(action==='goal')toast(body.goal?'学习目标已保存':'已清除学习目标')
 })
 const create=files=>{setManage(false);setBuilder(files);setFailure('')}
 const onSample=()=>startImport()
 return <>
  <div className="head between projectHead">
   <div className="projectTitle">
    <h1>{builder?'学习项目':project?.title||'学习项目'}</h1>
    <p>{builder||!project?'一起导入教材、习题和答案，为每个项目单独记录进度。':materials.length+' 份资料 · '+(materials.length>1?'项目内联查 · ':'')+'学习记忆独立保存'}</p>
   </div>
   {view&&!builder&&project&&<div className="bookToolbar">
    <button className="switchProject" aria-haspopup="dialog" disabled={loading} title="切换学习项目"
     onClick={()=>{setShelf(true);run(load)}}>
     <LibraryBig size={16}/>本机书库<span>{view.projects.length}</span>
    </button>
    {!manage&&<LayoutSwitch {...{split,toggleLayout,loading}}/>}
    <button className="primary" disabled={loading} onClick={()=>create([])}><UploadCloud size={17}/>新建项目</button>
   </div>}
  </div>
  {shelf&&view&&<ProjectShelf view={view} disabled={loading} onClose={()=>setShelf(false)} onChoose={target=>{
   setShelf(false)
   if(target.active)setManage(false)
   else update(target,'activate',{})
  }}/>}
  {failure&&<div className="warn" role="alert">{failure}　<button className="link" disabled={loading} onClick={()=>init()}>刷新项目</button></div>}
  {builder&&<div hidden={job?.state==='running'}><ProjectImport initial={builder} onSubmit={form=>startImport(form)} onSample={onSample} onCancel={()=>{setBuilder(null);setFailure('')}}/></div>}
  {job?.state==='running'?<div className="panel importProgress" role="status"><h2><LoaderCircle className="spin"/>{job.phase}</h2>
    <div className="progress"><i style={{width:Math.round(job.done*100/job.total)+'%'}}/></div>
    <small>{job.done} / {job.total}　解析与向量计算在本机完成。扫描页需要更多时间。</small></div>:
   !view?!failure&&<div className="panel blank"><LoaderCircle className="spin"/>读取学习项目…</div>:
   builder?null:
   !project?<section className="panel bookIntro" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(!loading)create([...e.dataTransfer.files])}}>
    <div className="introBook"><LibraryBig size={38}/></div>
    <h2>从一本主教材开始</h2><p>把教材和配套资料一起拖到这里。<br/>导入后，选择章节或小节设为目标，阅读、提问并练习。</p>
    <div className="bookToolbar"><button disabled={loading} className="primary" onClick={()=>create([])}><UploadCloud size={18}/>新建项目</button>
      <button className="secondary" disabled={loading} onClick={onSample}><BookOpen size={17}/>使用示例教材</button></div>
    <small>支持文字和扫描 PDF · 可导出 Markdown</small>
   </section>:
   manage?<ManageProject key={project.id} {...{project,materials}} onBack={()=>setManage(false)} onClear={()=>update(project,'delete',{})} onRebuild={b=>startImport(null,b)}/>:
   <Classroom key={project.id} {...{project,materials,records,onRecord,split}} setGoal={goal=>update(project,'goal',{goal})} manage={()=>setManage(true)}/> }
  <div className="bookFoot"><small>教材保存在本机共享书库。{data.mode==='temporary'?'临时档案的学习记录仅在本次会话保留。':data.mode==='cloud'?'本档案的进度和薄弱点按项目同步至 MemoraX。':'本档案的学习记录按项目独立保存。'}{data.model?'仅在请求教学时向 '+data.provider+' 发送相关片段和本次问题。':'未配置模型，可先阅读或检查检索。'}</small></div>
 </>
}
