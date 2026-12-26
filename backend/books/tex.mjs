import {createHash} from 'node:crypto'

// Anonymous bitmap fonts have no BaseFont or encoding. These object numbers
// are meaningful ONLY in this exact edition. Values are GBK subfont numbers
// checked against a rendered glyph and its character code for each font.
const bitmapEdition='5db3fb7d9d3f4d50c5b9ced9b7d7104e438dae546f7595761dbef8f0d10a96ce'
// Preserve the actual source for verbatim citations. These annotations
// are tied to the checked edition and never become part of fragment text.
export function annotateEdition(bytes,result){
  if(createHash('sha256').update(bytes).digest('hex')!==bitmapEdition)return
  const checks=[
    [50,'作割线','若 Δy 表示相对 A 的纵坐标增量，B 的纵坐标应为 4 + Δy。可直接代入曲线，用 (2 + Δx)² 表示。'],
    [104,'T(ax + b)','线性换元公式要求 a ≠ 0。证明中 T 与题设记号不一致，应按原函数 F 理解。'],
    [205,'分别投影到两根坐标轴','任一坐标差的绝对值小于或等于两点距离。另一坐标相同时取等号，原页此处的严格小于号应为 ≤。']
  ]
  const points=result.chapters.flatMap(c=>c.sections.flatMap(s=>s.points))
  for(const [page,keyword,note] of checks){
    const hit=result.blocks.find(b=>b.page===page&&b.text.includes(keyword))
    if(hit)points.find(p=>p.id===hit.point).reviewNote={page,note}
  }
}
const bitmapSubfonts={
  1559:37,1565:44,1572:41,1578:37,1587:40,1594:44,1601:41,1607:42,1613:51,1618:45,
  1627:40,1634:41,1639:37,1645:39,1650:48,1655:44,1660:60,1665:40,1671:49,1676:63,
  1681:63,1688:56,1693:64,1718:50,1732:26,1742:54,1763:63,1786:64,1791:50,1796:26,
  1801:61,1820:43,1848:62,1864:55,1891:53,1907:59,1925:49,1948:37,1980:40,2014:44,
  2070:41,2102:46,2123:45,2129:56,2159:58,2178:39,2196:52,2280:48,2307:45,2330:56,
  2348:52,2354:38,2377:60,2403:46,2440:65,2464:42,2501:47,2518:39,2523:57,2528:57,
  2547:51,2571:36,2592:25,2606:60,2611:64,2701:50,2707:57,2713:60,2720:36,2725:63,
  2729:62,2735:43,2742:46,2747:56,2752:45,2757:85,2779:53,2784:59,2790:38,2826:65,
  2847:64,2886:46,2893:25,2898:42,2904:72,2925:55,2930:59,2935:55,2941:40,2946:54,
  2951:52,2956:45,2961:55,2965:49,2970:61,2976:62,2981:55,2988:26,2992:54,2998:59,
  3005:43,3035:48,3042:52,3054:59,3106:61,3153:46,3176:58,3181:53,3186:38,3199:43,
  3205:61,3406:50,3492:36,3497:48,3502:36,3575:77,3596:65,3616:53,3631:46,3635:41,
  3654:44,3670:39,3686:61,3691:37,3698:41,3703:63,3708:43,3716:55,3720:45,3725:59,
  3730:49,3734:40,3743:40,3749:56,3754:52,3758:37,3762:48,3766:58,3771:44,3775:41,
  3779:60,3783:40,3790:55,3795:54,3801:63,3808:43,3817:45,3826:59,3834:62,3841:48,
  3850:60,3856:52,3862:50,3866:40,3877:45,3886:64,3916:50,3929:40,3961:38,3981:61,
  4000:57,4022:45,4093:55,4121:26,4134:64,4143:50,4147:26,4153:63,4170:62,4185:54,
  4203:52,4219:49,4240:48,4263:56,4280:42,4302:59,4320:46,4351:37,4377:58,4395:43,
  4418:60,4442:51,4466:47,4493:63,4500:43,4509:55,4515:59,4524:48,4534:60,4542:36,
  4585:54,4593:58,4600:41,4608:42,4616:51,4620:56,4626:52,4632:58,4638:41,4675:53,
  4706:62,4714:38,4722:65,4728:56,4790:47,4820:57,4843:25,4856:64,4864:57,4868:64,
  4936:61,4943:39,4947:49,4953:61,4959:39,4963:25,4991:49,4998:25,5010:37,5017:44,
  5021:54,5025:48,5029:44,5057:36,5119:26,5124:53,5128:56,5132:60,5136:46,5141:50,
  5145:44,5226:66,5343:53,5348:44,5353:62,5358:65,5371:38,5377:42,5422:46,5451:37,
  5469:54,5473:59,5478:37
}

