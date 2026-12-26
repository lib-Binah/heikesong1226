import React,{useState} from 'react'
import {ArrowRight,BookOpen,Check,FileText,LibraryBig,Plus,Search,Target,Trash2,UploadCloud,X} from 'lucide-react'
import {useApp} from '../core'
import './projects.css'

export const roles={main:'主教材',answer:'配套答案',reference:'参考资料'}
export const projectPath=(project,action)=>'books/projects/'+project.id+'/'+action
export const materialsFor=(view,project)=>project?.materials.map(({book,role})=>{
 const item=view.books.find(b=>b.id===book)
 return item&&{...item,role}
}).filter(Boolean).sort((a,b)=>Number(b.role==='main')-Number(a.role==='main'))||[]
export const memberships=(project,records)=>project?records.filter(r=>
 (r.project??r.book)===project.id&&project.materials.some(m=>m.book===r.book)).sort((a,b)=>b.at-a.at):[]
export const summary=records=>({
 read:new Set(records.filter(r=>r.read).map(r=>r.book+'/'+r.section)).size,
 attempts:records.reduce((n,r)=>n+(r.attempts||0),0),
 correct:records.reduce((n,r)=>n+(r.correct||0),0),
 weak:records.filter(r=>r.weakness).sort((a,b)=>a.due-b.due)
})
const mb=1024**2

export function ProjectShelf({view,disabled,onChoose,onClose}){
 const dialog=React.useRef(null)
 const [query,setQuery]=useState('')
 React.useEffect(()=>{
  const node=dialog.current
  node.showModal()
  return ()=>node.close()
 },[])
 const search=query.trim().toLowerCase()
 return <dialog className="projectShelf" ref={dialog} aria-label="本机书库"
  onCancel={onClose} onClick={e=>{if(e.target===dialog.current)onClose()}}
  onKeyDown={e=>{if(e.key==='Escape')e.stopPropagation()}}>
  <section className="dialogInner">
   <header className="between">
    <h2><LibraryBig/>本机书库 <small>{view.projects.length} 个项目</small></h2>
    <button className="icon" aria-label="关闭书库" onClick={onClose}><X size={20}/></button>
   </header>
   <div className="inputIcon">
    <Search size={17}/><input type="search" aria-label="搜索学习项目或资料" placeholder="搜索项目、教材或配套资料"
     value={query} onChange={e=>setQuery(e.target.value)}/>
   </div>
   <div className="shelfList">{view.projects.map(project=>{
    const materials=materialsFor(view,project)
    if(search&&![project.title,...materials.map(m=>m.title)].some(s=>s.toLowerCase().includes(search)))return null
    return <button key={project.id} disabled={disabled} aria-current={project.active?'true':undefined}
      onClick={()=>onChoose(project)}>
     <span className="shelfTitle">
      <b>{project.title}</b>
      {project.active?<span><Check size={14}/>当前项目</span>:<ArrowRight size={17}/>}
     </span>
     {materials.map(m=><span className="shelfMaterial" key={m.id}>
      <span className={'sourceTag '+m.role}>{roles[m.role]}</span>
      <span>{m.title}</span><span>{m.pages} 页</span>
     </span>)}
    </button>
   })}</div>
   <p role="status" className="shelfEmpty">没有匹配的项目或资料</p>
   <small>本机各浏览器共享教材。学习目标、进度和记忆按档案和项目分别保存。</small>
  </section>
 </dialog>
}

