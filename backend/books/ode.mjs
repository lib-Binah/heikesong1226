// Verified directory for these two scans only. Coordinates are PDF pages,
// not printed folios. All passages still come from the uploaded documents.
export const mainHash='962f6d0e9a155ab6fecd2d5bcf79d951c170ee213b3f61708c8b40b59469d546'
export const answersHash='3add630561d539a414fa437c8d86d5e8ae73d9f2a81afec99b8968a17ce3cb8a'
const chapters=['绪论','一阶微分方程的初等解法','一阶微分方程的解的存在定理','高阶微分方程','线性微分方程组','非线性微分方程','一阶线性偏微分方程','边值问题']
const sections=[
  ['1.1',12,0,'常微分方程模型'],['1.2',18,1,'常微分方程基本概念和学习常微分方程的重要性'],
  ['2.1',26,6,'变量分离方程与变量变换'],['2.2',37,11,'线性微分方程与常数变易法'],
  ['2.3',42,19,'恰当微分方程与积分因子'],['2.4',53,26,'一阶隐式微分方程与参数表示'],
  ['3.1',62,37,'解的存在唯一性定理与逐步逼近法'],['3.2',72,43,'解的延拓和解对初值的连续性与可微性'],
  ['3.3',74,45,'奇解'],['3.4',79,50,'数值解'],
  ['4.1',84,51,'线性微分方程的一般理论'],['4.2',93,57,'常系数线性微分方程的解法'],['4.3',107,65,'高阶微分方程的降阶和幂级数解法'],
  ['5.1',120,72,'线性微分方程组的一般理论'],['5.2',135,83,'常系数线性微分方程组'],['5.3',148,92,'拉普拉斯变换'],
  ['6.1',157,97,'稳定性、李雅普诺夫稳定性与 V 函数'],['6.2',168,101,'定性、奇点、极限环及平面图貌'],['6.3',183,105,'哈密顿方程、孤立子和混沌'],
  ['7.1',193,109,'首次积分和求解常微分方程组'],['7.2',200,112,'一阶线性偏微分方程的解法'],
  ['7.3',205,114,'柯西问题'],['7.4',210,117,'李群分析与对称'],
  ['8.1',219,120,'边值问题的可解性和待定系数法'],['8.2',225,122,'格林函数'],['8.3',228,126,'本征值和本征函数']
]
const appendix=new Map([[236,'附录 A 常微分方程模型'],[244,'附录 B 相关知识与补充说明'],[252,'附录 C 数学软件在常微分方程中的应用'],[257,'索引及数字资源']])
const numerals='一二三四五六七八'
export function edition(hash){
  if(hash!==mainHash&&hash!==answersHash)return null
  const answer=hash===answersHash
  const starts=new Map(sections.map(([id,a,b,name])=>[answer?b:a,{id,name}]))
  let inExercises=answer
  return {
    skip(n){return answer?n>128:n<12||n===61||n>261},
    // Use the second copy only where the first copy has damaged streams.
    // Keep the first copy's pagination for browsing, and cite the actual PDF page.
    sourcePage(n){return answer&&((n>=15&&n<=22)||n===97||n===128)?n+129:n},
    notice:answer?'按印刷页 93–220 建立一次索引。目录沿用前半册页码。受损的第 15–22、97、128 页分别采用同一 PDF 的第 144–151、226、257 页，引用直接指向可读页。':'按原目录整理正文和附录。第 61 页无法读取，第 60–72 页附近的扫描内容及页码可能有缺损或偏移，请核对原件。',
    format(n,raw){
      const list=[]
      for(const {text} of raw){
        const t=text.trim().replace(/(?<=\p{Script=Han})\s+(?=\p{Script=Han})/gu,'')
        if(t)list.push(t)
      }
      if(!answer&&/^(?:[■!！I|1]*第[一二三四五六七八]章.{1,32}|[!＊*$§8]*[1-8]\.[1-4](?!\.)[\u4e00-\u9fff].{0,30})$/u.test(list[0])&&n!==12)list.shift()
      if(list.length&&/^[.。，·•\s]*\d{1,3}[.。，·•\s]*$/.test(list.at(-1)))list.pop()
      const start=starts.get(n)
      let at=-1
      if(start){
        const prefix=answer?'^.{0,3}习[.．]?题[.．]?':'^[!＊*$§8S]*'
        const re=new RegExp(prefix+start.id.replace('.','[.．]')+'(?![.．0-9])')
        for(let i=0;i<list.length;i++){
          const s=list[i].replace(/\s/g,'')
          if(s.length<42&&re.test(s)){at=i;break}
        }
        if(at<0&&answer)at=list.findIndex(t=>/^习\s*题$/.test(t))
        if(at<0)at=0
        if(start.id.endsWith('.1')||n===1)at=0
      }
      const result=[]
      if(appendix.has(n)&&!answer){
        result.push({level:1,text:appendix.get(n)},{level:2,text:appendix.get(n)})
        inExercises=false
      }
      for(const [i,text] of list.entries()){
        if(i===at&&start){
          const number=Number(start.id.charAt(0))
          if(start.id.endsWith('.1')||n===1)result.push({level:1,text:'第'+numerals[number-1]+'章 '+chapters[number-1]})
          result.push({level:2,text:'§'+start.id+' '+start.name})
          inExercises=answer
        }
        if(start&&text.length<42&&(text.includes(start.name)||text.replace(/\s/g,'').includes('习题'+start.id)&&answer))continue
        if(/^第[一二三四五六七八]章.{0,30}$/.test(text)||chapters.includes(text))continue
        if(!answer&&/^习[.．]?题[.．]?\s*[1-8]\s*[.．]\s*[1-4]/.test(text)){inExercises=true;continue}
        if(!answer&&n===60&&/^1[.．]\s*求下列方程/.test(text))inExercises=true
        if(!answer&&/^本章学习要点/.test(text))inExercises=false
        const label=text.match(/^(\d\.\d\.\d)\s*(.{1,32})$/)
        if(!inExercises&&label)result.push({text,level:3})
        result.push({text:inExercises?text.replace(/^[*＊]\s*(?=\d+[.．])/,''):text,locked:true,exercise:inExercises})
      }
      return result
    }
  }
}