// Legacy CJK TeX splits GBK into 256-glyph subfonts. A glyph's byte alone
// is not its code point. Restore a ToUnicode map only in the extraction copy.
const subfont=/^gbk(?:song|hei|kai|fs|li|you|yuan|fang|shu)(\d{2})$/i
const hex=(n,width)=>n.toString(16).padStart(width,'0')
export function gbkGlyph(number,byte,decoder=new TextDecoder('gbk')){
  const offset=(number-1)*256+byte
  if(offset<0||offset>=126*190)return ''
  const col=offset%190
  // Valid trailing bytes are 40–7E and 80–FE.
  return decoder.decode(Uint8Array.of(129+Math.floor(offset/190),64+col+(col>=63?1:0)))
}

function unicodeMap(entries) {
  const rows=['/CIDInit /ProcSet findresource begin','12 dict begin','begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /Adobe-Identity-UCS def','/CMapType 2 def',
    '1 begincodespacerange','<00> <FF>','endcodespacerange']
  for(let i=0;i<entries.length;i+=100){
    const group=entries.slice(i,i+100)
    rows.push(group.length+' beginbfchar',...group.map(([byte,char])=>'<'+hex(byte,2)+'> <'+hex(char.codePointAt(0),4)+'>'),'endbfchar')
  }
  return rows.concat('endcmap','CMapName currentdict /CMap defineresource pop','end','end').join('\n')
}

export async function restoreTeX(bytes){
  if(!/\/(?:[A-Z]{6}\+)?gbk(?:song|hei|kai|fs|li|you|yuan|fang|shu)\d\d\b/i.test(Buffer.from(bytes).toString('latin1')))return null
  const {PDFDocument,PDFName,PDFDict}=await import('pdf-lib')
  const pdf=await PDFDocument.load(bytes,{updateMetadata:false})
  const decoder=new TextDecoder('gbk')
  const maps=new Map()
  const known=createHash('sha256').update(bytes).digest('hex')===bitmapEdition
  let restored=0
  for(const [ref,font] of pdf.context.enumerateIndirectObjects()){
    if(!(font instanceof PDFDict)||font.get(PDFName.of('Type'))?.toString()!=='/Font'||font.has(PDFName.of('ToUnicode')))continue
    const bitmap=known&&bitmapSubfonts[ref.objectNumber]
    const name=bitmap?'gbksong'+bitmap:font.get(PDFName.of('BaseFont'))?.toString().replace(/^\/(?:[A-Z]{6}\+)?/,'')
    const matched=subfont.exec(name)
    if(matched)restored++
    if(!maps.has(name)){
      const entries=[]
      if(matched){
        for(let c=0;c<256;c++){
          const value=gbkGlyph(Number(matched[1]),c,decoder)
          if(value&&value!=='�')entries.push([c,value])
        }
      }else if(/^MSAM\d+$/.test(name)){
        entries.push([42,'∵'],[54,'≤'],[62,'≥'])
      }else if(/^(LINE|LCIRCLE)W?\d+$/.test(name)){
        // Drawing primitives (arrowheads, circles) have no textual meaning.
        for(let c=0;c<128;c++)entries.push([c,' '])
      }
      if(!entries.length)continue
      maps.set(name,pdf.context.register(pdf.context.flateStream(unicodeMap(entries))))
    }
    font.set(PDFName.of('ToUnicode'),maps.get(name))
  }
  return restored?await pdf.save({useObjectStreams:false,updateFieldAppearances:false}):null
}

// DVI output positions a numerator and denominator on different baselines.
// Recover simple fractions from the horizontal rules in PDF coordinates.
export function horizontalRules({fnArray,argsArray},ops){
  const bars=[],stack=[]
  let matrix=[1,0,0,1,0,0]
  for(const [i,op] of fnArray.entries()){
    const args=argsArray[i]
    if(op===ops.save)stack.push(matrix)
    if(op===ops.restore)matrix=stack.pop()??matrix
    if(op===ops.transform){
      const [a,b,c,d,e,f]=matrix, [g,h,j,k,x,y]=args
      matrix=[a*g+c*h,b*g+d*h,a*j+c*k,b*j+d*k,a*x+c*y+e,b*x+d*y+f]
    }
    if(op!==ops.constructPath||matrix[1]||matrix[2])continue
    const box=args[2]
    if(box&&box[3]===box[1]&&box[2]>box[0]){
      bars.push([matrix[4]+box[0]*matrix[0],matrix[5]+box[1]*matrix[3],(box[2]-box[0])*matrix[0]])
    }
  }
  return bars
}
function script(text,up){
  if(text==='′'||text==='′′')return text
  if(/^[0-9+−]+$/.test(text))return [...text].map(c=>(up?'⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻':'₀₁₂₃₄₅₆₇₈₉₊₋')['0123456789+−'.indexOf(c)]).join('')
  return (up?'^':'_')+(text.length===1?text:'{'+text+'}')
}

