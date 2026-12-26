import React,{useState,useRef} from 'react'
import {Lightbulb,Shuffle,ArrowRight,Check,ChevronRight,CalendarDays,Clock3,SquareRadical,Languages,ChevronDown,LoaderCircle,MessageCircleMore,Sparkles,ChartNoAxesCombined,ListChecks,Info} from 'lucide-react'
import {useApp,api,skills,isMath,Modal,Blank,RoleIcon,teachers,ReviewEntry,SkillSelect,date} from '../core'

const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))

function Greeting({name}){
 const now=new Date()
 const local={timeZone:'Asia/Shanghai'}
 const hour=Number(now.toLocaleTimeString('en-GB',{...local,hour:'2-digit',hourCycle:'h23'}))
 const greeting=hour<6?'夜深了':hour<11?'早上好':hour<14?'中午好':hour<18?'下午好':'晚上好'
 return <section className="hero">
   <div className="date"><CalendarDays size={16}/>{now.toLocaleDateString('zh-CN',{...local,month:'long',day:'numeric'})}　{now.toLocaleDateString('zh-CN',{...local,weekday:'long'})}</div>
   <h1><span>{greeting}，{name}</span><img src={hour<6||hour>=18?'/moon.svg':'/sun.svg'} alt=""/></h1>
   <p>独立练习 · 本区的作答与计划单独记录，不计入教材项目。</p>
 </section>
}

function Plan(){
 const {data,open,change,busy}=useApp()
 const {tasks,minutes,completedToday}=data
 const done=tasks.filter(t=>t.done).length
 const finished=done===tasks.length, advanced=data.skill==='power'&&data.profiles.power.status==='已掌握'
 return <section className="panel plan">
   <div className="between"><h2><ListChecks/>今日计划</h2><button className="soft" onClick={()=>open('time')}><Clock3 size={15}/>{minutes} 分钟<ChevronDown size={14}/></button></div>
   <div className="between proglabel"><span>今日已答 <b>{completedToday}</b> 题</span><span>{advanced?'进阶任务':'计划完成'} <b>{done} / {tasks.length}</b></span></div>
   <div className="progress" role="progressbar" aria-label="今日计划" aria-valuemin={0} aria-valuemax={tasks.length} aria-valuenow={done}><i style={{width:(100*done/tasks.length||0)+'%'}}/></div>
   {tasks.map(t=><button key={t.id} disabled={busy} className={'task '+(t.done?'done':'')} role="checkbox" aria-checked={t.done} onClick={()=>change('tasks/'+encodeURIComponent(t.id),{done:!t.done},'PATCH',!t.done&&done+1===tasks.length?'今天的计划完成了！':'')}>
     <span className="check">{t.done&&<Check size={14}/>}</span><span className="grow">{t.title}</span><small>{t.minutes} 分钟</small>
   </button>)}
   {finished&&<small className="taskNote">今天的计划已完成，休息一下吧。</small>}
 </section>
}

function Guidance({question,feedback}){
 const {data,open}=useApp()
 const skill=question?.skill||data.skill, p=data.profiles[skill]
 const role=isMath(skill)?'math':'english'
 let advice=p.reason
 if(feedback&&!feedback.correct) advice=feedback.error+'。对照解析检查这一步，再试一道新题。'
 else if(question?.focus) advice=question.reason
 else if(skill!==data.skill && skill==='tangent') advice='这次把求导用到切线问题上。注意区分导函数和它在某一点的值。'
 else if(p.status==='已掌握') advice='这部分你已经能独立完成了。我们把时间留给应用题吧。'
 else if(p.status==='待验证'){
   if(p.recentCorrect===2&&!p.variantCorrect&&skill==='power') advice='你已经答对了两道基础题。这次试着独立完成，看看能不能进阶。'
   else advice=p.recentWrong?'再做一道新题，看看刚才容易出错的地方有没有改进。':'再独立做一道新题，看看能否稳定答对。'
 }
 return <section className="panel guidance">
   <div className="between"><h2><Sparkles/>老师建议</h2><button className="soft" onClick={()=>open('chat',{role,skill})}><MessageCircleMore size={16}/>问老师</button></div>
   <div className="teacherNote">
     <RoleIcon role={role}/><div className="grow"><b>{teachers[role][0]}</b><p>{advice}</p></div>
   </div>
   <button className="evidenceLink" onClick={()=>open('reason',question?.focus?skill:data.skill)}><span><ChartNoAxesCombined size={17}/>查看推荐依据</span><ChevronRight size={16}/></button>
 </section>
}

