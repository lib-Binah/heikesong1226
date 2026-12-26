import {mkdir,writeFile,rename,unlink,copyFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import http from 'node:http'
import {randomUUID} from 'node:crypto'
import {join,dirname} from 'node:path'
import {assets,modelId,modelDir,revision,digest,checkedFile,embed} from '../backend/books/embedding.mjs'

if(process.env.NODE_USE_ENV_PROXY==='1')http.setGlobalProxyFromEnv?.()
await mkdir(modelDir,{recursive:true})
for(const [name,hash] of Object.entries(assets)){
  try{await checkedFile(name); continue}catch{}
  const path=(name.endsWith('.onnx')?'onnx/':'')+name
  const url='https://huggingface.co/'+modelId+'/resolve/'+revision+'/'+path
  console.log('下载',path)
  const response=await fetch(url,{signal:AbortSignal.timeout(480000)})
  if(!response.ok)throw Error('模型下载失败 HTTP '+response.status)
  const buf=Buffer.from(await response.arrayBuffer())
  if(digest(buf)!==hash)throw Error('模型完整性检查失败 '+name)
  const tmp=join(modelDir,randomUUID()+'.tmp')
  try {
    await writeFile(tmp,buf,{flag:'wx'})
    await rename(tmp,join(modelDir,name))
  } finally {await unlink(tmp).catch(()=>{})}
}
const require=createRequire(import.meta.url)
const ocr=join(modelDir,'..','ocr')
await mkdir(ocr,{recursive:true})
for(const code of ['chi_sim','eng']){
  const dir=dirname(require.resolve('@tesseract.js-data/'+code))
  await copyFile(join(dir,'4.0.0_best_int',code+'.traineddata.gz'),join(ocr,code+'.traineddata.gz'))
}
const [sample]=await embed(['知识点检索'])
console.log(modelId,'已通过模型校验和推理检查，维度',sample.length)
