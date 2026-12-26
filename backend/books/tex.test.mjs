import {test} from 'node:test'
import assert from 'node:assert/strict'
import {gbkGlyph,texLines,restoreTeX} from './tex.mjs'
import {segment} from './chapters.mjs'
import {verifyEvidence} from './tutor.mjs'

test('editorial corrections are distinct from quotes and cannot stand in for evidence',()=>{
  const block={id:2,text:'当两点的横坐标相同',note:'此处允许取等号'}
  const source={id:2,quote:block.text},annotation={id:2,quote:block.note}
  assert.equal(verifyEvidence([annotation],[block]),null)
  assert.equal(verifyEvidence([source,{...annotation,id:3}],[block]),null)
  assert.deepEqual(verifyEvidence([source,annotation],[block]).map(b=>b.quote),[block.text])
})

test('CJK subfont and byte jointly identify a glyph, other PDFs stay intact',async()=>{
  assert.equal(gbkGlyph(40,49),'第')
  assert.equal(gbkGlyph(61,152),'一')
  assert.equal(gbkGlyph(52,159),'篇')
  assert.equal(await restoreTeX(Buffer.from('%PDF-1.5\n/BaseFont /Helvetica')),null)
})

test('TeX fractions, scripts and extensible braces do not become bogus decimals or OCR noise',()=>{
  const glyph=(str,x,y,width=4,height=9)=>({str,transform:[1,0,0,1,x,y],height,width})
  const items=[glyph('x',10,100),glyph('2',14,103,3,6),glyph('≤',18,100),
    glyph('1',28,106),glyph('x',24,94),glyph('+2',28,94,8)]
  assert.equal(texLines(items,[[24,102,12]])[0].text.replaceAll(' ',''),'x²≤1/(x+2)')
  assert.equal(texLines([glyph('\uf8f1\uf8f4\uf8f2\uf8f3',1,12)],[])[0].text,'{')
})

test('a numbered exercise retains subparts and proof across pages',()=>{
  const input=[['第一章 极限','§1. 证明方法','1. 证明下列关系：','(1) 第一个命题','(2) 第二个命题','证明：分情况讨论。'],
    ['(2) 再用归纳法。','2. 求极限。','解：由定义可得。']]
  const {chapters,blocks}=segment(input.map((row,i)=>({page:i+1,lines:row.map(text=>({text}))})),'测试习题')
  assert.equal(chapters[0].sections[0].points.length,2)
  assert.deepEqual(blocks.map(b=>[b.point,b.page]),[['p1',1],['p1',2],['p2',2]])
  assert.match(blocks[0].text,/证明：分情况/)
})