const difficulties={auto:'自动',basic:'基础',advanced:'进阶',challenge:'挑战'}
const sources={ai:'AI 出题',bank:'本地题库',local:'本地生成'}
export function QuestionInfo({value:q}){
 const {data}=useApp()
 return <Modal title="这道题是怎么出的？">
   <div className="notice"><b>{q.label} · {q.difficulty} · {q.provider||sources[q.source]}</b><p>{q.reason}</p></div>
   <h3>答案与解析</h3>
   <p>{q.source==='bank'?'本题来自内置英语题库，使用配套的答案和解析。':isMath(q.skill)?
      '系统按多项式计算答案、生成选项和推导过程。'+(q.source==='ai'?'模型给出的结果必须与计算值一致。':''):
      '系统核对引文和选项，再打乱选项请模型独立审题。语义判断可能有误，交卷后可在作答记录中申请复核。'}</p>
   <h3>选题与复习</h3>
   <p>自动难度参考近期独立作答和错因，优先安排到期复习。系统会过滤同一考法下只换数字的题和高度相似的短文。</p>
   {!data.model&&<small className="notice">当前未连接出题模型。服务端配置 DEEPSEEK_API_KEY 并重启后，可使用 DeepSeek 出题。</small>}
   {data.model&&q.source!=='ai'&&!q.fallback&&<small className="notice">本题已在本地生成。点「换一题」可使用 {data.provider} 出题。</small>}
   {q.fallback&&<p className="warn">{q.fallback}，已使用本地题源。</p>}
 </Modal>
}
function Difficulty(){
 const {data,busy,practice}=useApp()
 return <label className="pick level"><span>难度</span>{difficulties[data.difficulty]}<ChevronDown size={14}/>
   <select aria-label="练习难度" value={data.difficulty} disabled={busy}
     onChange={e=>practice(data.skill,false,{difficulty:e.target.value})}>
     {Object.entries(difficulties).map(([id,name])=><option key={id} value={id}>{name}</option>)}
   </select>
 </label>
}

export function Today(){
 const {data,busy,practice,generating,go}=useApp()
 const [feedback,setFeedback]=useState()
 const q=feedback?.exercise||data.exercise, math=isMath(data.skill)
 return <>
   <Greeting name={data.settings.name}/>
   <div className="workspace">
    <section className="panel quiz">
     <div className="between quizHead">
      <div className="subjects" style={{'--index':math?0:1}}>{[['power','数学',SquareRadical],['vocab','英语',Languages]].map(([id,label,Icon])=>
       <button key={id} aria-pressed={math===isMath(id)} onClick={()=>math!==isMath(id)&&practice(id)} disabled={busy}><Icon size={19}/>{label}</button>)}</div>
      {!feedback&&<div className="between quizTools"><Difficulty/><button className="link shuffle" disabled={busy} onClick={()=>practice(data.skill,true)}><Shuffle size={16}/>换一题</button></div>}
     </div>
     <div className="quizBody">
      {generating&&<div className="preparing" role="status"><LoaderCircle className="spin" size={18}/>正在出题、查重和校验…</div>}
      {q?<Question feedback={feedback} setFeedback={setFeedback}/>:<div className="blank">
        <p>当前难度暂无通过校验的新题，请换个难度或知识点。</p>
        <SkillSelect value={data.skill} onChange={skill=>practice(skill,false,{direct:true,difficulty:'auto'})}/>
      </div>}
     </div>
    </section>
    <aside><Plan/>{data.bookResume&&<button className="panel continueBook" onClick={()=>go('books')}>
      <span className="grow"><b>{data.bookResume.dueCount?'教材复习 · '+data.bookResume.dueCount+' 项到期':'继续学教材'}</b><small>{data.bookResume.bookTitle} · {data.bookResume.sectionTitle}</small></span><ChevronRight size={18}/>
    </button>}{data.reviews.length>0&&<section className="panel reviewQueue">
      <h2><CalendarDays/>间隔复习</h2>
      <div className="reviewList">{data.reviews.map(r=><ReviewEntry key={r.skill+r.weakness} review={r}/>)}</div>
      <small>到期独立答对后延长间隔，提前练习不改变复习日期。</small>
    </section>}<Guidance question={q} feedback={feedback}/></aside>
   </div>
 </>
}

