// The directory is ordered by logical page. Damaged scans can point to
// another copy of the same page later in the PDF. Render each source once.
export function pageSequence(total,aliases={}){
 return Array.from(new Set(Array.from({length:total},(_,i)=>aliases[i+1]??i+1)))
}
export function pageLocation(book,page,scope={}){
 const logical=Number(Object.entries(book.pageAliases||{}).find(([,n])=>n===page)?.[0]??page)
 const covers=s=>s.from<=logical&&logical<=s.to
 const c=book.chapters.findLast(covers)
 if(!c)return {book:book.id,page,chapter:(logical<book.chapters[0].from?book.chapters[0]:book.chapters.at(-1)).id,section:'',point:'',outside:true}
 // Prefer the new section on a page that also concludes the last section.
 const s=c.sections.findLast(covers)
 const sameChapter=c.id===scope.chapter
 const point=s?.points?.find(p=>p.id===scope.point&&covers(p))
 return {book:book.id,page,chapter:c.id,section:sameChapter&&scope.section===''?'':s?.id||'',point:point?.id||''}
}

export const gap=18
export function pageMetrics(pages,width,ratios,heights){
 let top=0
 const rows=pages.map((page,index)=>{
  const height=heights?heights[page]||Math.max(260,width):Math.ceil((ratios[page]||Math.SQRT2)*width)
  const row={page,index,top,height}
  top+=height+gap
  return row
 })
 return {rows,height:top-gap}
}
export function rowAt(rows,y){
 let lo=0,hi=rows.length-1
 while(lo<hi){
  const mid=Math.ceil((lo+hi)/2)
  if(rows[mid].top-gap/2<=y)lo=mid
  else hi=mid-1
 }
 return rows[lo]
}
export function visibleWindow(rows,top,height){
 const first=rowAt(rows,top).index
 const last=rowAt(rows,top+height).index
 return [Math.max(0,first-1),Math.min(rows.length,last+2)]
}
