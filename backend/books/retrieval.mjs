import {embed} from './embedding.mjs'
import {ensure} from './store.mjs'
import {blockLabels} from './chapters.mjs'

// Fold width and PDF font variants, but never flatten x², x₂ and x2.
const normal=s=>s.replace(/[\uff01-\uff5e\u2f00-\u2fd5\ufb00-\ufb06]/g,c=>c.normalize('NFKC')).toLowerCase()
const ignore=/^(什么|怎么|就是|因为|所以|这个|如何|为什么|是|的|了|多少|需要|请问|能否|可以|怎样|哪些|what|why|is|the|how|an|a|are|to|in|of|and)$/
const segmenter=new Intl.Segmenter('zh',{granularity:'word'})
function terms(s){
  const values=new Set()
  const text=normal(s)
  for(const [formula] of text.matchAll(/[a-zα-ω0-9]+(?:[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿ₀-₉₊₋]+|[_^][+-]?\d+)/gu))values.add(formula)
  for(const token of segmenter.segment(text)){
    if(!token.isWordLike||ignore.test(token.segment))continue
    if(token.segment.length>1||/\d/.test(token.segment))values.add(token.segment)
  }
  for(const [run] of text.matchAll(/[\p{Script=Han}]{2,}/gu)){
    for(let i=1;i<run.length;i++){
      const pair=run.slice(i-1,i+1)
      if(!ignore.test(pair))values.add(pair)
    }
  }
  return [...values].slice(0,90)
}

// Normalized inverse-document-frequency coverage complements dense similarity
// for technical vocabulary, formulas and exact names.
function keywordScorer(rows,q){
  const tokens=terms(q)
  const weights=tokens.map(t=>{
    let df=0
    for(const row of rows)if(row.search.includes(t))df++
    // Missing terms still count in the denominator. One generic matching
    // word should not make a long unrelated question a perfect lexical hit.
    return df?Math.log(1+(rows.length+.5)/(df+.5))*(t.length>2?1.6:1):.5
  })
  const total=weights.reduce((a,b)=>a+b,0)||1
  return row=>tokens.reduce((score,t,i)=>score+(row.search.includes(t)?weights[i]:0),0)/total
}

export function publicBlock(b,labels){
  const {reviewNote,...meta}=labels.get(b.point)
  return {id:b.id,page:b.page,chapter:b.chapter,section:b.section,point:b.point,...meta,text:b.text,
    ...(reviewNote?.page===b.page?{note:reviewNote.note}:{})}
}

const digits='零一二三四五六七八九'
function ordinal(raw){
  const value=raw.replaceAll('〇','零').replaceAll('两','二')
  if(/^\d+$/.test(value))return Number(value)
  if(/^[零一二三四五六七八九]+$/.test(value))return Number([...value].map(c=>digits.indexOf(c)).join(''))
  let total=0,part=0
  for(const c of value){
    const unit={千:1000,百:100,十:10}[c]
    if(!unit)part=digits.indexOf(c)
    else {total+=(part||1)*unit;part=0}
  }
  return total+part
}

const numeral='([0-9]+|[零〇一二两三四五六七八九十百千]+)'
const locator=new RegExp('第\\s*'+numeral+'\\s*([页题])','g')
const exercise=new RegExp('^\\s*(?:第\\s*'+numeral+'\\s*题(?=[\\s·.:、]|$)|([0-9]+)\\s*(?:\\.(?!\\d)|、))')
function problemNumber(text){
  const match=normal(text).match(exercise)
  return match?ordinal(match[1]??match[2]):null
}

