import {embed} from './embedding.mjs'
import {retrieve} from './retrieval.mjs'
import {ensure} from './store.mjs'

import {compact,number,chapterRE,sectionRE,ordinal,heading,matchScore,matchingScope} from '../../shared/headings.mjs'

const pageRE=new RegExp('第'+number+'页')
const questionRE=new RegExp('第'+number+'题')
const sourcePageRE=new RegExp('(主教材|教材|课本|答案[册书本]?|习题详解|习题解答|详解|参考书|参考资料)[里的上中,、:]*(?:pdf[里的上中,、:]*)?第'+number+'页','g')
const chapterLocator=new RegExp('第('+number+')章','g')
const sectionLocator=new RegExp('(?:§|习题|练习|小节)(\\d+\\.\\d+)(?![.\\d])|第('+number+'|\\d+\\.\\d+)节','g')

function align(db,scope,book){
  if(book===scope.book.id)return scope
  const selection=matchingScope(scope,db.get(book))
  return selection?db.scope(book,selection):null
}

// A student studying the whole project can still identify an exercise by
// its printed section, e.g. “习题 2.1 第 3 题”. Intersect that locator with
// the picker rather than treating it as permission to leave the selection.
function locator(q){
  const chapters=new Set([...q.matchAll(chapterLocator)].map(m=>ordinal(m[1])))
  const sections=new Set([...q.matchAll(sectionLocator)].map(m=>ordinal(m[1]??m[2])))
  const [section]=sections
  if(section?.includes('.'))chapters.add(section.split('.')[0])
  return {chapter:[...chapters][0],section,ambiguous:chapters.size>1||sections.size>1}
}
function narrow(db,scope,{chapter,section}){
  if(!chapter&&!section)return scope
  const choices=[]
  const chapters=scope.chapter.id==='all'?scope.book.chapters:[scope.chapter]
  for(const c of chapters){
    const n=heading(c.title,chapterRE).num
    if(chapter&&n!==chapter&&!(section?.includes('.')&&!n))continue
    if(!section){choices.push({chapter:c.id,section:scope.section?.id});continue}
    for(const s of scope.section?[scope.section]:c.sections){
      const label=heading(s.title,sectionRE).num
      const code=n&&!label.includes('.')?n+'.'+label:label
      if((section.includes('.')?code:code.split('.').at(-1))===section)choices.push({chapter:c.id,section:s.id})
    }
  }
  return choices.length===1?db.scope(scope.book.id,{...choices[0],point:scope.point?.id}):null
}

function sourceRole(s){
  if(/教材|课本/.test(s))return 'main'
  if(/参考/.test(s))return 'reference'
  return 'answer'
}
const key=b=>b.book+'/'+b.id

export async function retrieveProject(db,scope,query,opts={}){
  const current=scope.book.id
  const materials=scope.project?.materials??[{book:current,role:'main'}]
  const active=materials.find(m=>m.book===current)
  ensure(active,'这份资料不属于当前学习项目。',403)
  const q=compact(query)
  const page=pageRE.test(q),exercise=questionRE.test(q)
  const limit=opts.limit??6
  const health=db.health(current)
  let searched=0
  function miss(reason){
    return {query:query.trim(),health,searched,weak:true,overview:false,chars:0,hits:[],dense:[],context:[],reason}
  }
  const range=locator(q)
  if(range.ambiguous)return miss('一次仅能定位一个章节和小节，请检查章号、节号是否一致。')
  let selected=scope.linked===true?[...new Map(materials.map(m=>[m.book,m])).values()]:[active]
  if(page){
    // The same page number in a workbook is not the same location as in
    // its textbook. Unqualified PDF page references mean the current PDF.
    const roles=new Set([...q.matchAll(sourcePageRE)].map(m=>sourceRole(m[1])))
    if(roles.size>1)return miss('请一次指定一份资料的 PDF 页码。')
    if(!roles.size||roles.has(active.role))selected=[active]
    else selected=selected.filter(m=>roles.has(m.role))
    if(!selected.length)return miss('当前检索范围不包含指定资料，请切换资料或开启项目联查。')
    if(selected.length>1)return miss('项目中有多份同类资料，请切换到目标 PDF 后再指定页码。')
  }
  // Each retrieval sees exactly the same query batch. Compute it just once,
  // even for a project with several large PDFs.
  let vectors
  const vectorize=(...args)=>vectors??=(opts.vectorize??embed)(...args)
  const results=[]
  const origin=narrow(db,scope,range)
  for(const material of selected){
    const aligned=align(db,origin??scope,material.book)
    const target=origin?aligned:aligned&&narrow(db,aligned,range)
    if(!target)continue
    const found=await retrieve(db,target,query,{...opts,vectorize})
    searched+=found.searched
    const tag=b=>({...b,book:material.book,bookTitle:target.book.title,role:material.role})
    results.push({...found,hits:found.hits.map(tag),context:found.context.map(tag)})
  }
  if(!results.length)return miss('对应资料中未能唯一匹配当前章节、小节或知识点，请切换资料查看目录。')
  if(results.length===1)return results[0]
  const valid=results.filter(r=>!r.weak)
  if(exercise){
    const ambiguous=results.find(r=>r.reason?.includes('多处匹配'))
    if(ambiguous)return miss(ambiguous.reason)
    // Different books may each have a unique exercise N, in different
    // sections. Only combine when both headings agree.
    const first=valid[0]?.hits[0]
    for(const r of valid.slice(1)){
      const next=r.hits[0]
      if(!matchScore(first.chapterTitle,next.chapterTitle,chapterRE)||
         !matchScore(first.sectionTitle,next.sectionTitle,sectionRE))
        return miss('该题号在不同资料中对应不同小节，请选择小节或指定资料和 PDF 页码。')
    }
  }
  if(!valid.length)return miss(results.find(r=>r.reason)?.reason)
  if(valid.length===1)return {...valid[0],searched}
  // Reserve a representative passage per relevant source before filling
  // the remaining slots. Never truncate a quotation or merge local IDs.
  valid.sort((a,b)=>b.hits[0].score-a.hits[0].score)
  const ranked=valid.flatMap(r=>r.hits.slice(1)).sort((a,b)=>b.score-a.score)
  const candidates=valid.map(r=>r.hits[0]).concat(ranked)
  const passages=new Map(valid.flatMap(r=>r.context).map(b=>[key(b),b]))
  const chosen=new Map()
  let chars=0
  function include(b){
    if(!b||chosen.size>=10||chosen.has(key(b))||chars+b.text.length>3200)return
    chosen.set(key(b),b)
    chars+=b.text.length
  }
  for(const r of valid)include(passages.get(key(r.hits[0])))
  if(exercise)for(const r of valid)include(r.context.at(-1))
  for(const hit of candidates.slice(0,limit))include(passages.get(key(hit)))
  for(const b of passages.values())include(b)
  const hits=candidates.filter(b=>chosen.has(key(b))).slice(0,limit)
  const context=valid.flatMap(r=>r.context.filter(b=>chosen.has(key(b))))
  return {...valid[0],health,searched,hits,context,chars}
}
