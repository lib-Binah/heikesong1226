import React,{useEffect,useState,useRef} from 'react'
import {ArrowUp,ArrowUpRight,BookOpen,CornerDownRight,Lightbulb,LoaderCircle,MessageCirclePlus,Quote,ScanText,Search,X} from 'lucide-react'
import {api,RoleIcon,useApp} from '../core'
import {MathText} from './MathText'
import {roles} from './Projects'

function Sources({blocks,onOpen,disabled}){
 const unique=[...new Map(blocks.map(b=>[b.book+'/'+b.page,b])).values()]
 return <div className="chatRefs">
  {unique.map(b=><button key={b.book+'/'+b.page} disabled={disabled} title={(b.bookTitle||'')+' · '+b.topic+'\n'+(b.quote||'')}
   className={b.role} onClick={()=>onOpen(b)}><BookOpen size={13}/>{roles[b.role]||'教材'} · 第 {b.page} 页<ArrowUpRight size={13}/></button>)}
  <details><summary>查看引文</summary>
   {blocks.map((b,i)=><div key={i}><strong>{b.bookTitle} · 第 {b.page} 页</strong>
    <p><MathText text={b.quote||b.text}/></p>
    {b.note&&<small>{b.note}</small>}</div>)}
  </details>
 </div>
}
const suggestions=[
 [ScanText,'概括本页','这一页讲了哪些核心概念？请按教材顺序简要说明。'],
 [Lightbulb,'讲解推导','请逐步解释这一页的推导，说明每一步的依据。'],
 [Search,'找出易错点','根据这一页的内容，哪些条件容易忽略？请指出原文依据。']
]
export function ReaderChat({book,project,linked,identity,mode,prefill,onRecord,tab,page,scope,onOpen,title,ready}){
 const {data,run,busy}=useApp()
 const [messages,setMessages]=useState([]),[input,setInput]=useState(''),[selection,setSelection]=useState(null)
 const [sending,setSending]=useState(false),[error,setError]=useState('')
 const field=useRef(null),feed=useRef(null),seq=useRef(0)
 const anchor=[project.id,book.id,scope.chapter,scope.section,scope.point,linked,page].join('/')
 const excerpt=selection?.anchor===anchor?selection.excerpt:''
 const last=messages.at(-1)
 const followUp=last?.anchor===anchor&&!excerpt&&!last.insufficient&&Date.now()-last.at<1200000?last.id:undefined
 const focus=()=>requestAnimationFrame(()=>field.current?.focus())
 useEffect(()=>{
   setSelection(null);setError('')
 },[anchor])
 useEffect(()=>{
   if(!prefill||prefill.identity!==identity)return
   if(prefill.excerpt)setSelection({anchor,excerpt:prefill.excerpt})
   else setSelection(null)
   if(prefill.text)setInput(prefill.text)
   focus()
 },[prefill])
 useEffect(()=>{
   if(!feed.current||mode!=='ask')return
   if(sending||!last)feed.current.scrollTop=feed.current.scrollHeight
   else{
    const node=feed.current.querySelector('.chatPair:last-of-type')
    if(node)feed.current.scrollTop=node.offsetTop-10
   }
 },[messages,sending,mode])
 function clear(){
  setMessages([]);setError('');setInput('');setSelection(null);focus()
 }
 const submit=e=>{
   e.preventDefault()
   const question=input.trim()
   if(!question||busy||sending||!ready)return
   run(async()=>{
    setSending(true);setError('')
    try{
      const result=await api('books/'+book.id+'/ask',{...scope,project:project.id,question,readingPage:page,
        ...(linked?{linked:true}:{}),...(excerpt?{excerpt}:followUp?{followUp}:{})})
      if(result.record)onRecord(result.record)
      const pair={key:++seq.current,anchor,question,excerpt,at:Date.now(),location:roles[book.role]+' · 第 '+page+' 页',
       id:result.id,insufficient:result.insufficient,text:result.text,sources:result.sources||[]}
      setMessages(old=>[...old.slice(-29),pair]);setInput('');setSelection(null)
    }catch(err){setError(err.message)}
    finally{setSending(false)}
   })
 }
 return <div className="dockChat" hidden={mode!=='ask'}>
   <div className="chatFeed" ref={feed} aria-label="教材问答记录" aria-live="polite">
    {messages.length===0&&!sending?<div className="chatIntro">
     <RoleIcon role="math"/>
     <h2>一起读懂{scope.chapter==='all'?'这本书':scope.section?'这一节':'这一章'}</h2>
     <p>正在阅读 <b>{title}</b>。可以直接问我，也可以在文字视图中引用一段教材。</p>
     <div className="starterList">
      {suggestions.map(([Icon,label,text])=><button key={label} disabled={busy} onClick={()=>{setInput(text);focus()}}><Icon size={17}/>{label}<ArrowUpRight size={15}/></button>)}
     </div>
    </div>:messages.map((m,i)=><article className="chatPair" key={m.key}>
      {m.anchor!==messages[i-1]?.anchor&&<small className="chatLocation">{m.location}</small>}
      <div className="chatUser">{m.excerpt&&<blockquote>{m.excerpt}</blockquote>}<MathText text={m.question}/></div>
      <div className="chatAnswer"><RoleIcon role="math"/><div className="grow">
       <p><MathText text={m.text}/></p>
       {m.sources.length>0&&<Sources blocks={m.sources} onOpen={onOpen} disabled={busy}/>}
       {m.insufficient&&<button className="link" disabled={busy} onClick={()=>tab('search',m.question)}>检查检索范围 <ArrowUpRight size={14}/></button>}
      </div></div>
    </article>)}
    {sending&&<><div className="chatUser">{input}</div><div className="answering" role="status"><LoaderCircle size={16} className="spin"/>正在查阅教材并核对引文…</div></>}
   </div>
   <div className="chatBottom">
    {error&&<p className="warn" role="alert">{error}</p>}
    <form className="composer" onSubmit={submit}>
     {excerpt&&<div className="selectedExcerpt"><Quote size={15}/><span>{excerpt}</span><button type="button" aria-label="移除引用" disabled={busy} onClick={()=>setSelection(null)}><X size={14}/></button></div>}
     <div className="composerHead"><span><BookOpen size={14}/>{roles[book.role]}{page?' · 第 '+page+' 页':''}</span>
      {followUp&&<small><CornerDownRight size={12}/>可追问</small>}
      {(messages.length>0||input||excerpt)&&<button type="button" title="清空本次问答" disabled={busy} onClick={clear}><MessageCirclePlus size={15}/>新对话</button>}
     </div>
     <textarea ref={field} rows={3} aria-label="向 AI 助教提问" placeholder={excerpt?'这段内容哪里不明白？':followUp?'继续追问，或提出新问题…':'输入问题，例如“这一步为什么成立？”'}
       value={input} onChange={e=>setInput(e.target.value)} disabled={sending} maxLength={320}
       onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&e.keyCode!==229){e.preventDefault();submit(e)}}}/>
     <div className="composerFoot"><small title="提问时发送相关教材片段和问题。追问会附上同一范围内最近两轮对话。">{data.provider||'尚未启用 AI'}</small>
      <small>{input.length>250?input.length+'/320':'Shift + Enter 换行'}</small>
      <button className="sendChat" aria-label="提问" title="发送问题" disabled={!ready||!input.trim()||busy||sending}><ArrowUp size={20}/></button>
     </div>
    </form>
    <small className="chatFinePrint">{book.ocr.includes(page)?'扫描识别可能有误，公式请核对原页。':'回答附教材出处，点击页码可回到原文。'}</small>
   </div>
 </div>
}
