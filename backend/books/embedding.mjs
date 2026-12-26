import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'

export const modelId = 'Xenova/bge-small-zh-v1.5'
export const revision = '75c43b069aac4d136ba6bc1122f995fedcfd2781'
export const dimensions = 512
export const modelDir = fileURLToPath(new URL('../../.models/bge-small-zh-v1.5/',import.meta.url))
export const assets = {
  'tokenizer.json':'48cea5d44424912a6fd1ea647bf4fe50b55ab8b1e5879c3275f80e339e8fae26',
  'tokenizer_config.json':'e6f3b96db926a37d4039995fbf5ad17de158dfb8f6343d607e4dbaad18d75f5a',
  'model_quantized.onnx':'15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc',
}
export const digest = bytes => createHash('sha256').update(bytes).digest('hex')
export async function checkedFile(name) {
  const bytes=await readFile(join(modelDir,name))
  if (digest(bytes)!==assets[name]) throw Error('向量模型文件校验失败')
  return bytes
}

let runtime
async function initialize() {
  const [vocab,config,model]=await Promise.all(Object.keys(assets).map(checkedFile))
  const {Tokenizer}=await import('@huggingface/tokenizers')
  const ort=await import('onnxruntime-node')
  const tokenizer=new Tokenizer(JSON.parse(vocab),JSON.parse(config))
  const session=await ort.InferenceSession.create(model,{executionProviders:['cpu'],intraOpNumThreads:3,interOpNumThreads:1})
  return {ort,tokenizer,session}
}

// The Chinese BGE checkpoint uses the first token and cosine similarity.
// Never accept a truncated passage or persist a zero/NaN vector.
export async function embed(texts,query=false) {
  runtime??=initialize().catch(()=>{runtime=null;throw Object.assign(Error('向量模型未就绪，请运行 npm run rag:setup 并检查 ONNX 依赖。'),{status:503})})
  const {ort,tokenizer,session}=await runtime
  const encoded=texts.map(t=>tokenizer.encode((query?'为这个句子生成表示以用于检索相关文章：':'')+t).ids)
  const width=Math.max(...encoded.map(e=>e.length))
  if(width>512)throw Object.assign(Error('检索文本超过向量模型长度，请缩短问题。'),{status:400})
  const input={}
  for(const key of session.inputNames){
    const data=new BigInt64Array(width*encoded.length)
    encoded.forEach((ids,i)=>ids.forEach((token,j)=>{
      data[i*width+j]=key==='input_ids'?BigInt(token):key==='attention_mask'?1n:0n
    }))
    input[key]=new ort.Tensor('int64',data,[encoded.length,width])
  }
  const result=await session.run(input)
  const tensor=result.last_hidden_state??result[session.outputNames[0]]
  if(tensor.dims.at(-1)!==dimensions||tensor.dims[0]!==texts.length)throw Error('向量维度异常')
  return texts.map((_,index)=>{
    const offset=index*tensor.data.length/texts.length
    const vector=tensor.data.slice(offset,offset+dimensions)
    const norm=Math.hypot(...vector)
    if(!Number.isFinite(norm)||norm<1e-8)throw Error('向量数值异常')
    return vector.map(x=>x/norm)
  })
}
