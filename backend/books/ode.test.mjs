import {test} from 'node:test'
import assert from 'node:assert/strict'
import {edition,mainHash,answersHash} from './ode.mjs'
import {matchingScope} from '../../shared/headings.mjs'

test('only verified scans use their edition layout and replacement pages',()=>{
  assert.equal(edition('unrelated'),null)
  const main=edition(mainHash),answers=edition(answersHash)
  assert.equal(main.skip(61),true)
  assert.equal(main.sourcePage(22),22)
  assert.equal(answers.sourcePage(22),151)
  assert.equal(answers.sourcePage(23),23)
  assert.equal(answers.sourcePage(128),257)
  assert.ok(answers.skip(129)&&answers.skip(151))
  const lines=main.format(18,['1.2常微分方程基本概念','某方程','(1.22)','解的线索','§1.2 常微分方程基本概念和学习常微分方程的重要性','1.2.1 常微分方程基本概念'].map(text=>({text})))
  assert.ok(lines.findIndex(b=>b.level===2)>lines.findIndex(b=>b.text==='解的线索'))
})

test('material switch aligns a section or exercise by title, never by its position',()=>{
  const chapter={id:'c1',title:'第一章 绪论'}
  const section={title:'§1.2 基本概念'}
  const point={title:'第 1 题 · 判断阶数'}
  const target={chapters:[{...chapter,id:'c2',sections:[{title:'习题 1.2',id:'s1',points:[{title:'第 1 题 · 分类',id:'p3'}]}]}]}
  assert.equal(matchingScope({chapter,section:{title:'§1.1 数学模型'}},target),null)
  assert.deepEqual(matchingScope({chapter,section,point},target),{chapter:'c2',section:'s1',point:'p3'})
  target.chapters[0].sections.push({...target.chapters[0].sections[0],id:'s2'})
  assert.equal(matchingScope({chapter,section},target),null)
})
