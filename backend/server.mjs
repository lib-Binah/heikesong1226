import http, {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import path from 'node:path'
import {handle} from './api/index.mjs'

// Node can initialize fetch before --env-file has populated the proxy flag.
if (process.env.NODE_USE_ENV_PROXY === '1') http.setGlobalProxyFromEnv?.()

const apiOnly = process.argv.includes('--api')
const port = Number(process.env.PORT || (apiOnly ? 5181 : 5180))
const dist = fileURLToPath(new URL('../dist/', import.meta.url))
const vite = process.argv.includes('--dev')
  ? await (await import('vite')).createServer({server:{middlewareMode:true, hmr:false}, appType:'spa'})
  : null
const types = {'.css':'text/css','.js':'text/javascript','.html':'text/html; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.ico':'image/x-icon'}
Object.assign(types,{'.mjs':'text/javascript','.wasm':'application/wasm','.bcmap':'application/octet-stream',
  '.icc':'application/octet-stream','.pfb':'application/octet-stream','.ttf':'font/ttf'})
const server = createServer(async(req,res)=>{
  try {
    const url=new URL(req.url,'http://localhost')
    const pathname=decodeURIComponent(url.pathname)
    res.setHeader('X-Content-Type-Options','nosniff')
    if (!['localhost','127.0.0.1','[::1]'].includes(new URL('http://'+req.headers.host).hostname)) {
      res.writeHead(403).end();return
    }
    if (pathname.startsWith('/api/')) {
      res.setHeader('Cache-Control','no-store')
      const origin = req.headers.origin
      const projectUpload=pathname==='/api/books/projects'&&req.method==='POST'&&
        req.headers['content-type']?.startsWith('multipart/form-data;')
      if ((origin && origin !== 'http://'+req.headers.host) ||
          (!['GET','HEAD'].includes(req.method) && !req.headers['content-type']?.startsWith('application/json') &&
           !projectUpload&&!(pathname==='/api/books' && req.method==='POST' && req.headers['content-type']==='application/pdf'))) {
        res.writeHead(403,{'content-type':'application/json'}).end('{"error":"请从应用页面重新提交"}');return
      }
      await handle(req,res)
      return
    }
    if (apiOnly) {res.writeHead(404).end();return}
    if (vite) {vite.middlewares(req,res);return}
    const file=path.resolve(dist, '.'+(pathname==='/'?'/index.html':pathname))
    if (!file.startsWith(dist)||!Object.hasOwn(types,path.extname(file))) {res.writeHead(404).end();return}
    const content=await readFile(file)
    res.writeHead(200,{'Content-Type':types[path.extname(file)]}).end(content)
  } catch(err) {
    if (!res.headersSent) res.writeHead(err.code==='ENOENT'?404:500,{'content-type':'application/json'})
    res.end('{"error":"未能完成这次请求，请稍后再试"}')
  }
})
server.listen(port,'127.0.0.1',()=>console.log('LearnMind · http://127.0.0.1:'+port))
