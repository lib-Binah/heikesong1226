import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {PDFDocument} from 'pdf-lib'
import {Library} from '../backend/books/store.mjs'
import {retrieve} from '../backend/books/retrieval.mjs'

// Human-authored relevance judgments. Each expected phrase is a required
// source, not an alternative answer. No label is passed to the retriever.
const cases=[
 ['c1','一段时间内要用什么作分母？',['自变量的增量不能为零']],
 ['c1','过曲线上两个不同位置的直线怎么称呼？',['叫割线']],
 ['c1','水库每小时涨了多少米？',['平均每小时上升两米']],
 ['c1','两辆汽车哪辆跑得更快？',['甲车平均每小时三十公里']],
 ['c1','天气变冷的例子里温度每小时怎么变化？',['每小时负二摄氏度']],
 ['c1','某一时刻的速度和一段时间平均快慢有什么关系？',['时间区间逐渐缩短']],
 ['c1','从两边靠近某一点需要满足什么才可导？',['极限都存在且相等']],
 ['c1','图像向右下方倾斜，导数是正还是负？',['向下倾斜时斜率为负']],
 ['c1','平移图像会改变倾斜程度吗？',['整条曲线竖直平移']],
 ['c1','导数为零是否足以说明那里有极值？',['无法断定该点一定取得极值']],
 ['c1','跨页例题的切点坐标和纵截距分别是多少？',['横坐标为二','负一是纵截距']],
 ['c1','如何检查求出的直线有没有算对？',['代回得到的直线方程']],
 ['c1','如何比较汽车快慢？另外水库涨幅怎样计算？',['只看路程长短','水位上升六米']],
 ['c2','幂函数求导到底用哪个指数乘原系数？',['原来的指数乘原系数']],
 ['c2','四次项求导为什么不能用二乘三？',['二乘四，即八']],
 ['c2','五次多项式求导后几次？',['求导后就是四次多项式']],
 ['c2','求导后一次项变成什么？',['一次项的导数等于']],
 ['c2','多个函数相加如何求导？',['分别求出每一项的导数']],
 ['c2','加一个固定的数对导函数有影响吗？',['常数项的导数为零']],
 ['c2','为什么漏写负号会导致计算结果大了？',['漏掉原式中的减号']],
 ['c2','怎样检查有没有漏掉某项？',['依次做记号']],
 ['c2','求切点高度时用哪个函数？',['切点的纵坐标应把横坐标代入原函数']],
 ['c2','求两点切线斜率差为什么不能直接用高度差？',['相减得到的是高度差']],
 ['c2','一次项的导数是什么？另外怎样计算两处斜率之差？',['一次项的导数等于','先后顺序相减']],
]
// Optional local benchmark. This third-party document is not distributed.
const handbookPath=new URL('../doc/Memorax黑客松-赛道命题手册 1216.pdf',import.meta.url)
const handbook=[
 [3,'怎样通过空实现来证明记忆是承重墙？',['如果产品直接不成立']],
 [3,'怎样解决在团队中共享信息的权限边界？',['个人记忆与共享记忆分域管理']],
 [7,'学习搭子应该记住什么？',['错题、薄弱科目、考试日期与学习习惯']],
 [7,'T2 赛道的画像字段数量建议是多少？',['10-20 项']],
 [19,'记忆核心性在总分里占多少？',['记忆核心性 30%']],
 [19,'哪些行为属于比赛红线？',['伪造「实测数据」']],
 [20,'首日没有历史时，赛前建议预置多少天的数据？',['7-30 天的历史']],
 [20,'如何避免检索到过多噪声？',['不做抽取，检索全是噪声','三条相关记忆胜过三十条']],
 [21,'从哪里申请 API Key 和配额？',['官网注册 MemoraX 账号即可获取']],
 [22,'演示视频最长可以录多久？',['演示视频 10 分钟以内']],
 [22,'提交的记忆说明卡要写哪些内容？',['记什么、怎么取、如何治理']],
]

