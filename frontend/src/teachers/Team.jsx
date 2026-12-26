import React,{useState} from 'react'
import {ChevronRight,Send,ArrowRight,LoaderCircle,ShieldCheck} from 'lucide-react'
import {useApp,api,Modal,Head,RoleIcon,teachers,SkillSelect,skills,modes,isMath} from '../core'

export function Team(){
 const {open}=useApp()
 return <><Head title="教师团队" description="规划师和记忆管理师可以回顾当前项目的进度。教材内容请在项目中提问，其他建议来自独立练习。"><a href="#books" className="secondary">进入学习项目</a></Head>
 <div className="grid3">{Object.entries(teachers).map(([id,[name,desc]])=><button className="panel roleCard" key={id} onClick={()=>open('chat',id)}><RoleIcon role={id}/><h2>{name}</h2><p>{desc}</p><span className="textbtn">向老师提问 <ArrowRight size={16}/></span></button>)}</div></>
}
export function Chat({value}){
 const {run,busy,data,open,go}=useApp()
 const role=typeof value==='string'?value:value.role
 const current=value.skill||data.exercise?.skill||data.skill
 const skill=role==='math'?(isMath(current)?current:'power'):role==='english'?(!isMath(current)?current:'vocab'):data.skill
 const [text,setText]=useState(''),[history,setHistory]=useState([]),reply=history.at(-1)
 const messages=React.useRef(null)
 React.useEffect(()=>{
   const list=messages.current
   if(list) list.scrollTop=list.scrollHeight
 },[reply])
 const ask=q=>run(async()=>{setText(q);const r=await api('teacher-questions',{role,question:q,skill});setHistory(prev=>[...prev,{...r,question:q}]);setText('')})
 const suggestions={math:skill==='tangent'?'怎么求切线斜率？':'这道题怎么求导？',english:'如何理解上下文？',grading:'之前哪里出错了？',planning:'今天的时间怎么安排？',practice:'下一题应该练什么？',memory:'为什么推荐这道题？'}
 return <Modal title={teachers[role][0]} className="chat">
 <div className="teacherNote"><RoleIcon role={role}/><div><b>{teachers[role][1]}</b><small>{reply?.bookAdvice?'教材学习记录 · '+modes[data.mode]:skills[skill]+' · 画像 v'+data.version+' · '+(data.provider?data.provider+' 讲解':'本地规则讲解')}</small></div></div>
 {reply&&<div className="messages" ref={messages} role="log" aria-label="师生对话">
   {history.map((turn,i)=><div key={i}><p>{turn.question}</p><div className="notice">{turn.answer}</div></div>)}
   {reply.bookAdvice&&<button className="textbtn" onClick={()=>go('books')}>查看教材学习记录 <ChevronRight size={15}/></button>}
   {reply.refs?.length>0&&<button className="textbtn" onClick={()=>open('reason',skill)}>参考了 {reply.refs.length} 条作答 <ChevronRight size={15}/></button>}
 </div>}
 <div className="chips">{[suggestions[role],'我的进步有哪些？',...(['planning','memory'].includes(role)&&data.bookResume?['教材该复习什么？']:[])].map(q=><button key={q} disabled={busy} onClick={()=>ask(q)}>{q}</button>)}</div>
 <form className="ask" onSubmit={e=>{e.preventDefault();if(text.trim())ask(text)}}><input aria-label="你的问题" placeholder="说说你想了解什么…" value={text} maxLength={500} readOnly={busy} onChange={e=>setText(e.target.value)}/><button className="primary" disabled={busy||!text.trim()} aria-label="发送问题">{busy?<LoaderCircle className="spin" size={17}/>:<Send size={17}/>}</button></form>
 </Modal>
}
export function Compare(){
 const {data,run,busy}=useApp(),[skill,set]=useState(data.skill),[answers,show]=useState()
 const compare=()=>run(async()=>show(await api('demo/comparisons',{skill})))
 return <Modal wide title="记忆对照实验">
 <p>同一个问题，分别让老师读取当前档案和空白记忆。两组都能批改当下这道题。</p>
 <div className="between"><SkillSelect value={skill} onChange={s=>{set(s);show(null)}}/><button className="primary" disabled={busy} onClick={compare}>{answers?'重新对照':'运行对照'} <ArrowRight size={16}/></button></div>
 <div className="notice">今天还要练{skills[skill]}吗？请给我下一题和 15 分钟的计划。</div>
 {answers&&<div className="grid2 comparison">{['withMemory','withoutMemory'].map((k,i)=>{const r=answers[k];return <div className="panel" key={k}><small>{i?'空实现':modes[data.mode]} · 引用 {r.refs.length} 条</small><h3>{r.status}</h3><p>{r.reason}</p><b>下一题</b><p>{r.question}</p><b>学习计划</b><p>{r.plan}</p></div>})}</div>}
 <p className="explain">{data.seeded?'含明确标记的预置样例。':''}{data.mode!=='cloud'?'当前使用本地数据，测试云端请在头像菜单切换学习模式。':'当前使用 MemoraX 检索的真实记录。'}</p>
 </Modal>
}
export function Settings(){
 const {data,busy,change,open}=useApp(),[fields,set]=useState(data.settings)
 return <Modal title="学习设置"><form onSubmit={e=>{e.preventDefault();change('preferences',fields,'PATCH','设置已保存',true)}}>
 <p>在学习项目中可以将指定章节或小节设为目标。</p>
 {Object.entries({name:'昵称',goal:'独立练习目标',minutes:'每日练习时间（分钟）'}).map(([k,label])=><label key={k}>{label}<input type={k==='minutes'?'number':'text'} min="1" max="240" maxLength={k==='name'?20:120} value={fields[k]} required onChange={e=>set({...fields,[k]:k==='minutes'&&e.target.value?Number(e.target.value):e.target.value})}/></label>)}
 <label>讲解偏好<select value={fields.style} onChange={e=>set({...fields,style:e.target.value})}><option>先提示</option><option>直接解析</option></select></label>
 <button type="button" className="textbtn" onClick={()=>open('accounts')}>{modes[data.mode]} · 切换模式 <ChevronRight size={16}/></button>
 <button disabled={busy} className="primary full">保存设置</button></form></Modal>
}
export function Accounts(){
 const {data,change,busy,go}=useApp(),[mode,set]=useState('local'),[seeded,seed]=useState(false),[apiKey,key]=useState('')
 const start=async m=>{if(await change('sessions',{mode:m,seeded:m==='temporary'?false:seeded,...(m==='cloud'&&apiKey.trim()?{apiKey:apiKey.trim()}:{})},'POST',m==='cloud'?'已连接 MemoraX 并确认云端记录':'已切换学习档案',true))go('books')}
 return <Modal title="切换学习模式">
 <p>当前为{modes[data.mode]}{data.seeded?'，含四道预置示例题':'，使用本次档案'}。开启新档案时，保留上一份非临时档案供本次返回。</p>
 {data.hasResume&&<button disabled={busy} className="secondary" onClick={()=>start('resume')}>返回原档案</button>}
 <div className="chips">{Object.entries(modes).map(([id,name])=><button key={id} disabled={busy} aria-pressed={mode===id} onClick={()=>set(id)}>{name}</button>)}</div>
 <p className="notice">{mode==='local'?'记录保存在本机。你可以从零开始，或载入小林的模拟学习历史。':mode==='temporary'?'只在本次会话使用作答，退出后不保留，也不会写入云端。':'将去标识化作答和学习设置写入 MemoraX。删除云端原件需在平台控制台核验。'}</p>
 {mode==='cloud'&&<>
   {data.cloudConfigured&&<p className="cloudPreset"><ShieldCheck size={19}/>服务端已配置密钥，可直接开始</p>}
   <label>{data.cloudConfigured?'使用其他临时密钥（可选）':'MemoraX API Key'}<input type="password" value={apiKey} disabled={busy} onChange={e=>key(e.target.value)} placeholder={data.cloudConfigured?'留空使用服务端密钥':'输入临时密钥'} autoComplete="off"/>
   <small>{apiKey.trim()||!data.cloudConfigured?'临时密钥只在当前会话有效。跨天恢复需配置服务端密钥。':'请保留本浏览器的 Cookie，便于下次恢复云端档案。'}</small>
   </label>
 </>}
 {data.model&&<small>已启用模型。各学习模式下，出题会发送知识点、难度、错因和用于查重的题目特征。</small>}
 {mode!=='temporary'&&<label className="inline"><input type="checkbox" checked={seeded} onChange={e=>seed(e.target.checked)}/>载入 4 道预置作答，体验学习进阶</label>}
 <button className="primary full" disabled={busy||(mode==='cloud'&&!data.cloudConfigured&&!apiKey.trim())} onClick={()=>start(mode)}>{busy?(mode==='cloud'?'正在写入并核对云端档案…':'正在准备档案…'):mode==='temporary'?'开始临时练习':seeded?'新建示例档案':'开始全新学习'}</button>
 </Modal>
}
