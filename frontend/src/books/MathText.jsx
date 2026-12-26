import React from 'react'
import 'katex/dist/katex.min.css'

// Load KaTeX only on pages containing delimited math. All other text, including
// malformed formulas from OCR, stays in ordinary React text nodes.
const Formula=React.lazy(async()=>{
 const {default:katex}=await import('katex')
 return {default:React.memo(function Formula({source,display}){
   const width=source.startsWith('$')&&!display?1:2
   const tex=source.slice(width,-width).trim()
   if(!tex)return source
   try{
     const markup=katex.renderToString(tex,{displayMode:display,trust:false,throwOnError:true,strict:'ignore',maxSize:20,maxExpand:500})
     return <span className={display?'bookFormula display':'bookFormula'} dangerouslySetInnerHTML={{__html:markup}}/>
   }catch{return source}
 })}
})
export function MathText({text,covered}){
 if(!text)return null
 const tokens=text.split(/(?<!\\)(\$\$[\s\S]+?(?<!\\)\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?!\$)(?:\\.|[^$\\\n])+\$(?!\d))/g)
 let offset=0
 return tokens.map((source,k)=>{
   if(!source)return null
   const start=offset
   if(covered)offset+=source.replace(/\s/g,'').length
   if(k%2){
     const display=source.startsWith('$$')||source.startsWith('\\[')
     const formula=<React.Suspense key={k} fallback={source}><Formula source={source} display={display}/></React.Suspense>
     // Highlight a cited formula as a unit, never insert tags into TeX.
     if(covered)for(let i=start;i<offset;i++)if(covered.has(i))return <mark key={k}>{formula}</mark>
     return formula
   }
   if(!covered)return source
   let i=start
   const parts=[]
   for(const char of source){
     const marked=covered.has(i)
     if(marked!==parts.at(-1)?.marked)parts.push({marked,text:''})
     parts.at(-1).text+=char
     if(!/\s/.test(char))i+=char.length
   }
   return parts.map((s,j)=>s.marked?<mark key={j}>{s.text}</mark>:s.text)
 })
}
