// Normalize full-width locators without collapsing algebraic titles such
// as x² and x₂ into the same text.
const compact=s=>s.replace(/[\uff01-\uff5e]/g,c=>c.normalize('NFKC')).toLowerCase().replace(/\s+/gu,'')
const number='[0-9零〇一二两三四五六七八九十百千]+'
const chapterRE=new RegExp('^(?:第('+number+')章|chapter(\\d+)|([0-9]+)(?![0-9.]))')
const sectionRE=new RegExp('^(?:第('+number+')节|(?:§|习题|练习|section)?(\\d+\\.\\d+)|(?:§|section)(\\d+))')
const pointRE=new RegExp('^第('+number+')题')

function ordinal(raw){
  if(!raw)return ''
  if(/^[0-9.]+$/.test(raw))return raw.split('.').map(Number).join('.')
  let value=0,part=0
  for(const c of raw.replaceAll('两','二').replaceAll('〇','零')){
    const unit={千:1000,百:100,十:10}[c]
    if(unit){value+=(part||1)*unit;part=0}
    else part=10*part+'零一二三四五六七八九'.indexOf(c)
  }
  return String(value+part)
}

// IDs and page numbers only have meaning within one PDF. Compare headings
// within their matched parent, never by position in the table of contents.
function heading(title,pattern){
  const s=compact(title)
  const prefix=s.match(pattern)
  const num=ordinal(prefix?.slice(1).find(Boolean))
  const text=s.slice(prefix?.[0].length??0).replace(/[\p{P}\p{Z}]/gu,'')
    .replace(/(?:配套)?(?:习题|练习)?(?:详解|解答|答案|解析)$/,'')
  return {num,text:/^(习题|练习)$/.test(text)?'':text}
}
function matchScore(source,target,pattern){
  const a=heading(source,pattern),b=heading(target,pattern)
  if(a.num&&b.num){
    const short=pattern===sectionRE&&(!a.num.includes('.')||!b.num.includes('.'))
    if(short?a.num.split('.').at(-1)!==b.num.split('.').at(-1):a.num!==b.num)return 0
    if(pattern===pointRE)return 1
  }
  if(a.text&&b.text&&a.text!==b.text)return 0
  return (a.num&&b.num?1:0)+(a.text&&a.text===b.text?2:0)
}
function counterpart(node,choices,pattern){
  let top=0,best=null
  for(const item of choices){
    const score=matchScore(node.title,item.title,pattern)
    if(score>top){top=score;best=item}
    else if(score===top)best=null
  }
  return best
}
export {compact,number,chapterRE,sectionRE,ordinal,heading,matchScore}

export function matchingScope(origin,target){
  if(origin.chapter?.id==='all')return {chapter:'all'}
  if(!origin.chapter)return null
  const chapter=counterpart(origin.chapter,target.chapters,chapterRE)
  if(!chapter)return null
  const section=origin.section&&counterpart(origin.section,chapter.sections,sectionRE)
  if(origin.section&&!section)return null
  const point=origin.point&&section&&counterpart(origin.point,section.points,pointRE)
  if(origin.point&&!point)return null
  return {chapter:chapter.id,section:section?.id||'',point:point?.id||''}
}
