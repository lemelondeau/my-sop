const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const base=new URL('https://lemelondeau.github.io/my-sop/web/')
const handlers={},saved=new Map()
const cache={
  async addAll(reqs){
    for(const req of reqs){
      assert(req.url.startsWith(base.href))
      const name=req.url.slice(base.href.length)||'index.html'
      saved.set(req.url,new Response(fs.readFileSync(__dirname+'/../../web/'+name)))
    }
  },
  async match(req){return saved.get(req.url||req)}
}
const self={registration:{scope:base.href},addEventListener:(k,fn)=>handlers[k]=fn,clients:{claim(){}}}
vm.runInNewContext(fs.readFileSync(__dirname+'/../../web/sw.js','utf8'),{self,URL,Request,caches:{open:async()=>cache,keys:async()=>[]}})
const event=(kind,args={})=>new Promise(resolve=>handlers[kind]({...args,waitUntil:resolve,respondWith:resolve}))
;(async()=>{
  await event('install');await event('activate')
  let ready
  const check=()=>event('message',{data:'checkOffline',ports:[{postMessage:v=>ready=v}]})
  await check();assert(ready)
  for(const url of saved.keys()){
    const result=await event('fetch',{request:new Request(url)})
    assert(result.ok)
  }
  saved.delete(base.href+'app.js')
  await check();assert(!ready)
  console.log('PASS offline shell, missing asset detection')
})()