const answerPattern=/答案|解答|习题详解|习题解|题解|solutions?|answer/i
const titleFor=file=>file.name.replace(/\.pdf$/i,'').trim().slice(0,90)
const defaultName=title=>title.replace(/\s*[(（]\d+[)）]$/,'').replace(/_(unlocked|扫描版)$/i,'')
const fileKey=file=>file.name+'-'+file.size+'-'+file.lastModified
const infer=files=>{
 const main=files.find(f=>!answerPattern.test(f.name))||files[0]
 return files.map(file=>({file,title:titleFor(file),role:file===main?'main':answerPattern.test(file.name)?'answer':'reference'}))
}
function validate(files){
 if(files.length>8)return '一个项目最多导入 8 份资料。'
 if(files.some(f=>!f.size||!/\.pdf$/i.test(f.name)))return '请选择非空的 PDF 文件。'
 if(files.some(f=>f.size>64*mb))return '单份 PDF 不能超过 64 MB，请先分册。'
 if(files.reduce((sum,f)=>sum+f.size,0)>200*mb)return '这组文件超过了 200 MB，请减少资料数量。'
 if(new Set(files.map(fileKey)).size!==files.length)return '已选中同名同大小的文件，请检查是否重复。'
 return ''
}

export function ProjectImport({initial=[],onSubmit,onCancel,onSample}){
 const [entries,setEntries]=useState(()=>validate(initial)?[]:infer(initial))
 const [name,setName]=useState(null),[error,setError]=useState(()=>validate(initial))
 const picker=React.useRef(null)
 const title=name??defaultName(entries.find(e=>e.role==='main')?.title||'')
 function add(incoming){
  if(!incoming.length)return
  const files=[...entries.map(e=>e.file),...incoming]
  const problem=validate(files)
  setError(problem)
  if(problem)return
  const suggested=infer(files)
  // Keep manual role selections unless a single answer file was imported first.
  if(entries.length&&!(entries.length===1&&answerPattern.test(entries[0].file.name))){
   setEntries([...entries,...suggested.slice(entries.length).map(e=>({...e,role:e.role==='main'?'reference':e.role}))])
  }else setEntries(suggested.map((e,i)=>({...e,title:entries[i]?.title??e.title})))
 }
 function remove(index){
  setError('')
  const next=entries.filter((_,i)=>i!==index)
  if(next.length&&!next.some(e=>e.role==='main')){
   const main=next.find(e=>e.role!=='answer')||next[0]
   setEntries(next.map(e=>e===main?{...e,role:'main'}:e))
  }else setEntries(next)
 }
 function edit(index,field,value){
  setError('')
  setEntries(entries.map((e,i)=>{
   if(i===index)return {...e,[field]:value}
   if(field==='role'&&value==='main'&&e.role==='main')return {...e,role:answerPattern.test(e.file.name)?'answer':'reference'}
   return e
  }))
 }
 function submit(event){
  event.preventDefault()
  if(!title.trim()||entries.some(e=>!e.title.trim()))return setError('请填写项目和资料名称。')
  if(entries.filter(e=>e.role==='main').length!==1)return setError('请从资料中指定一份主教材。')
  const data=new FormData()
  data.set('title',title.trim())
  data.set('roles',JSON.stringify(entries.map(e=>e.role)))
  for(const e of entries)data.append('files',e.file,e.title.trim().replace(/\.pdf$/i,'')+'.pdf')
  onSubmit(data)
 }
 return <form className="panel projectBuilder" onSubmit={submit} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();add([...e.dataTransfer.files])}}>
  <div className="between"><h2><LibraryBig/>新建学习项目</h2><button aria-label="关闭新建项目" type="button" className="icon" onClick={onCancel}><X size={18}/></button></div>
  <p className="sharedNotice">项目名称、资料名称和 PDF 会加入本机书库，所有访问此服务的用户都能看到。学习进度和记忆按档案和项目分别保存，临时练习导入的教材也会保留。</p>
  <input type="file" hidden multiple ref={picker} accept=".pdf,application/pdf" aria-label="选择教材 PDF" onChange={e=>{add([...e.target.files]);e.target.value=''}}/>
  {entries.length?<>
   <label>项目名称<input required value={title} onChange={e=>setName(e.target.value)} maxLength={90} placeholder="例如 常微分方程 · 第四版"/></label>
   <div className="between"><h3>项目资料 · {entries.length} 份</h3><button className="soft" type="button" disabled={entries.length>=8} onClick={()=>picker.current.click()}><Plus size={16}/>添加 PDF</button></div>
   <small>请指定一份主教材。书库中已有的 PDF 会沿用原资料名和索引。</small>
   <div className="projectFiles">{entries.map(({file,title,role},index)=>
    <div className="projectFile" key={fileKey(file)}>
     <FileText size={21}/>
     <div><input aria-label={'资料名称 '+(index+1)} required value={title} maxLength={90} onChange={e=>edit(index,'title',e.target.value)}/><small>{file.name} · {(file.size/mb).toFixed(1)} MB</small></div>
     <select aria-label={'资料类型 '+(index+1)} value={role} onChange={e=>edit(index,'role',e.target.value)}>{Object.entries(roles).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
     <button type="button" className="icon" aria-label={'移除 '+file.name} onClick={()=>remove(index)}><Trash2 size={16}/></button>
    </div>
   )}</div>
  </>:<button type="button" className="dropProject" onClick={()=>picker.current.click()}><UploadCloud size={30}/><b>选择或拖入教材和配套 PDF</b><span>支持多选，稍后可调整资料名称和类型。</span></button>}
  {error&&<p role="alert" className="warn">{error}</p>}
  <div className="between actions"><small>最多 8 份 · 每份 64 MB 以内 · 合计不超过 200 MB</small>
   {entries.length?<button className="primary" type="submit">创建项目并导入 <ArrowRight size={16}/></button>:<button className="soft" type="button" onClick={onSample}><BookOpen size={16}/>使用示例教材</button>}
  </div>
 </form>
}

