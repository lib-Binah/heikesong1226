// Preserve a page-level source for every fragment, even when a definition spans pages.
const number='[0-9一二三四五六七八九十百零〇两]+'
const chapterRE=new RegExp('^(?:第\\s*'+number+'\\s*(?:单元|[章篇讲课编部])|chapter\\s+[0-9ivx]+\\b|unit\\s+\\d+\\b|模块\\s*'+number+')','i')
const sectionRE=new RegExp('^(?:第\\s*'+number+'\\s*节|section\\s+\\d+|§\\s*\\d+|[一二三四五六七八九十]+[、.]|本章小结|章末小结|本节小结|本章总结|小结$|习题\\s*\\d|复习题)','i')
const dotEntry=/[.．…·]{3,}\s*\d+\s*$/
const topicRE=/^(?:【[^】]{1,32}】|知识点|要点|重点|定义|定理|引理|性质|推论|例题|例\s*\d|概念|公式|方法|规律|注意事项|练习题|示例[一二三四五六七八九十\d]+|例\s*[一二三四五六七八九十]|[（(][一二三四五六七八九十0-9]+[)）]|[A-Z][.、]\s)/
// Normalize compatibility radicals from embedded Chinese fonts without
// flattening superscripts, subscripts or other mathematical notation.
const tidy=s=>s.replace(/[\u2f00-\u2fd5\ufb00-\ufb06]/g,c=>c.normalize('NFKC'))
  .replace(/[\u0000-\u0008\u000b\f\u000e-\u001f\ufffd]/g,'').replace(/\s+/g,' ').replace(/(?<=\p{Script=Han}) (?=\p{Script=Han})/gu,'').trim()