async function checkHandbook(db){
  const pdf=await readFile(handbookPath)
  const {book}=await db.import(pdf,'手册')
  const chapters=book.chapters.filter(c=>!c.cover)
  assert.deepEqual(chapters.map(c=>c.from),[3,4,5,7,9,11,13,15,17,19,20,22])
  const info=db.health(book.id)
  assert.equal(info.indexedPages,21)
  assert.ok(info.ready&&info.intact)
  console.log('手册',info)
  let denseFirst=0,hybridFirst=0,complete=0
  for(const [page,question,expected] of handbook){
    const chapter=chapters.find(c=>page>=c.from&&page<=c.to)
    const scope=db.scope(book.id,{chapter:chapter.id})
    const rows=db.rows(scope)
    const required=expected.map(phrase=>rows.find(b=>b.page===page&&b.text.includes(phrase))?.id)
    assert.ok(required.every(Boolean),'缺少指定页的原文 '+question)
    const r=await retrieve(db,scope,question)
    denseFirst+=Number(required.includes(r.dense[0]))
    hybridFirst+=Number(required.includes(r.hits[0]?.id))
    const success=!r.weak&&required.every(id=>r.context.some(b=>b.id===id&&b.page===page))
    complete+=Number(success)
    console.log(success?'✓':'×',question,'第',page,'页，期望',required,'得到',r.context.map(b=>b.id))
  }
  console.log({queries:handbook.length,denseFirst,hybridFirst,completeContext:complete})
  assert.equal(complete,handbook.length)
  return book.id
}