// A numbered exercise can span pages. Restrict to the student's scope first,
// then use the page to disambiguate whole exercises, not to clip their answers.
function locate(query,rows,labels,pageAliases){
  const pages=new Set(),numbers=new Set()
  for(const [,number,kind] of normal(query).matchAll(locator)){
    const targets=kind==='页'?pages:numbers
    targets.add(ordinal(number))
  }
  if(!pages.size&&!numbers.size)return {}
  if(pages.size>1||numbers.size>1)return {reason:'请一次指定一个 PDF 页码和一道题，以便准确定位。'}
  const [first]=pages,[number]=numbers
  const page=pageAliases?.[first]??first
  const onPage=b=>page===undefined||b.page===page
  if(!numbers.size){
    const matches=rows.filter(onPage)
    return matches.length?{matches,why:'页码定位'}:{reason:'所选范围内未找到 PDF 第 '+page+' 页的正文，请核对页码或扩大范围。'}
  }
  const groups=[]
  let point,declared,group
  function start(n){
    group=n===number?[]:null
    if(group)groups.push(group)
  }
  for(const row of rows){
    if(row.point!==point){
      point=row.point
      const topic=labels.get(point).topic
      declared=/^\s*第/.test(topic)?problemNumber(topic):null
      start(declared)
    }
    // A labelled exercise may have numbered steps of its own.
    if(declared!==null){
      group?.push(row)
      continue
    }
    // Older imports may contain several numbered exercises in a single block.
    // Quote only the matching lines, keeping the original block ID and page.
    for(const line of row.text.split('\n')){
      const marker=problemNumber(line)
      if(marker!==null)start(marker)
      if(!group)continue
      const last=group.at(-1)
      if(last?.id===row.id)last.text+='\n'+line
      else group.push({...row,text:line})
    }
  }
  const matches=groups.filter(g=>g.some(onPage))
  const name=(page===undefined?'':'PDF 第 '+page+' 页的')+'第 '+number+' 题'
  if(!matches.length)return {reason:'所选范围内未找到'+name+'，请核对题号或选择对应小节。'}
  if(matches.length>1){
    const starts=[...new Set(matches.map(g=>g[0].page))]
    const hint=starts.length>1?'（起始 PDF 页码 '+starts.slice(0,6).join('、')+'）':''
    const narrow=page===undefined&&starts.length>1?'指定 PDF 页码或':''
    return {reason:name+'有多处匹配'+hint+'，请'+narrow+'选择具体小节或知识点。'}
  }
  return {matches:matches[0],stem:matches[0][0],page,why:'题号定位'}
}

