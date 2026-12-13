const CACHE='mylife-web-v5'
const shell=['./','index.html','app.webmanifest','icons.js','style.css','data.js','app.js','cats.webp','icon-180.png','icon-192.png','icon-512.png','lucide-LICENSE.txt']
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(shell.map(path=>new Request(new URL(path,self.registration.scope),{cache:"reload"}))))))
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const name of await caches.keys())if(name.startsWith('mylife-web-')&&name!==CACHE)await caches.delete(name)
  await self.clients.claim()
})()))
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return
  const url=new URL(e.request.url)
  if(!shell.some(p=>new URL(p,self.registration.scope).href===url.href))return
  e.respondWith(caches.open(CACHE).then(async c=>(await c.match(e.request))||fetch(e.request)))
})

self.addEventListener('message',e=>{
  if(e.data!=='checkOffline'||!e.ports[0])return
  e.waitUntil((async()=>{
    const cache=await caches.open(CACHE)
    const files=await Promise.all(shell.map(path=>cache.match(new URL(path,self.registration.scope).href)))
    e.ports[0].postMessage(files.every(r=>r?.ok))
  })())
})
