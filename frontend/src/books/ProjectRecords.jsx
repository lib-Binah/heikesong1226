import React,{useEffect,useState} from 'react'
import {ArrowRight,BookOpen,Brain,LibraryBig,Search} from 'lucide-react'
import {api,Blank,date,Head,useApp} from '../core'
import {goalInfo,materialsFor,memberships,roles,summary} from './Projects'

function MaterialProgress({book,records}){
 const {read,attempts,correct,weak}=summary(records)
 const count=book.chapters.reduce((total,c)=>total+c.sections.length,0)
 const progress=count?Math.min(100,100*read/count):0
 return <article className="panel skillcard projectGrowth">
  <small>{roles[book.role]}</small>
  <h2><BookOpen/>{book.title}</h2>
  <div className="metrics">
   <div><strong>{read} / {count}</strong><small>已开始的小节</small></div>
   <div><strong>{correct} / {attempts}</strong><small>独立答对</small></div>
   <div><strong>{weak.length}</strong><small>待巩固知识点</small></div>
  </div>
  <div className="progress" role="progressbar" aria-label={book.title+' 已开始的小节'} aria-valuemin={0} aria-valuemax={count} aria-valuenow={read}><i style={{width:progress+'%'}}/></div>
  <p>{records.length?'最近学到 '+records[0].sectionTitle+' · PDF 第 '+records[0].page+' 页':'尚未开始学习这份资料。'}</p>
 </article>
}

function RecordList({records,materials}){
 const [query,setQuery]=useState(''),[book,setBook]=useState('')
 const list=records.filter(r=>(!book||r.book===book)&&[r.topic,r.sectionTitle,r.weakness].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
 return <section className="panel library">
  <div className="between filters">
   <div className="inputIcon"><Search size={17}/><input aria-label="搜索项目记忆" placeholder="搜索小节、知识点或错因" value={query} onChange={e=>setQuery(e.target.value)}/></div>
   {materials.length>1&&<select aria-label="按资料筛选" value={book} onChange={e=>setBook(e.target.value)}>
    <option value="">全部项目资料</option>
    {materials.map(m=><option key={m.id} value={m.id}>{roles[m.role]} · {m.title}</option>)}
   </select>}
  </div>
  <div className="between memHeader"><b>知识点记录 · {list.length}</b><small>按最近学习时间排序</small></div>
  {list.map(r=>{
   const m=materials.find(m=>m.id===r.book)
   return <article className="projectEntry" key={r.id}>
    <div className="grow">
     <small><span className={'sourceTag '+m.role}>{roles[m.role]}</span>{m.title} · {r.sectionTitle} · 第 {r.page} 页</small>
     <h3>{r.topic}</h3>
     <small>{date(r.at)}{r.read?' · 已阅读':''}{r.guides?' · 老师提问 '+r.guides+' 次':''} · 独立答对 {r.correct||0} / {r.attempts||0} 题</small>
    </div>
    {r.weakness&&<span className="projectWeak">{r.weakness} · {r.daysUntil<=0?'已到复习时间':r.daysUntil+' 天后复习'}</span>}
   </article>
  })}
  {!list.length&&<Blank>{records.length?'暂时没有符合条件的记录。':'进入项目阅读或练习后，记录会显示在这里。'}</Blank>}
 </section>
}

export function ProjectRecords({memory=false,children}){
 const {go}=useApp()
 const [legacy,setLegacy]=useState(false)
 const [view,setView]=useState(null),[failure,setFailure]=useState('')
 useEffect(()=>{
  let active=true
  api('books').then(r=>{if(active)setView(r)}).catch(e=>{if(active)setFailure(e.message)})
  return ()=>{active=false}
 },[])
 const project=view?.projects.find(p=>p.active)
 const records=memberships(project,view?.progress||[])
 const materials=materialsFor(view,project)
 const goal=project&&goalInfo(project,materials,records)
 const title=memory?'学习记忆':'成长档案'
 return <>
  <div className="projectRecordMode" role="group" aria-label="记录范围">
   <button aria-pressed={!legacy} onClick={()=>setLegacy(false)}><LibraryBig size={16}/>当前项目</button>
   <button aria-pressed={legacy} onClick={()=>setLegacy(true)}><Brain size={16}/>独立练习</button>
  </div>
  {legacy?children:<>
   <Head title={title} description={project?'仅显示「'+project.title+'」的学习记录。':'以教材项目为单位查看学习记录。'}>
    <button className="secondary" onClick={()=>go('books')}>{project?'返回学习项目':'新建学习项目'}<ArrowRight size={16}/></button>
   </Head>
   {failure?<p className="warn" role="alert">{failure}</p>:!view?<Blank>读取学习项目…</Blank>:!project?<section className="panel"><Blank>还没有学习项目。先导入主教材和配套资料吧。</Blank></section>:
    memory?<RecordList {...{records,materials}}/>:<>
     {goal&&<div className="panel projectObjective"><b>学习目标　{goal.chapter.title} {goal.section?.title}</b><small>已开始 {goal.stats.read} / {goal.total} 节 · 待巩固 {goal.stats.weak.length} 项</small></div>}
     <section className="grid2">{materials.map(book=><MaterialProgress key={book.id} book={book} records={records.filter(r=>r.book===book.id)}/>)}</section>
    </>}
  </>}
 </>
}
