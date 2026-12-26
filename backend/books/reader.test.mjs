import test from 'node:test'
import assert from 'node:assert/strict'
import {gap,pageLocation,pageMetrics,pageSequence,rowAt,visibleWindow} from '../../shared/reader.mjs'

const book={id:'b',pageAliases:{4:9},chapters:[
 {id:'c1',from:2,to:5,sections:[
   {id:'s1',from:2,to:4,points:[{id:'p',from:2,to:3}]},
   {id:'s2',from:4,to:5}
 ]},
 {id:'c2',from:6,to:7,sections:[{id:'s3',from:6,to:7}]}
]}

test('连续阅读把清晰副本放在原页位置，目录和翻页使用同一页码',()=>{
 assert.deepEqual(pageSequence(9,book.pageAliases),[1,2,3,9,5,6,7,8])
 assert.deepEqual(pageLocation(book,9),{book:'b',page:9,chapter:'c1',section:'s2',point:''})
})

test('跨节或跨章滚动更新定位，整章范围在本章内保留',()=>{
 const scope={chapter:'c1',section:'s1',point:'p'}
 assert.equal(pageLocation(book,3,scope).point,'p')
 assert.equal(pageLocation(book,9,scope).point,'')
 assert.equal(pageLocation(book,9,scope).section,'s2')
 const chapter={chapter:'c1',section:''}
 assert.equal(pageLocation(book,5,chapter).section,'')
 assert.equal(pageLocation(book,6,chapter).section,'s3')
 assert.equal(pageLocation(book,1,scope).outside,true)
 assert.equal(pageLocation(book,8,scope).outside,true)
})

test('不同尺寸的原版与文字页面按实测高度定位，页间距以中点分界',()=>{
 const pdf=pageMetrics([1,2,3],400,{1:1.5,2:0.5,3:2})
 assert.equal(pdf.rows[2].top,800+gap*2)
 assert.equal(pdf.height,1600+gap*2)
 assert.equal(rowAt(pdf.rows,600+gap/2-1).page,1)
 assert.equal(rowAt(pdf.rows,600+gap/2).page,2)
 const text=pageMetrics([3,4],400,{},{3:130,4:990})
 assert.equal(text.rows[1].top,130+gap)
 assert.equal(rowAt(text.rows,text.height).page,4)
})

test('长文档只挂载可见页和前后各一页，首尾不越界',()=>{
 const {rows,height}=pageMetrics(pageSequence(264),500,Object.fromEntries(pageSequence(264).map(p=>[p,1])))
 assert.deepEqual(visibleWindow(rows,0,400),[0,2])
 assert.deepEqual(visibleWindow(rows,rows[120].top,780),[119,123])
 assert.deepEqual(visibleWindow(rows,height-400,400),[262,264])
 assert.deepEqual(visibleWindow(rows.slice(0,1),0,1000),[0,1])
})