function Question({feedback,setFeedback}){
 const {data,busy,run,open,practice,refresh,drafts}=useApp()
 const restore=q=>q?.options.indexOf(drafts.get(q.qid))??-1
 const [choice,setChoice]=useState(()=>restore(data.exercise)),[waiting,setWaiting]=useState(false),[failed,setFailed]=useState(''),[ask,setAsk]=useState(false)
 const q=feedback?.exercise||data.exercise, math=isMath(q.skill)
 const review=data.profiles[q.skill].reviewPlans.find(r=>r.weakness===(feedback?.error||q.focus))
 const direct=data.settings.style==='直接解析'
 const retry=useRef(null),actions=useRef(null)
 React.useEffect(()=>{
   if(feedback||failed||ask||q.hint) actions.current?.scrollIntoView({block:'nearest'})
 },[feedback,failed,ask,q.hint,waiting])
 const submit=()=>run(async()=>{
   if(choice<0){setAsk(true);return}
   if(!retry.current)retry.current=crypto.randomUUID()
   setWaiting(true);setFailed('')
   try{
    const r=await api('attempts',{exerciseId:q.id,choice},'POST',retry.current)
    drafts.delete(q.qid);setFeedback({exercise:q,...r})
    if(r.jobId)for(let i=0;i<180;i++){
     const job=await api('jobs/'+r.jobId)
     if(job.status==='completed')break
     if(job.status==='failed')throw Error(job.error)
     if(i===179)throw Error('同步尚未确认，稍后可重试。')
     await sleep(Math.min(250*(i+1),2000))
    }
    await refresh()
   }catch(e){setFailed(e.message)}
   finally{setWaiting(false)}
 })
 function next(){
  retry.current=null;setFeedback(null);setChoice(restore(data.exercise));requestAnimationFrame(()=>{const h=document.querySelector('.prompt');h?.focus({preventScroll:true});if(h?.getBoundingClientRect().top<90)document.querySelector('.quiz')?.scrollIntoView({block:'start'});else if(window.scrollY<100)window.scrollTo(0,0)});setFailed('');setAsk(false)
 }
 return <>
  <div className="context">
    <label className="pick">{q.label}<ChevronDown size={14}/><select aria-label="切换练习知识点" value={q.skill} disabled={busy} onChange={e=>practice(e.target.value,false,{direct:true})}>
     {Object.entries(skills).map(([id,label])=><option key={id} value={id}>{label}</option>)}
    </select></label>
    <span>{q.difficulty} · {q.spaced?'到期复习':q.focus?'错因变式':'单选题'}</span>
    <button className="source" title="查看出题与校验方式" onClick={()=>open('questionInfo',q)}>{q.provider?.startsWith('DeepSeek')?'DeepSeek 出题':sources[q.source]}<Info size={14}/></button>
  </div>
  {q.fallback&&<small className="fallback">{q.fallback}，本题已改用本地题源。</small>}
  {q.notice&&<small className="fallback">{q.notice}</small>}
  {q.focus&&<small className="focusNote">本题重点 · {q.focus}</small>}
  <div className="stem">
  <h2 className="prompt" tabIndex="-1">{q.prompt}</h2>
  {q.passage&&<p className="passage">{q.passage}</p>}
  {q.formula&&<div className="formula">{q.skill==='power'||q.task!=='slope'?'f(x) = ':'y = '}{q.formula}</div>}
  </div>
  <div className={'options '+(q.skill==='reading'||q.options.some(s=>s.length>15)?'long ':'')+(math?'math ':'')+(q.options.some(s=>s.length>10)?'extended':'')} role="group" aria-label="答案选项">
    {q.options.map((option,i)=>{
     const state=feedback?(i===feedback.answer?'right':i===choice?'wrong':''):choice===i?'chosen':''
     return <button key={q.id+'-'+i} className={'option '+state} aria-pressed={choice===i} disabled={!!feedback||busy} onClick={()=>{drafts.set(q.qid,option);setChoice(i);setAsk(false);retry.current=null}}><span>{'ABCD'[i]}</span><b>{option}</b>{['chosen','right'].includes(state)&&<Check size={17}/>}</button>
    })}
  </div>
  {ask&&<p className="warn" role="alert">请先选择一个答案。</p>}
  {!feedback&&q.hint&&<p className="notice"><b>{q.revealed?'解析':'提示'}　</b>{q.hint} 　这次练习不计入独立作答。</p>}
  {feedback&&<div role="status" className={'feedback '+(feedback.correct?'':'incorrect')}>
    <b>{feedback.correct?'回答正确！':'正确答案是 '+'ABCD'[feedback.answer]+'。'}{!waiting&&!failed&&data.profiles[q.skill].status==='已掌握'?'你已经掌握了'+q.label+'。':''}</b>
    <p>{feedback.explanation}</p>
    {!waiting&&!failed&&data.profiles[q.skill].status==='已掌握'&&q.skill==='power'&&<p>跨日独立完成了变式，下一步练切线斜率。</p>}
    {!waiting&&!failed&&review&&<p>下次复习 · {date(review.dueAt)}，{review.weakness}</p>}
    <small>{waiting?'正在同步记录并校验下一题…':failed?'本题反馈已保留':q.hinted?'看过提示，本题不计入独立作答':data.mode==='temporary'?'仅在本次会话中使用':'已更新学习记录和今日计划'}</small>
  </div>}
  {failed&&<p role="alert" className="warn">{failed} <button onClick={submit} disabled={busy}>重试同步</button></p>}
  <div className="between quizActions" ref={actions}>
    {feedback?<button className="link" disabled={busy} onClick={()=>open('record',feedback.attemptId)}>查看本题记录<ChevronRight size={16}/></button>:<button disabled={busy||q.hinted} className="link hint" onClick={()=>open('hint',q.id)}><Lightbulb size={18}/>{q.revealed?'已查看解析':q.hinted?'已查看提示':direct?'查看解析':'查看提示'}</button>}
    <button className="primary" disabled={busy||!!(feedback&&failed)} onClick={feedback?next:submit}>{waiting?<LoaderCircle className="spin" size={17}/>:null}{feedback?'下一题':'提交答案'} <ArrowRight size={17}/></button>
  </div>
 </>
}
export function Hint({value}){
 const {change,busy,data}=useApp(),reveal=data.settings.style==='直接解析'
 return <Modal title={reveal?'现在查看完整解析？':'需要一点提示？'}><p>查看{reveal?'解析':'提示'}后，你仍能提交答案。这道题会标记为辅助完成，不影响独立作答的正确率。</p><button className="primary full" disabled={busy} onClick={()=>change('exercises/'+value+'/hint',{reveal})}>显示{reveal?'解析':'提示'}</button></Modal>
}
export function Time(){
 const {data,change,busy}=useApp(),[val,set]=useState(data.minutes)
 return <Modal title="这次想学多久？"><p>根据剩余时间重新安排今天的学习任务。长期目标保持不变。</p><form onSubmit={e=>{e.preventDefault();change('plans',{minutes:Number(val)},'POST','已更新今日计划')}}>
   <div className="chips">{[10,15,30,45].map(n=><button type="button" key={n} onClick={()=>set(n)} aria-pressed={Number(val)===n}>{n} 分钟</button>)}</div>
   <label>自定义时长（分钟）<input type="number" min="1" max="240" required value={val} onChange={e=>set(e.target.value)}/></label>
   <button className="primary full" disabled={busy}>更新计划</button>
 </form></Modal>
}
