const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm')
const code=fs.readFileSync(__dirname+'/../../web/app.js','utf8')
let reloads=0,checks=0,editing=false,settings=false
const callbacks={}
const events={addEventListener:(n,fn)=>callbacks[n]=fn}
const document={...events,hidden:false,activeElement:{matches:()=>editing}}
const worker={postMessage:(_,ports)=>ports[0].onmessage({data:worker.reply})}
const reg={active:worker,update:async()=>{checks++}}
const serviceWorker={...events,controller:worker,register:async()=>reg,ready:Promise.resolve(reg),getRegistration:async()=>reg}
const state={window:{...events,isSecureContext:true},navigator:{serviceWorker},document,location:{protocol:'https:',reload:()=>reloads++},
  MessageChannel:class{constructor(){this.port1=this.port2={close(){}}}},setInterval(){},$:s=>s==='#checkVersion'&&settings,
  sheet:{open:false},preview:null,pickedTags:[],locked:false,sending:false,offlineMessage:''}
worker.reply={version:11,ready:true}
vm.runInNewContext(code.slice(code.indexOf('const appVersion='),code.indexOf('function settings()'))+
  ';this.api={checkOffline,applyUpdate,setPending:v=>pendingWrites=v}',state)
;(async()=>{
  await state.api.checkOffline()
  assert(checks>0)
  worker.reply={version:12,ready:false}
  callbacks.controllerchange()
  assert.equal(reloads,0)
  document.hidden=true
  worker.reply.ready=true
  callbacks.controllerchange()
  assert.equal(reloads,0)
  editing=true;document.hidden=false;callbacks.visibilitychange()
  assert.equal(reloads,0)
  editing=false;state.sheet.open=true;state.api.applyUpdate()
  assert.equal(reloads,0)
  settings=true;state.api.setPending(1);state.api.applyUpdate()
  assert.equal(reloads,0)
  state.api.setPending(0);state.api.applyUpdate();callbacks.controllerchange()
  assert.equal(reloads,1)
  console.log('PASS delayed app update and single reload')
})()