export async function retrieve(db,scope,query,{limit=6,vectorize=embed}={}){
  const q=query.trim()
  ensure(q.length>0&&q.length<=320,'请填写 1 到 320 字的检索内容。')
  const health=db.health(scope.book.id)
  ensure(health.ready,'向量索引不完整，请从教材菜单重建索引。',503)
  const parts=q.split(/[？?；;]|以及|同时请|还要|另外/).map(s=>s.trim()).filter(s=>s.length>3)
  const queries=parts.length>1?[q,...parts.slice(0,3)]:[q]
  const vectors=await vectorize(queries,true)
  const labels=blockLabels(scope.book.chapters)
  const fullBook=scope.chapter.id==='all'
  const initial=db.rows(scope,vectors[0])
  const located=locate(q,initial,labels,scope.book.pageAliases)
  if(located.reason||!initial.length)return {query:q,health,searched:initial.length,chars:0,weak:true,overview:false,
    reason:located.reason||'所选范围内未找到可用正文。',hits:[],dense:[],context:[]}
  const ids=located.matches&&new Map(located.matches.map(b=>[b.id,b.text]))
  const overview=!ids&&/(?:(?:本|这[一]?)(?:章|节|课|一节|一章|书|本书|教材)|全书|整本书).{0,7}(?:讲|重点|要点|概括|内容|小结|总结|知识点)|(?:概括|总结|梳理|归纳).{0,4}(?:(?:本|这)(?:章|节|课|书|本书|教材)|全书|整本书)/.test(q)
  const ranked=vectors.map((vector,i)=>{
    const scoped=i===0?initial:db.rows(scope,vector)
    const rows=ids?scoped.filter(row=>ids.has(row.id)).map(row=>({...row,text:ids.get(row.id)})):scoped
    const normalizedQuestion=normal(queries[i])
    for(const row of rows){
      const meta=labels.get(row.point)
      row.search=normal((fullBook?meta.chapterTitle+' ':'')+meta.sectionTitle+' '+meta.topic+' '+row.text)
    }
    const lexical=keywordScorer(rows,queries[i])
    for(const row of rows){
      row.keyword=lexical(row)
      const topic=normal(labels.get(row.point).topic)
      const named=topic.length>=2&&normalizedQuestion.includes(topic)
      row.score=row.semantic*.76+row.keyword*.24+(named ? .09 : 0)
      delete row.search
    }
    return rows.sort((a,b)=>b.score-a.score||a.id-b.id)
  })
  const best=ranked[0]
  const dense=[...best].sort((a,b)=>b.semantic-a.semantic||a.id-b.id)
  const chosen=new Map()
  const add=(row,why)=>{
    if(row&&!chosen.has(row.id)&&chosen.size<limit)chosen.set(row.id,{...row,why})
  }
  // A single rare two-character overlap (e.g. 作用 in 光合作用) can
  // dominate an entire book's IDF despite very low semantic similarity.
  const relevant=b=>b.semantic>=.47||(b.keyword>=.24&&(!fullBook||b.semantic>=.37))
  const weak=!ids&&!overview&&!ranked.some(rows=>rows.some(relevant))
  if(ids){
    if(located.stem)add(best.find(b=>b.id===located.stem.id),located.why)
    for(const row of best)add(row,located.why)
  }
  if(overview){
    // For an overview, cover separate sections (or points) before adding
    // secondary matches. This is still bounded and never crosses scope.
    const seen=new Set()
    for(const row of best){
      const key=fullBook?row.chapter:scope.section?row.point:row.section
      if(!seen.has(key))add(row,'范围概览')
      seen.add(key)
    }
  }
  add(best[0],'综合')
  for(const extra of ranked.slice(1))if(relevant(extra[0]))add(extra[0],'子问题')
  // A continuation can be equally important as the first fragment of the
  // same example. Do not demote it simply to get different topic names.
  for(const row of best.slice(0,limit)){
    if(row.score>=best[0].score-.105&&chosen.size<3)add(row,'综合')
  }
  for(const row of dense.slice(0,3)){
    if(row.semantic>=dense[0].semantic-.07)add(row,'语义')
  }
  for(const row of best.slice(0,limit)){
    if(row.score>=best[0].score-.085&&relevant(row))add(row,'综合')
  }
  const hits=[...chosen.values()]
  const neighbors=new Map(best.map(b=>[b.id,b]))
  const leading=new Set(dense.slice(0,3).map(b=>b.id))
  const listEntry=/^(?:[•●▪]|[（(]\d+[)）]|\d+[、.]\s*)/
  const context=new Map()
  let chars=0
  function include(b){
    if(!b||context.has(b.id)||context.size>=10||chars+b.text.length>3200)return
    context.set(b.id,publicBlock(b,labels));chars+=b.text.length
  }
  if(located.stem){
    // Preserve the question and conclusion even when the derivation is long.
    include(located.stem)
    include(located.matches.at(-1))
    if(located.page!==undefined)located.matches.filter(b=>b.page===located.page).forEach(include)
    located.matches.forEach(include)
  }else if(!weak)hits.forEach(include)
  for(const hit of weak?[]:hits){
    for(const d of [-1,1]){
      const next=neighbors.get(hit.id+d)
      if(!next||next.chapter!==hit.chapter||next.section!==hit.section)continue
      const listPair=leading.has(next.id)&&listEntry.test(hit.text)&&listEntry.test(next.text)
      if(next.point===hit.point||listPair)include(next)
    }
  }
  const serialize=b=>({...publicBlock(b,labels),semantic:+b.semantic.toFixed(4),keyword:+b.keyword.toFixed(4),score:+b.score.toFixed(4),why:b.why})
  return {query:q,health,searched:initial.length,chars,weak,overview,
    hits:hits.map(serialize),dense:dense.slice(0,limit).map(b=>b.id),
    context:[...context.values()].sort((a,b)=>a.id-b.id)}
}
