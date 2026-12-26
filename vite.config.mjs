import {defineConfig} from 'vite'
import {dirname,extname,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {readFileSync,readdirSync} from 'node:fs'

// PDF.js loads its character maps, fonts and image decoders by exact filename.
// Serve only the known distribution files, with no extra filesystem mount.
function pdfFiles(){
  const root=dirname(fileURLToPath(import.meta.resolve('pdfjs-dist/package.json')))
  const files=new Map()
  for(const dir of ['cmaps','iccs','standard_fonts','wasm']){
    for(const file of readdirSync(join(root,dir))){
      if(!file.startsWith('quickjs'))files.set('/pdfjs/'+dir+'/'+file,join(root,dir,file))
    }
  }
  for(const file of ['pdf.min.mjs','pdf.worker.min.mjs'])files.set('/pdfjs/'+file,join(root,'legacy/build',file))
  files.set('/pdfjs/LICENSE',join(root,'LICENSE'))
  return {
    name:'local-pdf-resources',
    configureServer(server){
      server.middlewares.use((req,res,next)=>{
        const file=files.get(req.url.split('?')[0])
        if(!file||!['HEAD','GET'].includes(req.method))return next()
        const mime={'.wasm':'application/wasm','.mjs':'text/javascript','.js':'text/javascript','.ttf':'font/ttf'}
        res.setHeader('Content-Type',mime[extname(file)]||'application/octet-stream')
        res.end(readFileSync(file))
      })
    },
    generateBundle(){
      for(const [url,file] of files)this.emitFile({type:'asset',fileName:url.slice(1),source:readFileSync(file)})
    }
  }
}
export default defineConfig({
  root:'frontend',
  plugins:[pdfFiles()],
  build:{outDir:'../dist', emptyOutDir:true},
  server:{host:'127.0.0.1',port:5180,strictPort:true,proxy:{'/api':{target:'http://127.0.0.1:5181'}},fs:{strict:true,deny:['**/.env*','**/.data/**','**/backend/**','**/.git/**']}}
})
