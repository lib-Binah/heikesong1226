import React,{useEffect,useState,useRef} from 'react'
import {createRoot} from 'react-dom/client'
import {ChevronDown,FlaskConical,Settings2,ArrowLeftRight,LoaderCircle,X,CheckCircle2,ShieldCheck,Image} from 'lucide-react'
import {Ctx,api,nav,modes} from './core'
import {Today,Hint,Time,QuestionInfo} from './practice/Today'
import {Growth,Memories,Record,Reason} from './memory/Memory'
import {Team,Chat,Compare,Settings,Accounts} from './teachers/Team'
import {Scene} from './Appearance'
import './styles.css'
import {Books} from './books/Books'
import {ProjectRecords} from './books/ProjectRecords'

const views={today:Today,books:Books,growth:()=><ProjectRecords><Growth/></ProjectRecords>,memory:()=><ProjectRecords memory><Memories/></ProjectRecords>,teachers:Team}
const dialogs={record:Record,reason:Reason,chat:Chat,compare:Compare,settings:Settings,accounts:Accounts,hint:Hint,time:Time,questionInfo:QuestionInfo}
const route=()=>Object.hasOwn(views,location.hash.slice(1))?location.hash.slice(1):'books'
function App(){
 const [page,setPage]=useState(route),[data,setData]=useState(),[modal,setModal]=useState(null),[busy,setBusy]=useState(false),[alert,setAlert]=useState(''),[toast,setToast]=useState(''),[menu,setMenu]=useState(false)
 const drafts=useRef(new Map())
 const profiles=useRef(null)
 const [profileChanged,setProfileChanged]=useState(false)
 useEffect(()=>{
   const markStale=()=>{setModal(null);setProfileChanged(true)}
   window.addEventListener('learnmind:profile-changed',markStale)
   if(typeof BroadcastChannel!=='undefined'){
     profiles.current=new BroadcastChannel('learnmind:profiles')
     profiles.current.onmessage=markStale
   }
   return ()=>{window.removeEventListener('learnmind:profile-changed',markStale);profiles.current?.close()}
 },[])
 const [cycle,setCycle]=useState(0),[generating,setGenerating]=useState(false),lock=useRef(false),popup=useRef(null)
 function open(type,value){setMenu(false);setAlert('');setModal({type,value})}
 function close(){setModal(null);setMenu(false);setAlert('')}
 function go(to){close();location.hash=to;setPage(to);window.scrollTo(0,0)}
 // Loading the teacher list or a book should not generate an unrelated quiz.
 const refresh=async()=>{const fresh=await api(route()==='today'?'today':'overview');setData(fresh);return fresh}
 async function run(fn){
  if(lock.current)return
  setAlert('');setBusy(true);lock.current=true
  try{return await fn()}catch(e){setAlert(e.message==='Failed to fetch'?'连接中断，请检查学习服务后重试。':e.message);return null}
  finally{lock.current=false;setBusy(false)}
 }
 async function change(path,body,method='POST',message='',reset=false){
  return run(async()=>{
   const r=await api(path,body,method)
   if(path==='sessions'||path==='resume'){
    drafts.current.clear()
    setData(null)
    close()
    profiles.current?.postMessage('changed')
   }else if(path==='deletion-requests')drafts.current.clear()
   await refresh()
   close()
   if(reset)setCycle(x=>x+1)
   setToast(message)
   return r
  })
 }
 async function practice(skill,skip=false,options={}){
   if(lock.current)return
   setGenerating(true)
   try {
     if(await change('exercises',{skill,skip,...options},'POST','',true))go('today')
   } finally {setGenerating(false)}
 }
 useEffect(()=>{run(refresh);const hash=()=>{setPage(route());close()};const click=e=>{if(!popup.current?.contains(e.target))setMenu(false)};window.addEventListener('hashchange',hash);document.addEventListener('pointerdown',click);return()=>{window.removeEventListener('hashchange',hash);document.removeEventListener('pointerdown',click)}},[])
 useEffect(()=>{if(toast){const t=setTimeout(()=>setToast(''),3200);return()=>clearTimeout(t)}},[toast])
 useEffect(()=>{document.title=nav.find(n=>n[0]===page)[1]+' · LearnMind';window.scrollTo(0,0)},[page])
 const needsExercise=page==='today'&&data?.exerciseDeferred
 useEffect(()=>{if(needsExercise&&!busy&&!alert)run(refresh)},[needsExercise,busy,alert])
 const Page=views[page],Dialog=dialogs[modal?.type]
 const ctx={drafts:drafts.current,resetView:()=>setCycle(x=>x+1),page,go,data,open,close,busy,generating,change,run,practice,refresh,toast:setToast,alert,hideAlert:()=>setAlert(''),modal,
  bookUpdate:bookResume=>setData(old=>old&&({...old,bookResume}))}
 if(profileChanged)return <Ctx.Provider value={ctx}><Scene><main className="shell">
  <section className="panel blank" role="alert">
   <h2>请刷新学习档案</h2>
   <p>当前档案已切换或会话已过期。此标签页已暂停记录学习进度。</p>
   <button className="primary" onClick={()=>location.reload()}>刷新页面</button>
  </section>
 </main></Scene></Ctx.Provider>
 return <Ctx.Provider value={ctx}><Scene>
  <header className="top"><div className="shell topinner">
   <a className="brand" href="#books" onClick={()=>go('books')}><img src="/mark.svg" alt=""/>LearnMind</a>
   <nav aria-label="主导航" style={{'--index':nav.findIndex(([id])=>id===page)}}>{nav.map(([id,label,Icon])=><a key={id} href={'#'+id} aria-current={id===page?'page':undefined} className={page===id?'active':''} onClick={()=>{if(page===id)window.scrollTo(0,0)}}><Icon size={19}/>{label}</a>)}</nav>
   <div className="tools">{data?.mode==="temporary"&&<button className="soft" onClick={()=>open("accounts")}>临时练习</button>}
   <button className="icon" title="背景与外观" aria-label="背景与外观" onClick={()=>open('appearance')}><Image size={20}/></button>
   <div className="account" ref={popup} onKeyDown={e=>{if(e.key==='Escape'){setMenu(false);popup.current.querySelector('button').focus()}}}><button className="profileButton" aria-label={(data?.settings.name||'同学')+'的个人菜单'} aria-expanded={menu} onClick={()=>setMenu(!menu)}><span className="avatar">{Array.from(data?.settings.name||'小林').at(-1)}</span><span className="username">{data?.settings.name||'同学'}</span><ChevronDown size={15}/></button>
   {menu&&data&&<div className="panel menu">
     <small>{modes[data.mode]} · {data.provider||'规则讲解'}</small>
     <button onClick={()=>open('settings')}><Settings2/>学习设置</button>
     <button onClick={()=>open('appearance')}><Image/>背景与外观</button>
     <button onClick={()=>open('accounts')}><ArrowLeftRight/>切换学习模式</button>
     <button onClick={()=>open('compare')}><FlaskConical/>记忆对照实验</button>
     {data.hasResume&&<button onClick={async()=>{if(await change('resume',{},'POST','已恢复原来的学习记录',true))go('books')}}><ShieldCheck/>返回原档案</button>}
   </div>}</div></div>
  </div></header>
  <main className="shell">
   {data&&!needsExercise?<Page key={page+cycle}/>:<section className="blank panel">{busy?<><LoaderCircle className="spin"/><p>{page==='books'?'正在读取学习记录…':'正在读取学习记录并准备练习…'}</p></>:<button className="primary" onClick={()=>run(refresh)}>重新连接</button>}</section>}
   {data&&<footer><button onClick={()=>open('accounts')}><ShieldCheck size={15}/>{modes[data.mode]}{data.seeded&&page==='today'?' · 含预置样例':''}</button>{page==='books'?<button onClick={()=>go('memory')}><ShieldCheck size={15}/>项目记忆</button>:<button onClick={()=>open('compare')}><FlaskConical size={15}/>记忆对照实验</button>}</footer>}
  </main>
  {Dialog&&data&&<Dialog key={modal.type+(typeof modal.value==='string'?modal.value:'')} value={modal.value}/>}
  {busy&&<div className="loading" role="progressbar" aria-label="正在处理"/>}
  {(toast||alert)&&!modal&&<div role="status" className={'toast '+(alert?'error':'')}>{!alert&&<CheckCircle2 size={17}/>}{alert||toast}<button aria-label="关闭通知" onClick={()=>{setAlert('');setToast('')}}><X size={15}/></button></div>}
 </Scene></Ctx.Provider>
}
createRoot(document.getElementById('root')).render(<App/>)
