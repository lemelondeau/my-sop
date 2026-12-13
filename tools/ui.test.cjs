const {JSDOM}=require('jsdom')
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const file=f=>fs.readFileSync(path.join(__dirname,'../web',f),'utf8')
const errors=[]
function boot(stored){
  const w=new JSDOM(file('index.html'),{url:'https://localhost/mylife/',runScripts:'outside-only',pretendToBeVisual:true}).window
  w.scrollTo=w.HTMLElement.prototype.scrollIntoView=()=>{}
  w.confirm=()=>true
  w.CSS={escape:s=>s}
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true}
  w.HTMLDialogElement.prototype.close=function(){this.open=false}
  w.addEventListener('error',e=>errors.push(e.error))
  if(stored)w.localStorage.setItem('mylife:web:1',stored)
  w.eval(['icons.js','data.js','app.js'].map(file).join(';\n'))
  return w
}
let w=boot(),q=s=>w.document.querySelector(s),read=()=>JSON.parse(w.localStorage.getItem('mylife:web:1'))
const click=a=>{
 const b=q((q('#sheet').open?'#sheet ':'#app ')+'[data-a="'+a+'"]')
 assert.ok(b,a);b.click();if(errors.length)throw errors[0]
}
const type=(s,v,ev='input')=>{assert(q(s),s);q(s).value=v;q(s).dispatchEvent(new w.Event(ev,{bubbles:true}));if(errors.length)throw errors[0]}
const submit=()=>{q('#sheet form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));if(errors.length)throw errors[0]}
for(const k of ['good','great','insight','idea']){
 click('kind:'+k);type('#draft','<b>keep</b>'+k);click('tags');type('#tagInput','生活,记录');submit();click('post')
}
assert.equal(read().entries.length,4);assert.equal(read().entries[0].tags.length,2)
assert(!q('.entry .bodytext b'));assert(q('.entry .bodytext').textContent.includes('<b>'))
click('tab:1');click('focus');type('#dayEdit textarea','书桌');submit();click('doneFocus')
click('letter');type('#dayEdit textarea','留言');submit();click('preset:0');submit()
let id=read().tasks[0].id;click('low:'+id);click('done:'+id);assert(read().tasks[0].low&&read().tasks[0].done)
click('stats');click('statMonth:-1');click('close')
assert(q('.focus').textContent.includes('书桌'))
click('tab:2');click('choose');click('month:-1');const before=q('#sheet .calendar b').textContent
click('month:-1');assert.notEqual(before,q('#sheet .calendar b').textContent);click('close');click('pick:mood:1');click('pick:overeating:0')
type('[data-field="exercise"]','散步 20 分钟')
const todayKey=Object.keys(read().days)[0]
click('pick:energy:0');assert.equal(read().days[todayKey].energy,'耗尽了')
click('pick:energy:0');assert(!read().days[todayKey].energy)
click('pick:energy:3');assert.equal(read().days[todayKey].mood,'还行')
click('choose');assert(q('#sheet .dates .sel .face'));click('close')
assert.equal(read().days[todayKey].letter,'留言')
click('shift:-1');type('[data-field="exercise"]','瑜伽')
click('history:exercise');assert.equal(q('#sheet #results').children.length,2)
type('#sheet #search','瑜伽');assert.equal(q('#sheet #results').children.length,1)
type('#sheet #search','');click('jump:'+todayKey+':exercise')
assert.equal(q('[data-field="exercise"]').value,'散步 20 分钟')
click('guide');type('#sheet [data-field="dayTitle"]','雨停后的散步');click('nextStep');click('nextStep');click('pick:energy:2');click('nextStep');type('#sheet [data-field="health"]','还行');click('close')
click('history:dayTitle');assert(q('#sheet #results').textContent.includes('雨停后的散步'));click('close')
click('manage');type('#custom [name="label"]','饮水');submit();click('close')
assert.equal(read().custom.length,1)
click('tab:3');assert(q('.dates .sel .face'));assert.equal(q('.dates .face').getAttribute('viewBox'),'0 0 44 44')
assert.equal(q('.dates .sel').getAttribute('aria-label').endsWith('心情还行'),true)
assert(q('.summary').textContent.includes('还可以'));assert(q('.summary .dayTitle').textContent.includes('雨停后的散步'));assert(q('.summary').textContent.includes('留言'))
click('mode:1');click('filter:idea');assert.equal(q('#app #results').children.length,1)
click('mode:2');click('period:30');assert.equal(q('.bars').children.length,30)
const data=w.localStorage.getItem('mylife:web:1')
w.close();w=boot(data)
assert.equal(read().days[todayKey].energy,'还可以');assert.equal(read().days[todayKey].dayTitle,'雨停后的散步');assert.equal(read().days[todayKey].health,'还行');assert.equal(q('main').querySelectorAll('.entry').length,4)
click('settings');click('close')
w.close();console.log('PASS DOM click paths, navigation, safety, storage, reload')