// Exercise cross-book filtering even in a fresh clone with only the sample PDF.
async function checkIsolation(db,book){
  const doc=await PDFDocument.create()
  const phrase='Ocean tides follow the gravitational pull of the Moon and the Sun.'
  doc.addPage().drawText(phrase,{x:40,y:700,size:12})
  const {book:second}=await db.import(await doc.save(),'Tides')
  const other=db.scope(second.id,{chapter:'all'})
  assert.ok(db.rows(other).some(b=>b.text.includes('Ocean tides')))
  const scope=db.scope(book.id,{chapter:'c1'})
  const result=await retrieve(db,scope,phrase)
  assert.equal(result.searched,db.rows(scope).length)
  assert.ok([...result.hits,...result.context].every(b=>!b.text.includes('Ocean tides')))
  db.remove(second.id)
}
const dir=await mkdtemp(join(tmpdir(),'learnmind-retrieval-'))
const path=join(dir,'index.sqlite')
let db
try{
  db=new Library(path)
  const bytes=await readFile(new URL('../output/pdf/learnmind-sample.pdf',import.meta.url))
  const {book}=await db.import(bytes,'微积分入门')
  assert.deepEqual(book.chapters.map(c=>c.sections.length),[3,4])
  assert.equal(book.count,28)
  assert.equal(book.points,27)
  assert.equal((await db.import(bytes,'副本')).duplicate,true)
  db.close()
  db=new Library(path)
  const info=db.health(book.id)
  assert.ok(info.ready&&info.intact)
  assert.equal(info.indexedPages,7)
  const md=db.file(book.id,'markdown')
  const all=book.chapters.flatMap(chapter=>db.rows(db.scope(book.id,{chapter:chapter.id})))
  for(const b of all)assert.ok(md.includes(b.text))
  console.log('重开数据库后通过校验',info)
  let dense=0,hybrid=0,complete=0,first=0,denseFirst=0,totalContext=0
  for(const [chapter,q,required] of cases){
    const scope=db.scope(book.id,{chapter})
    const ids=required.map(word=>all.find(b=>b.text.includes(word))?.id)
    assert.ok(ids.every(Boolean),'缺少原文 '+q)
    const r=await retrieve(db,scope,q)
    const top=r.hits.map(h=>h.id)
    const context=r.context.map(h=>h.id)
    totalContext+=context.length
    assert.ok(context.length<=10&&r.chars<=3200)
    assert.ok(r.context.every(h=>h.chapter===chapter))
    const has=(candidates)=>ids.every(x=>candidates.includes(x))
    dense+=Number(has(r.dense.slice(0,3)))
    denseFirst+=Number(ids.includes(r.dense[0]))
    first+=Number(ids.includes(top[0]))
    hybrid+=Number(has(top.slice(0,3)))
    const success=has(context)&&!r.weak
    complete+=Number(success)
    console.log(success?'✓':'×',q,'期望',ids.join(','),'向量',r.dense.slice(0,3).join(','),'混合',top.slice(0,3).join(','),r.weak?'低相关':'')
  }
  console.log({queries:cases.length,denseFirst,denseTop3:dense,hybridFirst:first,hybridTop3:hybrid,completeContext:complete,totalContext})
  assert.ok(dense>=22&&hybrid>=22&&first>=19,'检索排名出现回退')
  await checkIsolation(db,book)
  if(existsSync(handbookPath)){
    const otherId=await checkHandbook(db)
    assert.equal(db.list().length,2)
    const other=await retrieve(db,db.scope(book.id,{chapter:'c1'}),'学习搭子应该记住什么？')
    assert.ok(other.context.every(b=>!b.text.includes('学习搭子')))
    db.remove(otherId)
  }else console.log('未提供本地赛道手册，跳过手册专项检查。已验证跨教材隔离。')
  const isolated=db.scope(book.id,{chapter:'c1',section:'s1'})
  const off=await retrieve(db,isolated,'导数的存在需要左右极限相同吗？')
  assert.equal(off.searched,6)
  assert.equal(off.weak,true)
  assert.deepEqual(off.context,[])
  assert.ok(off.hits.every(b=>b.section==='s1'&&b.page<=2))
  assert.ok(off.context.every(b=>b.section==='s1'&&b.page<=2))
  assert.ok(!off.context.some(b=>b.text.includes('左、右两侧')))
  const section=db.scope(book.id,{chapter:'c1',section:'s2',point:'p12'})
  const cross=await retrieve(db,section,'截距')
  assert.deepEqual(cross.context.map(h=>h.page),[3,4])
  const detail=await retrieve(db,db.scope(book.id,{chapter:'c1',section:'s2'}),'跨页例题中的截距是多少')
  assert.deepEqual(detail.context.map(h=>h.id),[12,13])
  const overview=await retrieve(db,db.scope(book.id,{chapter:'c1'}),'本章有哪些要点？')
  assert.equal(new Set(overview.context.map(b=>b.section)).size,3)
  for(const q of ['染料怎样给衣服上色？','哪种乐器适合演奏古典乐？','恐龙在什么时候灭绝？']){
    assert.equal((await retrieve(db,isolated,q)).weak,true,'未标记无关问题 '+q)
  }
  assert.throws(()=>db.scope(book.id,{chapter:'c1',section:'s4'}))
  assert.throws(()=>db.scope(book.id,{chapter:'c1',section:'s1',point:'p12'}))
  db.db.prepare('UPDATE fragments SET embedding=(SELECT embedding FROM fragments WHERE book=? AND id=2) WHERE book=? AND id=1').run(book.id,book.id)
  const corrupt=db.health(book.id)
  assert.equal(corrupt.valid,book.count)
  assert.equal(corrupt.intact,false)
  assert.equal(corrupt.ready,false)
  await assert.rejects(()=>retrieve(db,isolated,'平均速度'),/索引不完整/)
  db.db.prepare('delete from fragments where book=? and id=1').run(book.id)
  assert.equal(db.health(book.id).ready,false)
  await assert.rejects(()=>retrieve(db,isolated,'平均速度'),/索引不完整/)
  await db.import(bytes,book.title,()=>{},book.id)
  assert.equal(db.health(book.id).ready,true)
  db.remove(book.id)
  assert.equal(db.db.prepare('SELECT count(*) AS n FROM fragments').get().n,0)
  console.log('同页隔离、跨页定位、无关查询、索引缺损、重建与删除已通过')
  assert.equal(complete,cases.length,'最终上下文遗漏必需证据')
}finally{
  db?.close()
  await rm(dir,{recursive:true,force:true})
}
