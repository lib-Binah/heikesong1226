import React,{createContext,useContext,useEffect,useRef} from 'react'
import {X,ChevronRight,BookOpen,ChartNoAxesCombined,UsersRound,Brain,Leaf,LibraryBig} from 'lucide-react'

export const Ctx=createContext()
export const useApp=()=>useContext(Ctx)
export const nav=[['books','学习项目',LibraryBig],['today','独立练习',BookOpen],['growth','成长档案',ChartNoAxesCombined],['teachers','教师团队',UsersRound],['memory','学习记忆',Brain]]
export const skills={power:'幂函数求导',tangent:'切线斜率',vocab:'语境词义',reading:'短文主旨'}
export const teachers={
 math:['数学老师','分析解题步骤，找出容易出错的地方','0% 0%'],
 english:['英语老师','讲解语境词义和阅读主旨','50% 0%'],
 practice:['出题老师','根据掌握程度选择下一题','100% 0%'],
 grading:['批改老师','核对答案，讲解评分依据','0% 100%'],
 planning:['学习规划师','把学习目标拆成今天的任务','50% 100%'],
 memory:['记忆管理师','说明哪些证据影响了学习建议','100% 100%']
}
export const isMath=s=>['power','tangent'].includes(s)
export const pct=s=>s==null?'—':Math.round(s*1000)/10+'%'
export const date=t=>new Date(t).toLocaleDateString('zh-CN',{month:'long',day:'numeric',timeZone:'Asia/Shanghai'})
export const modes={local:'本地学习',cloud:'MemoraX 云端',temporary:'仅本次使用'}
const profileHeader='X-LearnMind-Profile'
let profileTag
export const profileHeaders=()=>profileTag?{[profileHeader]:profileTag}:{}
export async function api(route,body,method=body?'POST':'GET',key){
 const previous=profileTag
 const form=body instanceof FormData
 const headers={...profileHeaders(),...(!form&&{'Content-Type':'application/json'}),...(key&&{'Idempotency-Key':key})}
 const res=await fetch('/api/'+route,{method,headers,body:form?body:body?JSON.stringify(body):undefined,
   signal:form?undefined:AbortSignal.timeout(150000)})
 const value=await res.json()
 if(previous!==profileTag)throw new Error('已切换学习档案，原请求已失效。')
 if(res.headers.has('X-LearnMind-Profile-Changed'))window.dispatchEvent(new Event('learnmind:profile-changed'))
 if(!res.ok)throw new Error(value.error||'操作没有完成，请重试')
 if(!profileTag||route==='sessions'||route==='resume')profileTag=res.headers.get(profileHeader)
 return value
}
export function Modal({title,children,wide=false,className=''}){
 const {close,busy,alert}=useApp(), ref=useRef(null)
 useEffect(()=>{const d=ref.current;d.showModal();return ()=>d.close()},[])
 return <dialog ref={ref} aria-label={title} onCancel={e=>{e.preventDefault();if(!busy)close()}} className={wide?'wide':className} onClick={e=>{if(e.target===ref.current&&!busy)close()}}>
  <section className="dialogInner"><header className="between"><h2>{title}</h2><button aria-label="关闭" className="icon" disabled={busy} onClick={close}><X size={21}/></button></header>{children}{alert&&<p role="alert" className="warn">{alert}</p>}</section>
 </dialog>
}
export function RoleIcon({role}){
 return <span className="roleIcon" aria-hidden="true" style={{backgroundPosition:teachers[role][2]}}/>
}
export function Head({title,description,children}){return <div className="head between"><div><h1>{title}</h1><p>{description}</p></div>{children}</div>}
export function Blank({children}){return <div className="blank"><Leaf/><p>{children}</p></div>}
export function SkillSelect({value,onChange,all=false}){
 return <select aria-label="选择知识点" value={value} onChange={e=>onChange(e.target.value)}>{all&&<option value="">全部知识点</option>}{Object.entries(skills).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
}
export function Evidence({row}){
 const {open}=useApp()
 return <button className="evidence" onClick={()=>open('record',row.id)}>
  <span className={'resultDot '+(row.correct?'':'orange')}>{row.correct?'✓':'×'}</span>
  <span className="grow"><b>{skills[row.skill]}{row.formula?' · '+row.formula:''}</b><small>{date(row.at)} · {row.seed?'预置样例':'实际作答'} · {row.excluded|| (row.hinted?'已看提示':row.disabled?'已停用':row.review?'待复核':'独立作答')}</small></span>
  <span className="weight">{row.counted?'权重 '+row.weight:'未计入'}</span><ChevronRight size={16}/>
 </button>
}
export function Status({profile:p}){return <span className={'status '+(p.status==='已掌握'?'green':'')}>{p.status}</span>}
export function ReviewEntry({review}) {
 const {practice,busy}=useApp()
 const {skill,weakness,daysUntil,dueAt}=review
 const when=daysUntil<=0?'现在复习':daysUntil===1?'明天复习':date(dueAt)+'复习'
 return <button disabled={busy} className={'reviewEntry '+(daysUntil<=0?'due':'')}
   title={daysUntil<=0?'开始到期复习':'提前练习'}
   onClick={()=>practice(skill,false,{difficulty:'auto',direct:true,focus:weakness})}>
   <span className="grow"><b>{skills[skill]}</b><small>{weakness}</small></span>
   <span>{when}</span><ChevronRight size={15}/>
 </button>
}
