const fs=require('fs'),assert=require('node:assert/strict'),{JSDOM}=require('jsdom')
const file=f=>fs.readFileSync(__dirname+'/../../web/'+f,'utf8')
const w=new JSDOM(file('index.html'),{url:'https://localhost/',runScripts:'outside-only'}).window
w.confirm=()=>true
w.HTMLDialogElement.prototype.showModal=function(){this.open=true}
w.HTMLDialogElement.prototype.close=function(){this.open=false}
w.eval(['icons.js','data.js','app.js'].map(file).join(';\n')+';window.api={get db(){return db},empty,mergeBackup,anthology}')
const q=s=>w.document.querySelector(s),click=a=>q('[data-a="'+a+'"]').click()
try{
  const api=w.api
  assert.equal(new Set(api.anthology.map(x=>x.id)).size,30)
  click('settings');click('stars');click('ql:books');click('qstar:bday02');click('ql:saved')
  assert(q('#sheet').textContent.includes('Picasso'))
  click('qedit')
  const save=text=>{
    q('#verseForm textarea').value=text
    q('#verseForm').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}))
  }
  save('mine')
  const id=api.db.myQuotes[0].id
  click('qedit:'+id);save('mine <test>')
  click('qstar:'+id);q('#onlyMine').click()
  assert(q('.quote').textContent.includes('mine <test>'))
  const out=api.mergeBackup(api.empty(),{...api.db,app:'MyLife-Web'}).db
  assert(out.onlyMine&&out.favorites.includes(id)&&out.favorites.includes('bday02'))
  assert.equal(out.myQuotes[0].line,'mine <test>')
  click('qedit:'+id);click('qdelete:'+id)
  assert(!api.db.onlyMine&&!api.db.favorites.includes(id))
  console.log('PASS quote library CRUD, favorites, custom rotation and restore')
}finally{w.close()}