export function goalInfo(project,materials,records){
 const goal=project.goal
 const book=materials.find(b=>b.id===goal?.book)
 const chapter=book?.chapters.find(c=>c.id===goal.chapter)
 const section=chapter?.sections.find(s=>s.id===goal.section)
 if(!chapter||goal.section&&!section)return null
 const rows=records.filter(r=>r.book===book.id&&r.chapter===chapter.id&&(!section||section.id===r.section))
 const stats=summary(rows)
 return {goal,book,chapter,section,stats,total:section?1:chapter.sections.length,latest:rows.find(r=>r.read)}
}

export function GoalBar({project,materials,records,current,setGoal,open}){
 const {busy}=useApp()
 const info=goalInfo(project,materials,records)
 const book=materials.find(b=>b.id===current.book)
 const chapter=book.chapters.find(c=>c.id===current.chapter)
 const section=chapter?.sections.find(s=>s.id===current.section)
 const same=info?.book.id===book.id&&info.chapter.id===chapter?.id&&info.section?.id===section?.id
 return <section className="panel goalBar">
  <span className="goalMark"><Target size={21}/></span>
  <div className="grow">
   {info?<><small>学习目标 · {roles[info.book.role]} · {info.book.title}</small><h2>{info.chapter.title}{info.section?' / '+info.section.title:''}</h2>
    <small>已开始 {info.stats.read} / {info.total} 节　独立答对 {info.stats.correct} / {info.stats.attempts} 题　待巩固 {info.stats.weak.length} 项</small></>:
    <><h2>学习目标</h2><small>{chapter?'已选 '+(section?.title||chapter.title)+'，可以将本'+(section?'节':'章')+'设为当前目标。':'选择具体章节或小节后，即可设为学习目标。'}</small></>}
  </div>
  <div className="bookToolbar">
   {info&&<button disabled={busy} className="link" onClick={()=>setGoal(null)}>清除目标</button>}
   {chapter&&!same&&<button className={info?'soft':'primary'} disabled={busy} title={section?.title||chapter.title} onClick={()=>setGoal(current)}>设本{section?'节':'章'}为目标</button>}
   {info&&<button className="primary" disabled={busy} onClick={()=>open({...info.goal,page:info.latest?.page})}>{same?<Check size={16}/>:null}继续目标 <ArrowRight size={16}/></button>}
  </div>
 </section>
}
