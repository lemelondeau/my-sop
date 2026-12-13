const CACHE='mylife-web-v11'
const shell=['./','index.html','app.webmanifest','icons.js?v=11','style.css?v=11','data.js?v=11','app.js?v=11','cats.webp','icon-180.png','icon-192.png','icon-512.png','lucide-LICENSE.txt']
self.addEventListener('install',e=>e.waitUntil((async()=>{
  const cache=await caches.open(CACHE)
  const href=path=>new URL(path,self.registration.scope).href
  const assets=shell.filter(path=>path!=='./'&&path!=='index.html')
  await cache.addAll(assets.map(path=>new Request(href(path),{cache:'reload'})))
  const html=await fetch(href('index.html?v=11'),{cache:'no-store'})
  if(!html.ok||!(await html.clone().text()).includes('app.js?v=11'))throw Error('Incomplete deployment')
  await cache.put(href('./'),html.clone())
  await cache.put(href('index.html'),html)
  await self.skipWaiting()
})()))
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const name of await caches.keys())if(name.startsWith('mylife-web-')&&name!==CACHE)await caches.delete(name)
  await self.clients.claim()
})()))
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return
  const url=new URL(e.request.url)
  const base=new URL(self.registration.scope)
  if(url.origin===base.origin&&[base.pathname,base.pathname+'index.html'].includes(url.pathname))url.search=''
  if(!shell.some(p=>new URL(p,self.registration.scope).href===url.href))return
  e.respondWith(caches.open(CACHE).then(async c=>(await c.match(url.href))||fetch(e.request)))
})

self.addEventListener('message',e=>{
  if(e.data!=='checkOffline'||!e.ports[0])return
  e.waitUntil((async()=>{
    const cache=await caches.open(CACHE)
    const files=await Promise.all(shell.map(path=>cache.match(new URL(path,self.registration.scope).href)))
    e.ports[0].postMessage({version:Number(CACHE.split("-v")[1]),ready:files.every(r=>r?.ok)})
  })())
})
