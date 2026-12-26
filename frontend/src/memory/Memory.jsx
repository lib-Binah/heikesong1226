import React,{useState} from 'react'
import {ArrowRight,Brain,Trash2,Check,Clock3,ArrowUpRight,ChevronRight,SquareRadical,Languages,Search} from 'lucide-react'
import {api,useApp,Head,Modal,Status,SkillSelect,skills,pct,date,Evidence,Blank,isMath,modes,ReviewEntry} from '../core'

export function Growth(){
 const {data,open,practice}=useApp()
 return <><Head title="成长档案" description="从每一次独立作答，看见自己学会了什么。"><button className="secondary" onClick={()=>open('compare')}>记忆对照实验 <ArrowUpRight size={16}/></button></Head>
 <section className="grid2">{Object.values(data.profiles).map(p=><article className="panel skillcard" key={p.skill}>
  <div className="between"><h2>{isMath(p.skill)?<SquareRadical/>:<Languages/>}{p.label}</h2><Status profile={p}/></div>
  <div className="metrics">{[[pct(p.score),'加权正确率'],[p.recentCorrect,'近 7 天独立答对'],[p.count,'计分题数']].map(([v,label])=><div key={label}><strong>{v}</strong><small>{label}</small></div>)}</div>
  <p>{p.reason}</p>
  {p.reviewPlans.map(r=><ReviewEntry key={r.weakness} review={r}/>)}
  <div className="between"><button className="textbtn" onClick={()=>open('reason',p.skill)}>查看依据 <ChevronRight size={16}/></button><button className="soft" onClick={()=>practice(p.skill,true,{direct:true})}>{p.count?'再测一次':'开始练习'} <ArrowRight size={15}/></button></div>
 </article>)}</section></>
}
export function Reason({value}){
 const {data,go,open}=useApp(),p=data.profiles[value]
 return <Modal title={p.label+' · 推荐依据'}>
   <div className="notice"><Status profile={p}/> {p.reason}</div>
   {p.reviewPlan&&<>{p.reviewPlans.map(r=><ReviewEntry key={r.weakness} review={r}/>)}<small>每个错因分别按 1、3、7、14 天安排复习，日期以北京时间为准。</small></>}
   <div className="between"><h3>加权正确率</h3><b>{pct(p.score)}</b></div>
   <p className="explain">最近 7 天每题权重 1，7 至 29 天前为 0.5，30 至 89 天前为 0.25。只计算最近 8 道有效独立作答。{p.count?'本次为 '+p.correctWeight+' ÷ '+p.totalWeight+'。':''}</p>
   <p className="explain">达到 80%，并在一周内跨两天独立答对至少三题（包括变式），新的正确作答才能触发「已掌握」。</p>
   <h3>相关作答 · {p.details.length} 条</h3>
   {p.details.map(r=><Evidence key={r.id} row={r}/>)}{!p.details.length&&<p>还没有作答记录，先从一道诊断题开始。</p>}
   <div className="between below"><small>教师共享画像 v{data.version}</small><button className="textbtn" onClick={()=>go('memory')}>管理记忆 <ArrowRight size={16}/></button></div>
 </Modal>
}
export function Memories(){
 const {data,open}=useApp()
 const [filter,set]=useState(''),[text,query]=useState('')
 const normalize=s=>s.normalize('NFKC').replace(/[\s^]/g,'').replace(/−/g,'-').toLowerCase()
 const list=Object.values(data.profiles).flatMap(p=>p.details).filter(r=>(!filter||filter===r.skill)&&normalize([skills[r.skill],r.error,r.prompt,r.formula].join(' ')).includes(normalize(text))).sort((a,b)=>b.at-a.at)
 return <><Head title="学习记忆" description="查看老师引用的作答，随时更正或停止引用。"><button className="secondary" onClick={()=>open('accounts')}>{modes[data.mode]}<ChevronRight size={16}/></button></Head>
 <section className="panel library"><div className="between filters">
  <div className="inputIcon"><Search size={17}/><input placeholder="搜知识点、题目或错因" aria-label="搜索记忆" value={text} onChange={e=>query(e.target.value)}/></div>
  <SkillSelect value={filter} onChange={set} all/>
 </div>
 <div className="between memHeader"><b>作答记录 · {list.length}</b><small>按作答时间倒序</small></div>
 {list.map(r=><Evidence row={r} key={r.id}/>)}{!list.length&&<Blank>暂时没有符合条件的记录。</Blank>}</section></>
}
export function Record({value}){
 const {data,change,busy,toast,run,refresh,resetView,practice,open}=useApp()
 const [editResult,mark]=useState(null)
 const [confirm,set]=useState(false),row=Object.values(data.profiles).flatMap(p=>p.details).find(r=>r.id===value)
 if(!row)return <Modal title="作答记录"><p>这条记录已不可用。</p></Modal>
 const profile=data.profiles[row.skill]
 async function edit(field,undo=false){
   await run(async()=>{
     await api('memories/'+value,{[field]:!row[field]},'PATCH')
     const update=await refresh()
     resetView()
     mark({field:undo?null:field,previous:profile.status,current:update.profiles[row.skill].status,undo})
   })
 }
 async function remove(){const r=await change('deletion-requests',{id:value},'POST','',true);if(r)toast(r.pending?'已停止引用。需在 MemoraX 控制台核验删除。':'这条记录已删除，建议已重新计算。')}
 return <Modal title={skills[row.skill]+' · 作答详情'}>
 <small>{date(row.at)} · 批改老师 · {row.seed?'预置样例':'实际作答'}{row.difficulty?' · '+row.difficulty:''}{row.source==='ai'?' · '+(row.provider||'AI')+' 出题':''}</small>
 <div className="notice"><b>{row.prompt}{row.formula&&!row.prompt.includes(row.formula)?' '+row.formula:''}</b>{row.passage&&<p>{row.passage}</p>}<p>{row.correct?'回答正确':'回答有误'} · 选择了 {'ABCD'[row.choice]}{row.error?' · '+row.error:''}{row.correct===false&&Number.isInteger(row.answer)?' · 正确答案 '+'ABCD'[row.answer]:''}</p>{row.counted?'已计入判断，权重 '+row.weight:'未计入判断 · '+row.excluded}</div>
 {row.options&&<details className="solution"><summary>查看原选项和解析</summary>
   {row.options.map((v,i)=><p key={i}><b>{'ABCD'[i]}　</b>{v}{i===row.choice?'（你的选择）':''}{i===row.answer?' ✓':''}</p>)}
   {row.evidence&&<p>原文依据　{row.evidence}</p>}<p>{row.explanation}</p>
 </details>}
 {editResult&&<section className="updated" role="status">
 <b>{editResult.undo?'已撤销更改':'已更新记录'} · {editResult.previous===editResult.current?editResult.current:editResult.previous+' → '+editResult.current}</b>
 <p>{profile.reason}</p>
 <div className="between">{editResult.field&&<button className="textbtn" disabled={busy} onClick={()=>edit(editResult.field,true)}>撤销更改</button>}<button className="soft" disabled={busy} onClick={()=>practice(row.skill)}>继续练习 <ArrowRight size={15}/></button></div>
 </section>}
 <div className="revision"><b>这条记录如何影响推荐？</b><p>{row.counted&&row.correct&&row.variant&&profile.status==='已掌握'?'结合其他作答，你在不同日期独立答对了 '+profile.recentCorrect+' 道题，包括这道变式。'+(row.skill==='power'?'接下来改练切线斜率。':'可以进入应用练习。'):row.counted?profile.reason:'这道题不参与能力判断，建议来自其余的有效作答。'}</p>
 <button className="textbtn" onClick={()=>open('reason',row.skill)}>查看全部依据 <ChevronRight size={14}/></button></div>
 {!confirm?<div className="stack">
 {['hinted','review','disabled'].map((key,i)=><button disabled={busy} className="secondary" key={key} onClick={()=>edit(key)}>{[row.hinted?'更正为独立作答':'更正为看过提示',row.review?'结束复核':'申请复核判分',row.disabled?'恢复引用':'停止引用'][i]}</button>)}
 <button className="danger" onClick={()=>set(true)}><Trash2 size={16}/>删除这条记录</button>
 </div>:<><p className="warn">确认删除这条记录？将移除相关引用，并重算画像和计划。{data.mode==='cloud'?'云端原件需在 MemoraX 控制台另行删除和核验。':'删除后无法撤销。'}</p><div className="between"><button className="secondary" onClick={()=>set(false)}>取消</button><button className="danger" disabled={busy} onClick={remove}>确认删除</button></div></>}
 </Modal>
}