function compose(parts){
  const base=Math.max(...parts.map(p=>p.size))
  const baselines=parts.filter(p=>p.size>=.9*base).map(p=>p.y).sort((a,b)=>a-b)
  const y=baselines[Math.floor((baselines.length-1)/2)]
  let out='',right=0
  for(let i=0;i<parts.length;i++){
    const p=parts[i]
    let text=p.text
    if(out&&p.size<base*.86){
      while(!parts[i].suffix&&parts[i+1]?.size<base*.86&&Math.abs(p.y-parts[i+1].y)<1.25)text+=parts[++i].text
      text=script(text,p.y>y+.5)
    }else if(out&&(p.x-right>base*.19||p.fraction||parts[i-1]?.fraction||/(?:sin|cos|tan|log|ln)$/.test(out)))out+=' '
    out+=text+(parts[i].suffix||'')
    right=parts[i].end
  }
  return out
}
const wrap=s=>/^(?:[a-zA-Zα-ω]|\d+)$/.test(s)?s:'('+s+')'
function fractions(items,bars,base){
  // Fold innermost rules first. Do not use a radical's overbar as a fraction.
  if(bars.length>1500||items.length>12000)return
  for(const [x,y,w] of bars.sort((a,b)=>a[2]-b[2])){
    if(w<base*.25)continue
    const inside=p=>p.x>=x-.9&&p.x+p.width*.5<x+w&&Math.abs(p.y-y)<1.6*base
    const radical=items.findIndex(p=>p.text==='√'&&Math.abs(p.end-x)<1.1&&Math.abs(p.y-y)<.5*base)
    if(radical>=0){
      let end=radical+1
      while(end<items.length&&items[end].x+items[end].width*.5<x+w&&items[end].x>=x-.9&&Math.abs(items[end].y-y)<2.4*base)end++
      if(end>radical+1){
        items[radical].text='√('
        items[end-1].suffix=(items[end-1].suffix||'')+')'
      }
      continue
    }
    const top=items.findIndex(p=>inside(p)&&p.y>y+.055*base&&p.y<y+base)
    if(top<0)continue
    let start=top,mid=top,end
    while(start&&inside(items[start-1])&&items[start-1].y>y)start--
    if(items[start-1]?.text==='√'&&Math.abs(items[start-1].y-y)<base*.4)continue
    while(mid<items.length&&inside(items[mid])&&items[mid].y>=y-.1*base)mid++
    end=mid
    while(end<items.length&&inside(items[end])&&items[end].y<y-.1*base)end++
    if(mid===end||!items.slice(mid,end).some(p=>p.y<y-.4*base))continue
    const num=items.slice(start,mid),den=items.slice(mid,end)
    if([...num,...den].some(p=>/\p{Script=Han}/u.test(p.text)))continue
    const size=Math.max(...num.concat(den).map(p=>p.size))
    const text=wrap(compose(num))+'/'+wrap(compose(den))
    items.splice(start,end-start,{text,x,y:y-size*.25,size,width:w,end:x+w,fraction:true})
  }
}

// Use TeX's logical content order. A superscript, fraction, limit or large
// delimiter can move vertically within a line without starting a paragraph.
export function texLines(raw,bars){
  // Extension-font pieces for tall delimiters use Adobe's private area.
  // Count each delimiter once. Otherwise a large system of equations can
  // trip the low-quality-text detector and be replaced with lossy OCR.
  const delimiters={'\uf8eb':'(','\uf8ee':'[','\uf8f1':'{','\uf8f6':')','\uf8f9':']','\uf8fc':'}'}
  const items=raw.filter(i=>i.str?.trim()).map(i=>({
    text:i.str.trim().replace(/[\uf8eb-\uf8fe]/g,c=>delimiters[c]??''),
    size:i.height,x:i.transform[4],y:i.transform[5],width:i.width,end:i.transform[4]+i.width
  })).filter(i=>i.text)
  const sizes=items.map(i=>i.size).sort((a,b)=>a-b)
  const base=sizes[Math.floor(sizes.length*.7)]||9
  fractions(items,bars,base)
  const lines=[]
  let parts=[]
  function flush(){
    if(!parts.length)return
    const {x,y}=parts[0]
    const text=compose(parts)
    lines.push({text,x,y,size:Math.max(...parts.map(p=>p.size)),tex:true})
    parts=[]
  }
  for(const p of items){
    const prev=parts.at(-1)
    if(prev&&(p.x<prev.x-base*.9||Math.abs(p.y-prev.y)>base*2.4||
      (p.x<prev.end+base*.1&&p.y<prev.y-base*.99&&p.size>=base*.86&&prev.size>=base*.86)||
      (p.size>base*1.16&&Math.abs(p.y-prev.y)>base*1.3)))flush()
    parts.push(p)
  }
  flush()
  const result=[]
  const margin=Math.min(...lines.filter(l=>/^\d+\.\s/.test(l.text)).map(l=>l.x))
  for(const line of lines){
    if(/^0 x$/.test(line.text))line.text='[数轴图，见原页]'
    const prev=result.at(-1)
    if(prev?.text==='[数轴图，见原页]'&&line.x>margin+base*5&&/^[\d −+./a-]+$/.test(line.text))continue
    if(prev&&/^第.+章/.test(prev.text)&&prev.size>base*1.35&&prev.size===line.size&&!/^(?:第|§)/.test(line.text)){
      prev.text+=line.text
      continue
    }
    if(line.x<=margin+base&&/^\d+\.\s/.test(line.text))line.numbered=true
    result.push(line)
  }
  return result
}
