// Exercise the app against a serialized transaction double. No real user storage.
const {JSDOM}=require('jsdom')
const assert=require('node:assert/strict')
const file=f=>require('fs').readFileSync(require('path').join(__dirname,'../web',f),'utf8')
const code=['icons.js','data.js','app.js'].map(file).join(';\n')
const writes=[]
let records=new Map(),queue=Promise.resolve()
function request(fn){
  const r={}
  queueMicrotask(()=>{r.result=fn();r.onsuccess()})
  return r
}
const indexedDB={open:()=>request(()=>({
  transaction(){
    let draft,aborted=false
    const store={
      getAll:()=>request(()=>Array.from(draft.values())),
      get:key=>request(()=>draft.get(key)),
      put:r=>{writes.push(r.key);draft.set(r.key,r)},
      add:r=>{assert(!draft.has(r.key));store.put(r)},
      delete:key=>draft.delete(key)
    }
    const tx={objectStore:()=>store,abort(){aborted=true}}
    // Start requests in transaction order.
    const reads=[]
    for(const method of ['get','getAll']){
      const original=store[method]
      store[method]=(...args)=>{
        const r={}
        reads.push(()=>{const q=original(...args);q.onsuccess=()=>{r.result=q.result;r.onsuccess()}})
        return r
      }
    }
    queue=queue.then(async()=>{
      draft=new Map(records)
      reads.forEach(run=>run())
      await Promise.resolve()
      if(aborted)tx.onabort()
      else {records=draft;tx.oncomplete?.()}
    })
    return tx
  }
}))}
const key='mylife:web:1'
async function boot(raw){
  const w=new JSDOM(file('index.html'),{url:'https://lemelondeau.github.io/my-sop/web/',runScripts:'outside-only'}).window
  w.indexedDB=indexedDB
  w.scrollTo=()=>{}
  w.localStorage.setItem(key,raw)
  w.eval(code+';window.api={get db(){return db},save,storeField,day,sendMac,receipt}')
  await Promise.resolve();await queue;await new Promise(r=>setImmediate(r))
  assert.equal(w.localStorage.getItem(key),raw)
  return w
}
;(async()=>{
  const raw=new Function(file('data.js')+';return JSON.stringify({...empty(),drafts:{good:"old"},days:{"2025-01-01":{health:"ok"}}})')()
  const bad=await boot('{')
  assert.equal(records.size,0);bad.close()
  const a=await boot(raw),b=await boot(raw)
  assert.equal(a.document.querySelector('#draft').value,'old')
  writes.length=0
  for(const value of ['a','ab','abc'])a.api.storeField('health',value)
  await queue
  assert(writes.every(k=>k==='day/'+a.api.day||k==='@revision'))
  const draft=a.document.querySelector('#draft')
  draft.value='new'
  draft.dispatchEvent(new a.Event('input',{bubbles:true}))
  a.document.querySelector('[data-a="post"]').click()
  await queue
  assert.equal(await b.api.save(),false)
  assert(b.document.querySelector('#warning'))
  const c=await boot(raw)
  assert.equal(c.api.db.entries[0].content,'new')
  assert.equal(c.api.db.days['2025-01-01'].health,'ok')
  assert.equal(c.api.db.days[c.api.day].health,'abc')
  assert.equal(c.api.db.drafts.good,'')
  const click=a=>c.document.querySelector('[data-a="'+a+'"]').click()
  let attempts=0
  c.fetch=async(url,options)=>{
    attempts++
    assert.equal(url,'https://test.local:8743/backup')
    assert.equal(JSON.parse(options.body).entries[0].content,'new')
    assert(!options.body.includes('test.local'))
    return {status:attempts===1?403:204}
  }
  click('settings');click('mac')
  c.document.querySelector('#macCode').value='test.local#'+'a'.repeat(48)
  click('linkMac')
  await queue;await new Promise(r=>setImmediate(r))
  assert(!c.api.receipt().time)
  await c.api.sendMac()
  assert(c.api.receipt().time)
  await c.api.sendMac()
  assert.equal(attempts,2)
  click('unlinkMac')
  c.api.db.entries=[]
  assert(await c.api.save())
  const d=await boot(raw)
  assert.equal(d.api.db.entries.length,0)
  for(const w of [a,b,c,d])w.close()
  console.log('PASS migration, incremental writes, conflict, reload, deletion')
})().catch(e=>{console.error(e);process.exit(1)})