const joinLines=(a,b)=>a+(a&&/[a-z0-9]$/i.test(a)&&/^[a-z0-9]/i.test(b)?' ':'')+b
const clip=s=>s.length>34?s.slice(0,32)+'…':s
function heading(item,base) {
  if(item.locked)return null
  const s=item.text.normalize('NFKC').trim()
  if(!s||s.length>85||dotEntry.test(s))return null
  if(item.level)return item.level
  if(/^#{1,3}\s/.test(s))return s.match(/^#+/)[0].length
  if(/[。！？；;]$/.test(s))return null
  if(chapterRE.test(s)&&(!item.tex||item.size>=base*1.17))return 1
  if(sectionRE.test(s))return 2
  if(item.tex)return null
  if(/^\d{1,3}\.\d{1,3}\.\d+(?:[. ]|\p{Script=Han})/u.test(s))return 3
  if(/^\d{1,3}[.-]\d{1,3}(?:\s+|(?=\p{Script=Han}))/u.test(s)&&!/[=％%]/.test(s))return 2
  if(/^\d{1,2}[、.]\s*\D/.test(s)&&item.size>=base*1.16)return 2
  if(item.size>=base*1.6&&s.length<36&&!/[=+÷×]/.test(s))return 1
  if(item.size>=base*1.24&&s.length<40&&!/[=+÷×]/.test(s))return 2
  return null
}

function cleanPages(pages) {
  const repeats=new Map(), sizes=[]
  for (const page of pages) {
    page.lines=page.lines.map(line=>({...line,text:tidy(line.text)})).filter(line=>line.text)
    const tail=page.lines.slice(-2).map(l=>l.text.replace(/\s/g,''))
    if(/^第页[，,]?共页$/.test(tail[0])&&/^\d+$/.test(tail[1]))page.lines.splice(-2)
    for(const [i,line] of page.lines.entries()){
      if(line.size&&line.text.length>6)sizes.push(line.size)
      if((i<2||i>=page.lines.length-2)&&line.text.length<45){
        const key=line.text
        if(!repeats.has(key))repeats.set(key,new Set())
        repeats.get(key).add(page.page)
      }
    }
  }
  sizes.sort((a,b)=>a-b)
  const base=sizes[Math.floor(sizes.length*.45)]||12
  for(const page of pages){
    page.lines=page.lines.filter(({text},i,lines)=>{
      if(dotEntry.test(text))return false
      if(i>=2&&i<lines.length-2)return true
      if((!i||i===lines.length-1)&&/^(?:[-—· ]*)?(?:第\s*)?\d{1,5}(?:\s*页)?(?:\s*[-—·]*)?$/.test(text))return false
      const hits=repeats.get(text)
      if(hits?.size>=Math.max(3,pages.length*.48)&&!topicRE.test(text)){
        if(chapterRE.test(text)||sectionRE.test(text))return page.page===hits.values().next().value
        return false
      }
      return true
    })
  }
  return base
}

function splitLong(text) {
  const parts=[]
  while(text.length>340){
    const head=text.slice(0,340)
    let offset=Math.max(...['。','！','？','；','. ','; ','\n'].map(v=>head.lastIndexOf(v)))+1
    if(offset<155)offset=Math.max(head.lastIndexOf('，')+1,head.lastIndexOf(' ')+1,270)
    if(/[\uD800-\uDBFF]/.test(text[offset-1]))offset++
    parts.push(text.slice(0,offset).trim())
    text=text.slice(offset).trim()
  }
  if(text)parts.push(text)
  return parts
}

function topicName(text) {
  const marked=text.match(/^【([^】]+)】/)?.[1]
  const label=text.split(/[：:。！？；;，,\n]/)[0].trim()
  return clip(marked?.trim()||label||text)
}

function exerciseName(text){
  const label=text.replace(/^(?:证明|试证|求解)[：:]\s*/,'').split(/[。！？；;，\n]/)[0]
  return clip(label.replace(/[：:]$/,'')||text)
}

export function segment(pages,title) {
  const base=cleanPages(pages)
  const chapters=[], blocks=[], notice=[]
  let chapter,section,point,pid=0,sid=0,buffer='',page=1,recognized=0
  const exercise=/^(?:第\s*(\d{1,3})\s*题|(\d{1,3})[.．、](?!\d))\s*(.+)/
  const exerciseBook=pages.some(p=>p.lines.some(l=>/^(?:解答?|证明|答案|解析)\s*[：:]/.test(l.text)))
  const margin=Math.min(...pages.flatMap(p=>p.lines.filter(l=>l.numbered).map(l=>l.x)))
  function startChapter(label){
    chapter={id:'c'+(chapters.length+1),title:label,sections:[]}
    chapters.push(chapter);section=null;point=null
  }
  function startSection(label){
    if(!chapter)startChapter('教材正文')
    section={id:'s'+(++sid),title:label,points:[]}
    chapter.sections.push(section);point=null
  }
  function startPoint(label) {
    if(!section)startSection(chapter?(exerciseBook?'本章习题':'本章导读'):'正文')
    point={id:'p'+(++pid),title:label}
    section.points.push(point)
  }
  function flush(){
    if(!buffer)return
    if(!point)startPoint(topicName(buffer))
    for(const text of splitLong(buffer)){
      if(!text)continue
      for(const node of [chapter,section,point]){
        node.from??=page;node.to=page;node.count=(node.count||0)+1
      }
      blocks.push({id:blocks.length+1,chapter:chapter.id,section:section.id,point:point.id,page,text})
    }
    buffer=''
  }
  for(const sheet of pages) {
    page=sheet.page
    if(!sheet.lines.length)continue
    if(sheet.toc){notice.push('第 '+page+' 页的目录未参与检索'); continue}
    if(page===1&&pages[1]?.toc&&sheet.lines.length<=10&&!sheet.lines.some(line=>chapterRE.test(line.text))){
      startChapter('封面')
      chapter.cover=true
      startSection('封面信息')
      buffer=sheet.lines.map(l=>l.text).join('\n')
      flush()
      chapter=section=point=null
      continue
    }
    if(!recognized&&section&&page-section.from>=5)startSection('第 '+page+' 页起')
    const lines=sheet.lines
    for(const [idx,line] of lines.entries()){
      const {text}=line
      const numbered=(line.exercise??exerciseBook)&&text.match(exercise)
      if(numbered&&(!line.size||line.size<=base*1.14)&&(!line.tex||line.x<margin+base*1.5)){
        flush()
        const prefix='第 '+(numbered[1]||numbered[2])+' 题 · '
        const existing=section?.points.find(p=>p.exercise&&p.title.startsWith(prefix))
        if(existing)point=existing
        else{
          startPoint(prefix+exerciseName(numbered[3]))
          point.exercise=true
        }
        buffer=(existing?'解答\n':'')+text
        continue
      }
      const level=heading(line,base)
      const label=text.replace(/^#+\s*/,'')
      if(level){
        flush()
        if(level===1){if(chapter?.title!==label)startChapter(label)}
        else if(level===2){if(section?.title!==label)startSection(label)}
        else startPoint(label)
        if(level<3)recognized++
        continue
      }
      if(line.tex&&section&&!point&&/^[计利求证试].{2,50}[：:]$/.test(text)&&/^\(1\)/.test(lines[idx+1]?.text)){
        startPoint(topicName(text))
        point.exercise=true
      }
      const topic=!point?.exercise&&(!line.locked||/^(?:定义|定理|例\s*\d|引理|本章学习要点)/.test(text))&&(topicRE.test(text)||/^[^，。；：:]{2,18}[：:]\s*[^/]/.test(text))
      const previous=lines[idx-1]
      if(topic||line.gap>base*1.1||buffer.length>285||(buffer&&/[。！？.!?]$/.test(previous?.text)&&buffer.length>=110)){
        flush()
        if(topic)startPoint(topicName(text))
        else if(point&&!point.exercise&&point.count>=3)point=null
      }
      buffer=buffer&&point?.exercise?buffer+'\n'+text:line.sameRow&&buffer?buffer+' | '+text:joinLines(buffer,text)
    }
    flush()
  }
  for(const c of chapters){
    c.sections=c.sections.filter(s=>s.count)
    for(const s of c.sections)s.points=s.points.filter(p=>p.count)
  }
  if(!recognized)notice.push('没有识别到常规标题，已按正文和页码分组。')
  const catalog=chapters.filter(c=>c.count)
  return {title,chapters:catalog,blocks,notice}
}

export function blockLabels(chapters){
  const labels=new Map()
  for(const c of chapters)for(const s of c.sections)for(const p of s.points)
    labels.set(p.id,{chapterTitle:c.title,sectionTitle:s.title,topic:p.title,...(p.reviewNote?{reviewNote:p.reviewNote}:{})})
  return labels
}
export function markdown(book,blocks){
  const labels=blockLabels(book.chapters)
  const lines=['# '+book.title]
  let last={}
  for(const b of blocks){
    const meta=labels.get(b.point)
    if(b.chapter!==last.chapter)lines.push('## '+meta.chapterTitle)
    if(b.section!==last.section)lines.push('### '+meta.sectionTitle)
    if(b.point!==last.point)lines.push('#### '+meta.topic)
    if(meta.reviewNote?.page===b.page&&(last.page!==b.page||last.point!==b.point))
      lines.push('> 平台校注（非教材原文）　'+meta.reviewNote.note)
    lines.push('<!-- PDF page '+b.page+' · block '+b.id+' -->\n'+b.text)
    last=b
  }
  return lines.join('\n\n')+'\n'
}
