'use strict'
const $=s=>document.querySelector(s)
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const icon=(n,size=20)=>`<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${glyphs[n]||''}</svg>`
const btn=(a,text,cls='',title='')=>`<button type="button" data-a="${esc(a)}" class="${cls}" ${title?`aria-label="${esc(title)}" title="${esc(title)}"`:''}>${text}</button>`
const ib=(a,n,title,cls='')=>btn(a,icon(n),`ib ${cls}`,title)
const art=n=>`<span class="cat c${n}" aria-hidden="true"></span>`
const none=(txt='暂无记录')=>`<div class="empty">${txt}</div>`
const tabs=[['随记','PenLine'],['今日','Sun'],['记录','NotebookText'],['回顾','CalendarDays']]
const root=$('#app'),sheet=$('#sheet'),storageKey='mylife:web:1'
let db=empty(),previous=null,connection,revision,baseline,locked=false
const legacyMode=location.protocol==='file:'||!('indexedDB' in window)
function checked(value){
  if(value?.version!==1||!value.days||!value.drafts||
    ['entries','tasks','custom','templates','hidden','favorites','legacy'].some(k=>!Array.isArray(value[k])))throw Error('Invalid data')
  return value
}
// Keep array order independent of record keys, including imported duplicate IDs.
function rowsOf(value){
  const rows=new Map()
  for(const [key,part] of Object.entries(value)){
    if(key==='days'){
      for(const [date,row] of Object.entries(part))rows.set('day/'+date,JSON.stringify(row))
    }else if(key==='entries'||key==='tasks'){
      const order=part.map(item=>{
        let id=key+'/'+item.id
        while(rows.has(id))id+='_'
        rows.set(id,JSON.stringify(item))
        return id
      })
      rows.set(key,JSON.stringify(order))
    }else rows.set(key,JSON.stringify(part))
  }
  return rows
}
function unpack(rows){
  const value={days:{}}
  for(const [key,raw] of rows){
    if(key.startsWith('day/'))value.days[key.slice(4)]=JSON.parse(raw)
    else if(!key.includes('/'))value[key]=JSON.parse(raw)
  }
  for(const key of ['entries','tasks'])value[key]=value[key].map(id=>JSON.parse(rows.get(id)))
  return checked(value)
}
function openRecords(){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('mylife-web',1)
    request.onupgradeneeded=()=>request.result.createObjectStore('records',{keyPath:'key'})
    request.onerror=request.onblocked=()=>reject(Error('Database unavailable'))
    request.onsuccess=()=>{
      connection=request.result
      connection.onversionchange=()=>{connection.close();warn()}
      // The initial read and migration share one transaction across tabs.
      const tx=connection.transaction('records','readwrite')
      const store=tx.objectStore('records'),read=store.getAll()
      tx.onabort=()=>reject(tx.error)
      tx.oncomplete=resolve
      read.onsuccess=()=>{
        try{
          if(!read.result.length){
            const raw=localStorage.getItem(storageKey)
            db=raw===null?empty():checked(JSON.parse(raw))
            baseline=rowsOf(db)
            for(const [key,value] of baseline)store.add({key,value})
            revision=uid()
            store.add({key:'@revision',value:revision})
          }else{
            baseline=new Map(read.result.map(r=>[r.key,r.value]))
            revision=baseline.get('@revision')
            if(!revision)throw Error()
            baseline.delete('@revision')
            db=unpack(baseline)
          }
        }catch{tx.abort()}
      }
    }
  })
}
function warn(){
  locked=true
  if(!$('#warning'))document.body.insertAdjacentHTML('beforeend','<div id="warning">更改未保存。存储不可用或另一页面已有更新，请先导出完整备份再刷新。</div>')
  return false
}
function save(key){
  if(locked)return false
  try{
    if(legacyMode){
      if(localStorage.getItem(storageKey)!==previous)return warn()
      localStorage.setItem(storageKey,previous=JSON.stringify(db))
      return true
    }
    // Input events snapshot only the draft or day being edited.
    const changes=[],removed=[]
    if(key){
      const value=JSON.stringify(key==='drafts'?db.drafts:db.days[key.slice(4)])
      changes.push({key,value})
      baseline.set(key,value)
    }else{
      const next=rowsOf(db)
      for(const [key,value] of next)if(baseline.get(key)!==value)changes.push({key,value})
      for(const key of baseline.keys())if(!next.has(key))removed.push(key)
      baseline=next
    }
    // Transactions run in creation order. A failed revision blocks later writes.
    const expected=revision
    revision=uid()
    changes.push({key:'@revision',value:revision})
    const tx=connection.transaction('records','readwrite')
    const store=tx.objectStore('records'),read=store.get('@revision')
    read.onsuccess=()=>{
      if(read.result?.value!==expected){tx.abort();return}
      for(const row of changes)store.put(row)
      for(const key of removed)store.delete(key)
    }
    return new Promise(resolve=>{
      pendingWrites++
      tx.oncomplete=()=>{pendingWrites--;resolve(true);scheduleMac()}
      tx.onabort=()=>{pendingWrites--;resolve(warn())}
    })
  }catch{return warn()}
}
async function start(){
  try{
    if(legacyMode){
      previous=localStorage.getItem(storageKey)
      if(previous!==null)db=checked(JSON.parse(previous))
    }else await openRecords()
    render()
    setInterval(tick,15000)
    scheduleMac()
  }catch{
    locked=true
    root.textContent='无法读取记录。请关闭其他页面后刷新，或检查浏览器存储权限。'
  }
}
let now=today(),day=now,page=0,kind='good',period=7,mode=0,category='all',query='',pickedTags=[],guide=-1,quoteIndex=0,preview=null,toastTimer
const fields=()=>fieldsOf(db).filter(f=>!db.hidden.includes(f.id))
const rec=(d=day)=>db.days[d]||{}
const notify=text=>{
  const toast=$('#toast'); (sheet.open?sheet:document.body).append(toast)
  $('#toast').textContent=text;$('#toast').classList.add('on')
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('on'),2300)
}
function modal(title,body,photo=''){
  document.body.append($('#toast'))
  sheet.innerHTML=`<div class="grip"></div><div class="line modalhead"><h2 id="dialogTitle">${photo}${esc(title)}</h2>${ib('close','X','关闭')}</div>${body}`
  if(!sheet.open){
    if(sheet.showModal)sheet.showModal()
    else sheet.setAttribute('open','')
  }
  sheet.scrollTop=0;autoSize()
}
function closeSheet(){document.body.append($('#toast'));if(sheet.open){if(sheet.close)sheet.close();else sheet.removeAttribute('open')}sheet.replaceChildren();guide=-1;preview=null}
function goto(p,d=now){closeSheet();page=p;day=d;render();window.scrollTo(0,0)}
// Published IDs stay stable when the reading order changes.
const anthology=[
  ["bday01", "Creativity is intelligence having fun.", "Albert Einstein"],
  ["bday02", "The chief enemy of creativity is good sense.", "Pablo Picasso"],
  ["bday03", "You can't use up creativity. The more you use, the more you have.", "Maya Angelou"],
  ["bday04", "Start where you are. Use what you have. Do what you can.", "Arthur Ashe"],
  ["bday05", "The secret of getting ahead is getting started.", "Mark Twain"],
  ["bday06", "Small daily improvements are the key to staggering long-term results.", "Robin Sharma"],
  ["bday07", "What you do today can improve all your tomorrows.", "Ralph Marston"],
  ["bday08", "Done is better than perfect.", "Sheryl Sandberg"],
  ["bday09", "The best time to plant a tree was 20 years ago. The second best time is now.", "Chinese Proverb"],
  ["bday10", "Every day is a chance to begin again.", "Janet Fitch"],
  ["bday11", "Ideas are like rabbits. You get a couple and learn how to handle them, and pretty soon you have a dozen.", "John Steinbeck"],
  ["bday12", "Imagination is the beginning of creation.", "George Bernard Shaw"],
  ["bday13", "The only way to do great work is to love what you do.", "Steve Jobs"],
  ["bday14", "Life isn't about finding yourself. Life is about creating yourself.", "George Bernard Shaw"],
  ["bday15", "Your limitation — it's only your imagination.", "Unknown"],
  ["bday16", "Curiosity about life in all of its aspects is still the secret of great creative people.", "Leo Burnett"],
  ["bday17", "Be yourself; everyone else is already taken.", "Oscar Wilde"],
  ["bday18", "Not all who wander are lost.", "J.R.R. Tolkien"],
  ["bday19", "The world always seems brighter when you've just made something that wasn't there before.", "Neil Gaiman"],
  ["bday20", "Consistency is more important than perfection.", "Unknown"],
  ["bday21", "Write it. Shoot it. Publish it. Crochet it. Sauté it. Whatever. MAKE.", "Joss Whedon"],
  ["bday22", "A creative life is an amplified life.", "Elizabeth Gilbert"],
  ["bday23", "You don't have to be great to start, but you have to start to be great.", "Zig Ziglar"],
  ["bday24", "The desire to create is one of the deepest yearnings of the human soul.", "Dieter F. Uchtdorf"],
  ["bday25", "Almost everything will work again if you unplug it for a few minutes, including you.", "Anne Lamott"],
  ["bday26", "If you hear a voice within you say 'you cannot paint,' then by all means paint, and that voice will be silenced.", "Vincent van Gogh"],
  ["bday27", "An idea that is not dangerous is unworthy of being called an idea at all.", "Oscar Wilde"],
  ["bday28", "The scariest moment is always just before you start.", "Stephen King"],
  ["bday29", "Don't wait for inspiration. It comes while working.", "Henri Matisse"],
  ["bday30", "Everything you can imagine is real.", "Pablo Picasso"]
].map(([id,line,source])=>({id,line,source}))
// v8 quotes appear only if previously starred.
const retiredQuotes=[
 ['b01','我醉欲眠卿且去，明朝有意抱琴来。','李白《山中与幽人对酌》'],
 ['b02','The truth is rarely pure and never simple.','Oscar Wilde · The Importance of Being Earnest'],
 ['b03','人闲桂花落，夜静春山空。','王维《鸟鸣涧》'],
 ['b04','I have measured out my life with coffee spoons;','T. S. Eliot · The Love Song of J. Alfred Prufrock'],
 ['b05','子非鱼，安知鱼之乐？','《庄子·秋水》'],
 ['b06','When I play with my cat, who can say that it is not she amusing herself with me more than I with her?','Montaigne · Essays, II.12'],
 ['b07','有约不来过夜半，闲敲棋子落灯花。','赵师秀《约客》'],
 ['b08','I have been one acquainted with the night.','Robert Frost · Acquainted with the Night'],
 ['b09','松花酿酒，春水煎茶。','张可久《人月圆·山中书事》'],
 ['b10','I never found the companion that was so companionable as solitude.','Henry David Thoreau · Walden'],
 ['b11','君子不器。','《论语·为政》'],
 ['b12','I am large, I contain multitudes.','Walt Whitman · Song of Myself, 51'],
 ['b13','一川烟草，满城风絮，梅子黄时雨。','贺铸《青玉案·凌波不过横塘路》'],
 ['b14','Tell all the truth but tell it slant —','Emily Dickinson · Tell all the truth but tell it slant'],
 ['b15','我见青山多妩媚，料青山见我应如是。','辛弃疾《贺新郎·甚矣吾衰矣》'],
 ['b16','All the world’s a stage, and all the men and women merely players.','William Shakespeare · As You Like It, II.7'],
 ['b17','天地有大美而不言。','《庄子·知北游》'],
 ['b18','The art of being wise is the art of knowing what to overlook.','William James · The Principles of Psychology'],
 ['b19','晚来天欲雪，能饮一杯无？','白居易《问刘十九》'],
 ['b20','I do not want people to be very agreeable, as it saves me the trouble of liking them a great deal.','Jane Austen · Letter to Cassandra, 1798'],
 ['b21','此中有真意，欲辨已忘言。','陶渊明《饮酒·其五》'],
 ['b22','I dwell in Possibility —','Emily Dickinson · I dwell in Possibility'],
 ['b23','醉后不知天在水，满船清梦压星河。','唐珙《题龙阳县青草湖》'],
 ['b24','We are such stuff as dreams are made on, and our little life is rounded with a sleep.','William Shakespeare · The Tempest, IV.1'],
 ['b25','人皆知有用之用，而莫知无用之用也。','《庄子·人间世》'],
 ['b26','One must still have chaos in oneself in order to give birth to a dancing star.','Friedrich Nietzsche · Thus Spoke Zarathustra, Prologue §5'],
 ['b27','何夜无月？何处无竹柏？但少闲人如吾两人者耳。','苏轼《记承天寺夜游》'],
 ['b28','We are all in the gutter, but some of us are looking at the stars.','Oscar Wilde · Lady Windermere’s Fan'],
 ['b29','在我的后园，可以看见墙外有两株树，一株是枣树，还有一株也是枣树。','鲁迅《秋夜》'],
 ['b30','Brevity is the soul of wit.','William Shakespeare · Hamlet, II.2'],
 ['b31','小舟从此逝，江海寄余生。','苏轼《临江仙·夜归临皋》'],
 ['b32','It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.','Jane Austen · Pride and Prejudice']
].map(([id,line,source])=>({id,line,source}))
const myQuotes=()=>db.myQuotes||[]
const allQuotes=()=>anthology.concat(myQuotes())
function currentQuote(){
  const list=db.onlyMine&&myQuotes().length?myQuotes():allQuotes()
  return list[(Math.floor(Date.parse(now)/86400000)+quoteIndex)%list.length]
}
function dailyQuote(){
  const {id,line,source}=currentQuote()
  return `<div class="quote line">${btn('nextQuote',esc(line)+(source?`<small>— ${esc(source)}</small>`:''),'','换一句')}${ib('star:'+id,'Star','收藏或取消收藏',db.favorites.includes(id)?'filled':'')}</div>`
}
let quoteTab='mine'
function library(tab=quoteTab){
  quoteTab=tab
  const list=tab==='mine'?myQuotes():tab==='saved'?allQuotes().concat(retiredQuotes).filter(q=>db.favorites.includes(q.id)):anthology
  const tabs=[['mine','我的'],['saved','收藏'],['books','选摘']]
  modal('格言库',`<div class="line">${tabs.map(([id,t])=>btn('ql:'+id,t,tab===id?'soft':'text')).join('')}${btn('qedit','＋ 添加','text')}</div>
  ${myQuotes().length?'<label class="line setting">只轮播我的格言<input id="onlyMine" type="checkbox" '+(db.onlyMine?'checked':'')+'></label>':''}
  ${list.map(({id,line,source})=>`<article class="verse"><div class="line"><div>${esc(line)}</div>${ib('qstar:'+id,'Star','收藏或取消收藏',db.favorites.includes(id)?'marked':'')}</div><div class="line"><small class="sub">${esc(source)}</small>${id.startsWith('u')?btn('qedit:'+id,'编辑','text'):''}</div></article>`).join('')||none(tab==='mine'?'点「＋ 添加」，收下你喜欢的一句话。':'点星标收藏喜欢的句子。')}`)
}
function editQuote(id){
  const q=myQuotes().find(q=>q.id===id)
  modal(q?'编辑格言':'添加格言',`<form id="verseForm" class="verse"><input type="hidden" name="id" value="${esc(q?.id)}"><textarea name="line" rows="5" required maxlength="500" placeholder="写下或粘贴喜欢的句子">${esc(q?.line)}</textarea><input name="source" maxlength="140" placeholder="作者或出处（选填）" value="${esc(q?.source)}"><div class="line">${btn('ql:'+quoteTab,'返回','text')}${q?btn('qdelete:'+id,'删除','text'):''}<button class="primary">保存</button></div></form>`)
}
function dateRow(){
  return `<div class="line switchday"><div class="round">${ib('shift:-1','ChevronLeft','前一天')}
  ${btn('choose',icon('Calendar',16)+stamp(day),'inline')}
  ${day<now?ib('shift:1','ChevronRight','后一天'):'<span class="ib faint">'+icon('ChevronRight')+'</span>'}</div>
  ${day!==now?btn('now','回到今天','soft'):page===2?btn('guide','逐项记录','text'):ib('stats','CalendarCheck','行动统计')}</div>`
}
function render(){
  document.title='MyLife · '+tabs[page][0]
  const hour=new Date().getHours()
  const cat=[hour<5||hour>=20?5:hour<10?1:0,1,2,3][page]
  root.innerHTML=`<main><header class="line"><strong>MyLife</strong>${ib('settings','Settings','设置')}</header>
    <section class="hero"><div><h1>${['随记','今日','生活记录','回顾'][page]}</h1>
    ${page===0||page===3?`<span class="sub">${stamp(now)}</span>`:''}</div>${art(cat)}</section>
    ${page===1||page===2?dateRow():''}
    ${[journal,actions,records,review][page]()}</main>
    <nav>${tabs.map(([label,n],i)=>btn('tab:'+i,icon(n,23)+label,i===page?'active':'')).join('')}</nav>`

}
function typeGrid(action,selected){
  return `<div class="kinds">${Object.entries(types).map(([k,[label,n,color]])=>btn(action+':'+k,`<span style="color:${color}">${icon(n,24)}</span>${label}`,selected===k?'selected':'')).join('')}</div>`
}
const tagLine=arr=>arr.map(t=>`<small class="tag">#${esc(t)}</small>`).join('')
function entryList(entries,full=false){
  return entries.map(x=>btn('entry:'+x.id,`<div class="line"><b>${types[x.kind][0]}</b><small>${full?stamp(x.day):x.day===now?'':x.day.slice(5)} ${esc(x.time)}</small></div><div class="bodytext">${esc(x.content)}</div>${tagLine(x.tags)}`,'entry '+x.kind)).join('')||none('写下第一条随记，留在这里。')
}
function journal(){
  return `${db.quotes?dailyQuote():''}<section class="card composer">${typeGrid('kind',kind)}
  <textarea id="draft" rows="4" aria-label="${types[kind][0]}" placeholder="记下这一刻…" maxlength="12000">${esc(db.drafts[kind]||'')}</textarea>
  <div class="line">${btn('tags',pickedTags.length?tagLine(pickedTags):'＋ 标签','text tags') }${btn('post','保存','primary')}</div></section>
  <div class="line title"><h2>最近随记</h2>${db.entries.length?btn('allNotes','全部 ›','text'):''}</div>${entryList(db.entries.slice(0,8))}`
}
function editEntry(id){
  const x=db.entries.find(e=>e.id===id)
  modal(types[x.kind][0],`<form id="editEntry"><input type="hidden" name="id" value="${esc(id)}">
  <label>日期<input name="day" type="date" required max="${now}" value="${x.day}"></label>
  <textarea name="content" rows="5" required>${esc(x.content)}</textarea><label>标签<input name="tags" value="${esc(x.tags.join(' '))}"></label>
  <div class="line">${btn('deleteEntry:'+id,'删除','danger')}<button class="primary">保存</button></div></form>`)
}
function toggleBox(a,done,title){
  return btn(a,done?icon('CircleCheck',24):'<span class="ring"></span>','ib '+(done?'checked':''),title)
}
function actions(){
  const row=rec()
  const ts=db.tasks.filter(x=>x.day===day).sort((a,b)=>a.done-b.done)
  const presets=eventTemplates()
  return `<section class="card focus"><h2>今天的一件事</h2><div class="row">
    ${row.focus?toggleBox('doneFocus',row.done,'切换重点完成状态'):''}
    ${btn('focus',esc(row.focus||'写下今天最想做的事…'),'big grow '+(row.done?'done':''))}${ib('focus','Pencil','编辑重点')}</div></section>
    <section class="card letter"><div class="line"><h2>${icon('Mail',22)}我对自己说</h2>${ib('letter','Pencil','编辑给自己的话')}</div>
    ${btn('letter',esc(row.letter||'写几句想对自己说的话…'),'bodytext '+(row.letter?'':'muted'))}</section>
    <div class="line title"><h2>我的约定</h2>${btn('task','＋ 新建','text')}</div>
    ${ts.length?`<section class="card tasks">${ts.map(x=>`<article><div class="row">${toggleBox('done:'+x.id,x.done,'切换约定完成状态')}
    ${btn('task:'+x.id,esc(x.low&&x.min?x.min:x.text),'grow bodytext '+(x.done?'done':''))}
    ${x.scene||x.time?`<small class="blue">${esc(x.scene||x.time)}</small>`:''}${ib('task:'+x.id,'Ellipsis','编辑或删除约定')}</div>
    ${x.min&&!x.done?btn('low:'+x.id,icon('Feather',15)+(x.low?'恢复标准动作':'降低难度')+icon('ChevronRight',15),'lower'):x.low&&x.done?'<small>已按最小动作完成</small>':''}</article>`).join('')}</section>`:btn('task','＋ 添加一个约定','card add')}
    <div class="line title"><h2>常用事件</h2>${ib('stats','CalendarCheck','查看行动统计')}</div><div class="presets">${presets.map((x,i)=>btn('preset:'+i,icon(i===0?'Dumbbell':i===1?'BookOpen':'Bookmark',27)+esc(x.text)+icon('ChevronRight',16),'card')).join('')}</div>`
}
function eventTemplates(){return [{text:'运动',min:'拿起哑铃，做一组动作'},{text:'阅读',min:'读一页书'},...db.templates]}
function taskForm(id,index){
  const x=index!=null?eventTemplates()[index]:db.tasks.find(x=>x.id===id)||{}
  modal(id?'编辑约定':'新建约定',`<form id="taskForm"><input type="hidden" name="id" value="${esc(id)}">
  <label>我的约定<input required name="text" value="${esc(x.text)}" placeholder="例如，跑步 30 分钟"></label>
  <label>降低难度时的动作（可选）<input name="min" value="${esc(x.min)}" placeholder="例如，穿上跑鞋走 5 分钟"></label>
  <label>执行条件<select name="scene">${['',...scenes,'具体时间'].map(v=>`<option value="${v}" ${(x.time?'具体时间':x.scene)===v?'selected':''}>${v||'不设置'}</option>`).join('')}</select></label>
  <label id="when" ${!x.time?'hidden':''}>时间<input type="time" name="time" value="${esc(x.time)}"><small>仅在网页打开且处于前台时提醒</small></label>
  ${index==null?'<label class="row"><input type="checkbox" name="template"> 加入常用事件</label>':''}
  <div class="line">${id?btn('deleteTask:'+id,'删除','danger'):index>=2?btn('deleteTemplate:'+x.id,'移除模板','danger'):btn('close','取消')}<button class="primary">保存</button></div></form>`)
}
function editDay(key){
  const title=key==='focus'?'今天的一件事':'我对自己说'
  modal(title,`<form id="dayEdit"><small>${stamp(day)}</small><input type="hidden" name="key" value="${key}"><textarea rows="5" name="content" aria-label="${title}" placeholder="写在这里…">${esc(rec()[key])}</textarea><div class="line">${btn('history:'+key,'查看历史','text')}<button class="primary">保存</button></div></form>`)
}

function face(n){
  const eyes=['M12 19q3-6 6 0M26 19q3-6 6 0','M14 16v3M30 16v3','M12 18l5-2M27 16l5 2','M11 17q3 5 7 0M26 17q3 5 7 0']
  const lips=['M16 25q6 9 12 0','M17 26q5 5 10 0','M17 29q5-6 10 0','M17 29q5-7 10 0']
  return `<svg viewBox="0 0 44 44" class="face" aria-hidden="true"><circle cx="22" cy="22" r="21" fill="${['#ffebbc','#dceacb','#dbeaf6','#e9def0'][n]}"/><path d="${eyes[n]}${lips[n]}" stroke="#534734" stroke-width="1.9" fill="none" stroke-linecap="round"/><ellipse cx="10" cy="24" rx="4" ry="2" fill="#f3a28f" opacity=".45"/><ellipse cx="34" cy="24" rx="4" ry="2" fill="#f3a28f" opacity=".45"/>${n===3?'<path fill="#9bbce3" d="M34 22q-6 9 0 9t0-9"/>':''}</svg>`
}
function energyBar(level){
  const tint=['#bd8467','#c39a4e','#8ca465','#628c62'][level]
  return `<svg aria-hidden="true" width="30" height="16" viewBox="0 0 30 16"><rect x="1" y="1" width="25" height="14" rx="4" fill="none" stroke="${tint}" stroke-width="1.4"/><rect x="28" y="5" width="2" height="6" rx="1" fill="${tint}"/>${[0,1,2,3].map(i=>`<rect x="${4+i*5}" y="4" width="4" height="8" rx="1" fill="${i<=level?tint:'#ebece5'}"/>`).join('')}</svg>`
}
function field(f,solo=false){
  const val=rec()[f.id]||'',isMood=f.id==='mood',isChoice=Array.isArray(f.type)
  const h=solo?'':ib('history:'+f.id,'History',f.label+'历史','history')
  const label=`<span class="fieldname">${isMood?'':icon(f.icon,18)}${esc(f.label)}</span>`
  let control
  if(f.id==='energy')control=`<div class="levels">${energyLevels.map((v,i)=>`<button type="button" data-a="pick:energy:${i}" aria-pressed="${v===val}">${energyBar(i)}<span>${v}</span></button>`).join('')}</div>`
  else if(isChoice)control=`<div class="${isMood?'moods':'options'}">${f.type.map((v,i)=>btn('pick:'+f.id+':'+i,(isMood?face(i):'')+`<span>${esc(v)}</span>`,v===val?'chosen':'')).join('')}</div>`
  else{
    const attrs=`data-field="${f.id}" aria-label="${esc(f.label)}"`
    control=f.id==='dayTitle'?`<input ${attrs} type="text" placeholder="比如，雨停后的散步" value="${esc(val)}">`:
      ['time','number'].includes(f.type)?`<input ${attrs} type="${f.type}" value="${esc(val)}">`:
      `<textarea ${attrs} rows="${solo?4:1}" placeholder="${solo?'写在这里…':'点此填写'}">${esc(val)}</textarea>`
  }
  const stack=f.id==='dayTitle'||solo||isChoice||f.type==='long'
  return `<div class="field ${stack?'stack':''} ${f.id}"><div class="row">${label}${stack?'':control}${h}</div>${stack?control:''}</div>`
}
function records(){
  const visible=fields()
  const groups=[['',['dayTitle','mood','energy']],['身体与作息',['health','exercise','bedtime','overeating']],['今天的片段',['unpleasant','progress']],['自定义',db.custom.map(f=>f.id)]]
  return groups.map(([title,keys])=>{
    const list=visible.filter(f=>keys.includes(f.id))
    return list.length?`${title?`<h2 class="title">${title}</h2>`:''}<section class="card fields">${list.map(f=>field(f)).join('')}</section>`:''
  }).join('')+`<div class="line foot">${btn('manage',icon('SlidersHorizontal',16)+'管理记录项','muted inline')}<small id="status">自动保存</small></div>`
}
function manage(){
  modal('管理记录项',`<p class="sub">隐藏记录项会保留历史内容。</p>${fieldsOf(db).map(f=>`<label class="line setting">${esc(f.label)}<input type="checkbox" data-visible="${f.id}" ${db.hidden.includes(f.id)?'':'checked'}></label>`).join('')}
  <form id="custom"><h3>添加记录项</h3><input name="label" placeholder="名称" required maxlength="24"><select name="type"><option value="text">文字</option><option value="long">多行文字</option><option value="number">数字</option><option value="time">时间</option><option value="choice">选项</option><option value="rating">评分 1–5</option></select>
  <input name="choices" placeholder="选项用逗号分隔" hidden><button class="primary">添加</button></form>`)
}
function guideView(){
  const list=fields(),f=list[guide]
  if(!f){closeSheet();return}
  modal(`逐项记录 · ${guide+1}/${list.length}`,`<div id="solo">${field(f,true)}</div><div class="line title">${guide>0?btn('backStep','上一步','text'):btn('close','提前结束','text')}${btn('nextStep','跳过','text') }${btn('nextStep',guide===list.length-1?'完成':'下一步','primary')}</div>`)
}
function calendar(day=calendarDay){
  const first=day.slice(0,7)+'-01',d=new Date(first+'T12:00:00')
  const days=new Date(d.getFullYear(),d.getMonth()+1,0).getDate(),marked=new Set(dates(db))
  return `<section class="card calendar"><div class="line">${ib('month:-1','ChevronLeft','上个月')}<b>${d.getFullYear()}年${d.getMonth()+1}月</b>${first.slice(0,7)<now.slice(0,7)?ib('month:1','ChevronRight','下个月'):'<span class="ib faint">'+icon('ChevronRight')+'</span>'}</div>
  <div class="dates">${[...'一二三四五六日'].map(w=>`<small>${w}</small>`).join('')}${'<span></span>'.repeat((d.getDay()+6)%7)}
  ${Array.from({length:days},(_,i)=>{
    const v=first.slice(0,8)+pad(i+1)
    const mood=moods.indexOf(rec(v).mood)
    const cell=`<span>${i+1}</span>${mood>=0?face(mood):''}`
    return v>now?`<span class="faint">${i+1}</span>`:btn('date:'+v,cell,[mood>=0?'withMood':'',v===day?'sel':'',v===now?'today':'',marked.has(v)?'mark':''].join(' '),stamp(v)+(mood>=0?'，心情'+moods[mood]:''))
  }).join('')}</div></section>`
}
const itemIcon=k=>types[k]?.[1]||fieldsOf(db).find(x=>x.id===k)?.icon||({focus:'CircleCheck',letter:'Mail',tasks:'Feather'})[k]
function itemRoute(x){return types[x.key]?'entry:'+x.id:'jump:'+x.day+':'+x.key}
function summary(d){
  const items=dayItems(db,d).sort((a,b)=>Number(b.key==='dayTitle')-Number(a.key==='dayTitle'))
  return `<div class="line title"><h2>${stamp(d)}</h2>${btn('jump:'+d+':record','编辑记录 ›','text')}</div>
  <section class="card summary">${items.map(x=>btn(itemRoute(x),`${icon(itemIcon(x.key),18)}<span>${x.key==='dayTitle'?'今日标题':esc(x.label)}</span><span class="bodytext">${x.done?'✓ ':''}${esc(x.content)}${x.done&&x.low?' · 最小动作':''}</span>`,'row '+x.key)).join('')||none('这一天还没有记录')}</section>`
}
function categories(){
  return [['all','全部'],['notes','所有随记'],...Object.keys(types).map(k=>[k,types[k][0]]),['letter','我对自己说'],['focus','今天的一件事'],['tasks','我的约定'],...fieldsOf(db).map(f=>[f.id,f.label])]
}
function options(list,current){
  return list.map(([v,t])=>`<option value="${esc(v)}" ${v===current?'selected':''}>${esc(t)}</option>`).join('')
}
function searchBox(hint){return `<label class="row search">${icon('Search',18)}<input type="search" id="search" value="${esc(query)}" placeholder="${esc(hint)}"></label>`}
function filtered(key,range=0){
  const list=[]
  for(const d of dates(db)){
    if(range&&d<offset(now,1-range))continue
    for(const x of dayItems(db,d)){
      if(key!=='all'&&x.key!==key&&!(key==='notes'&&x.kind))continue
      if(![d,x.content,x.label,...(x.tags||[])].join(' ').toLowerCase().includes(query.trim().toLowerCase()))continue
      list.push(btn(itemRoute(x),`<span class="badge">${d.slice(-2)}<small>${stamp(d).slice(-2)}</small></span><div class="grow"><small>${d.slice(0,7)} · ${esc(x.label)} ${esc(x.time)}</small><div class="bodytext">${x.done?'✓ ':''}${esc(x.content)}</div>${tagLine(x.tags||[])}</div>${icon('ChevronRight',15)}`,'row result '+(d===day?'current':'')))
    }
  }
  return list.join('')||none(query?'没有匹配的记录':'这段时间还没有记录')
}
function segments(list,selected,name){
  return `<div class="segments">${list.map(([v,title])=>btn(name+':'+v,title,v===selected?'selected':'')).join('')}</div>`
}
let histKey='',range=7,calendarDay='',statsDay=''
function historyView(){
  const label=categories().find(([k])=>k===histKey)[1]
  modal(label+'历史',searchBox('搜索'+label+'记录')+segments([[7,'近7天'],[30,'近30天'],[0,'全部']],range,'range')+`<div id="results">${filtered(histKey,range)}</div>${histKey==='exercise'?art(4):''}`,icon(itemIcon(histKey),25))
}
function stats(){
  const month=statsDay.slice(0,7)
  const rows=Object.entries(db.days).filter(([d,v])=>d.startsWith(month)&&v.focus).map(([,v])=>v)
  const tasks=db.tasks.filter(x=>x.day.startsWith(month))
  modal('行动统计',`<div class="line">${ib('statMonth:-1','ChevronLeft','上个月')}${month}${month<now.slice(0,7)?ib('statMonth:1','ChevronRight','下个月'):'<span></span>'}</div>`+
    [['今天的一件事',rows,'focus'],['我的约定',tasks,'tasks']].map(([t,items,k])=>{
      const done=items.filter(x=>x.done).length
      return `<h3>${t}</h3><p>完成 ${done} / ${items.length} ${items.length?' · '+Math.round(done/items.length*100)+'%':''} ${k==='tasks'?' · 最小动作 '+items.filter(x=>x.low&&x.done).length+' 次':''}</p>${btn('history:'+k,'查看全部记录 ›','text')}`
    }).join(''))
}
function trend(){
  const days=Array.from({length:period},(_,i)=>offset(now,i+1-period))
  return segments([[7,'近7天'],[30,'近30天']],period,'period')+
    ['mood','bedtime','exercise'].map(k=>{
      const data=days.map(d=>{
        const v=rec(d)[k]
        if(!v)return null
        if(k==='mood')return moods.includes(v)?3-moods.indexOf(v):null
        if(k==='exercise')return minutes(v)
        const [h,min]=v.split(':').map(Number)
        return Number.isFinite(h+min)?h+(h<12?24:0)+min/60:null
      })
      const vs=data.filter(v=>v!=null)
      const min=k==='bedtime'?Math.floor(Math.min(...vs))-1:0,max=k==='mood'?3:Math.max(...vs,min+1)
      const name=baseFields.find(x=>x.id===k).label
      return `<section class="card chart"><div class="line"><h2>${name}</h2>${ib('history:'+k,'History','查看'+name+'历史')}</div>
      ${vs.length?`<div class="scroll"><div class="bars">${data.map((v,i)=>btn('jump:'+days[i]+':'+k,`<span>${v==null?'–':k==='mood'?face(3-v):k==='exercise'?v:esc(rec(days[i])[k])}</span>${k==='mood'?'':`<i style="height:${v==null?0:Math.max(2,(v-min)/(max-min)*68)}px"></i>`}<small>${Number(days[i].slice(-2))}日</small>`)).join('')}</div></div>`:none()}
      ${k==='exercise'?'<small>按分钟统计，文字中需包含时长，如「散步 20 分钟」。</small>':''}</section>`
    }).join('')
}
function review(){
  return segments([[0,'按日期'],[1,'按类别'],[2,'趋势']],mode,'mode')+(mode===0?calendar(day)+summary(day):mode===1?
    `<section class="card browse">${searchBox('搜索内容、标签或日期')}${typeGrid('filter',category)}<select id="category" aria-label="记录类别">${options(categories(),category)}</select><div id="results">${filtered(category)}</div></section>`:trend())
}

function hasOldRecords(){
  try{return !!localStorage.getItem('sop_records')}catch{return false}
}
const pairKey='mylife:mac:pair',receiptKey='mylife:mac:receipt'
const canPair=location.origin==='https://lemelondeau.github.io'&&!legacyMode
let sending=false,backupTimer,backupMessage='',offlineMessage='离线缓存未就绪'
function receipt(){
  try{return JSON.parse(localStorage.getItem(receiptKey))||{}}catch{return {}}
}
function macInfo(){
  const last=receipt()
  return (last.time?'上次成功备份 '+new Date(last.time).toLocaleString('zh-CN'):'还没有成功备份')+
    (backupMessage?' · '+backupMessage:last.rev!==revision?' · 有更新待备份':'')
}
function showBackup(msg){
  backupMessage=msg
  if($('#macInfo'))$('#macInfo').textContent=macInfo()
}
function macSettings(){
  const paired=localStorage.getItem(pairKey)
  modal('Mac 自动备份',`<p class="sub">配对后，打开应用或记录变更时会尝试将完整记录（含草稿）发送到这台 Mac。备份为明文 JSON。Mac 离线时，下次打开会重试。</p>
    ${paired?'<p id="macInfo" class="sub">'+esc(macInfo())+'</p>'+btn('sendMac','立即备份','primary')+btn('unlinkMac','停止自动备份','row setting'):
    '<input type="password" autocomplete="off" id="macCode" placeholder="粘贴 Mac 配对码" aria-label="Mac 配对码">'+btn('linkMac','配对并备份','primary')}`)
}
function scheduleMac(){
  if(!canPair||locked)return
  clearTimeout(backupTimer)
  backupTimer=setTimeout(()=>sendMac(),2500)
}
function confirmedData(){
  return new Promise((resolve,reject)=>{
    const r=connection.transaction('records').objectStore('records').getAll()
    r.onerror=()=>reject(Error())
    r.onsuccess=()=>{
      try{
        const rows=new Map(r.result.map(x=>[x.key,x.value]))
        const rev=rows.get('@revision')
        rows.delete('@revision')
        if(!rev||rev!==revision||locked)throw Error()
        resolve({rev,data:unpack(rows)})
      }catch(e){reject(e)}
    }
  })
}
async function sendMac(force=false){
  if(!canPair||locked||sending)return
  const pair=localStorage.getItem(pairKey)
  if(!pair||(!force&&receipt().rev===revision))return
  const [host,token]=pair.split('#')
  sending=true
  showBackup('正在连接 Mac…')
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000)
  try{
    const {rev,data}=await confirmedData()
    if(!force&&!dates(data).length&&!data.templates.length&&!data.custom.length&&!data.legacy.length&&!data.myQuotes?.length&&!data.favorites.length&&!Object.values(data.drafts).some(Boolean)){
      showBackup('暂无记录，未自动上传');return
    }
    if(pair!==localStorage.getItem(pairKey))return
    const res=await fetch('https://'+host+':8743/backup',{method:'POST',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal,
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({...data,app:'MyLife-Web'})})
    if(pair!==localStorage.getItem(pairKey))return
    if(res.status!==204){showBackup(res.status===403?'配对码无效，请重新配对':'Mac 未保存，请检查空间和备份大小');return}
    localStorage.setItem(receiptKey,JSON.stringify({rev,time:Date.now()}))
    showBackup('')
    if(revision!==rev)scheduleMac()
  }catch{showBackup('未完成，请检查同一 Wi-Fi、证书信任和本地网络权限')}
  finally{clearTimeout(timer);sending=false}
}
const appVersion=11
let pendingWrites=0,updateReady=false,reloading=false,checking=false
function applyUpdate(){
  if(!updateReady||reloading||locked||pendingWrites||sending||document.hidden||
    pickedTags.length||preview||document.activeElement?.matches('input,textarea,select,[contenteditable]')||
    (sheet.open&&!$('#checkVersion')))return
  reloading=true
  location.reload()
}
function inspectWorker(worker){
  if(!worker)return
  const ch=new MessageChannel()
  ch.port1.onmessage=e=>{
    ch.port1.close()
    const version=e.data?.version
    const ready=e.data?.ready===true||e.data===true
    offlineMessage=ready?'离线缓存已就绪':'离线缓存未就绪'
    if($('#offlineState'))$('#offlineState').textContent=offlineMessage
    if(ready&&version>appVersion){
      updateReady=true
      applyUpdate()
    }
  }
  worker.postMessage('checkOffline',[ch.port2])
}
async function checkUpdate(manual=false){
  if(checking)return
  if(updateReady){applyUpdate();if(!reloading&&manual)notify('完成当前编辑后将自动更新');return}
  if(!navigator.serviceWorker||!window.isSecureContext||location.protocol==='file:'){
    if(manual)notify('请从 HTTPS 网页打开 MyLife')
    return
  }
  checking=true
  try{
    const reg=await navigator.serviceWorker.getRegistration('./')
    if(!reg)throw Error()
    await reg.update()
    inspectWorker(reg.active)
    if(manual)notify(reg.installing||reg.waiting?'正在准备新版…':'已检查更新')
  }catch{if(manual)notify('暂时无法检查更新，仍可使用当前版本')}
  finally{checking=false}
}
async function checkOffline(){
  if(!window.isSecureContext||!('serviceWorker' in navigator)||location.protocol==='file:')return
  const sw=navigator.serviceWorker
  sw.addEventListener('controllerchange',()=>inspectWorker(sw.controller))
  window.addEventListener('online',()=>checkUpdate())
  window.addEventListener('pageshow',e=>{if(e.persisted)checkUpdate()})
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkUpdate()})
  setInterval(()=>{if(!document.hidden)checkUpdate()},15*60*1000)
  setInterval(()=>{if(updateReady)applyUpdate()},1500)
  try{
    const reg=await sw.register('./sw.js',{updateViaCache:'none'})
    if(reg.active&&!reg.installing)checkUpdate()
    inspectWorker((await sw.ready).active)
  }catch{offlineMessage='离线缓存不可用'}
}
function settings(){
  modal('设置',`<label class="line setting">显示每日格言<input id="toggleQuotes" type="checkbox" ${db.quotes?'checked':''}></label>
  ${[['stars','Star','格言库'],['manage','SlidersHorizontal','管理记录项'],['backup','Download','完整备份 · JSON'],['csv','NotebookText','记录表格 · CSV'],['import','Upload','导入 MyDay / MyLife 备份']].map(([a,n,t])=>btn(a,icon(n)+t,'row setting')).join('')}
  ${hasOldRecords()?btn('oldSop',icon('Upload')+'导入此浏览器的旧版 MySOP 记录','row setting'):''}
  ${canPair?btn('mac',icon('Download')+'Mac 自动备份','row setting'):''}
  <p class="sub">MyLife v${appVersion} · <span id="offlineState">${offlineMessage}</span> <button type="button" id="checkVersion" class="text" data-a="checkVersion">检查更新</button></p>
  <p class="sub">记录保存在此设备的当前浏览器中（${legacyMode?"localStorage":"IndexedDB"}），凌晨 4 点换日。换网址、换浏览器或清除网站数据前，请先完整备份。导出的文件为明文，请妥善保管。</p>
  <p class="sub">iPhone 使用 Safari 打开后，可从分享菜单选择「添加到主屏幕」。</p>`)
}
function download(csv){
  const rows=[['日期','时间','类别','内容','标签','完成状态']]
  const cell=v=>'"'+String(v).replace(/^[\s]*[=+@-]/,"'$&").replaceAll('"','""')+'"'
  if(csv)for(const d of dates(db))for(const x of dayItems(db,d))rows.push([d,x.time||'',x.label,x.content,x.tags?.join(' ')||'',x.done==null?'':x.done?x.low?'最小动作':'已完成':'未完成'])
  const file=new Blob([csv?'\uFEFF'+rows.map(r=>r.map(cell).join(',')).join('\r\n'):JSON.stringify({...db,app:'MyLife-Web',exportedAt:new Date().toISOString()},null,2)],{type:csv?'text/csv;charset=utf-8':'application/json'})
  const link=document.createElement('a')
  link.href=URL.createObjectURL(file);link.download=`MyLife-${now}.${csv?'csv':'json'}`
  document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(link.href),60000)
}
$('#importer').onchange=async e=>{
  const file=e.target.files[0]
  if(!file)return
  e.target.value=''
  try{
    const data=JSON.parse((await file.text()).replace(/^\uFEFF/,''))
    previewImport(data)
  }catch{notify('未能读取备份，请选择有效的完整 JSON 文件')}
}
function previewImport(data){
    preview=mergeBackup(db,data)
    modal('确认导入',`<p>可新增 ${preview.count} 项，跳过 ${preview.skipped} 项重复、冲突或未知记录。</p><p class="sub">保留当前已有内容。不会覆盖同日同项的记录。</p><div class="line">${btn('close','取消') }${btn('merge','合并导入','primary')}</div>`)
}
function changeDay(d){
  if(d>now||!valid(d))return
  day=d;render();window.scrollTo(0,0)
}
function monthStep(n,day){
  const d=new Date(day.slice(0,7)+'-01T12:00:00')
  d.setMonth(d.getMonth()+n)
  return dateKey(d)
}
function autoSize(){
  document.querySelectorAll('textarea[data-field]').forEach(t=>{
    if(t.closest('dialog:not([open])'))return
    t.style.height='auto';t.style.height=t.scrollHeight+2+'px'
  })
}
async function storeField(k,v){
  const row=db.days[day]??={}
  if(v)row[k]=v
  else delete row[k]
  const status=$('#status')
  if(status)status.textContent='保存中…'
  const pending=save('day/'+day),token=revision
  const ok=legacyMode?pending:await pending
  if(status&&status===$('#status')&&token===revision)$('#status').textContent=ok?'已保存':'未保存'
}
function tagArray(text){return [...new Set(text.split(/[\s,#，]+/).filter(Boolean).map(t=>t.slice(0,30)))].slice(0,8)}
document.addEventListener('focusin',e=>{
  const t=e.target
  if(t.dataset.field==='bedtime'&&!t.value&&day===now){
    t.value=hm(new Date())
    storeField('bedtime',t.value)
  }
})
document.addEventListener('input',e=>{
  const t=e.target
  if(t.id==='draft'){db.drafts[kind]=t.value;save('drafts')}
  if(t.dataset.field){storeField(t.dataset.field,t.value);autoSize()}
  if(t.id==='search'){
    query=t.value
    const parent=t.closest('dialog')||root
    parent.querySelector('#results').innerHTML=sheet.open?filtered(histKey,range):filtered(category)
  }
})
document.addEventListener('change',e=>{
  const t=e.target
  if(t.name==='scene')$('#when').hidden=t.value!=='具体时间'
  if(t.name==='type')t.form.elements.choices.hidden=t.value!=='choice'
  if(t.id==='onlyMine'){db.onlyMine=t.checked;quoteIndex=0;save();render()}
  if(t.id==='toggleQuotes'){db.quotes=t.checked;save();render()}
  if(t.id==='category'){category=t.value;render()}
  if(t.dataset.visible){
    const id=t.dataset.visible
    db.hidden=db.hidden.filter(k=>k!==id)
    if(!t.checked)db.hidden.push(id)
    save();render()
  }
})
document.addEventListener('submit',async e=>{
  e.preventDefault()
  const form=e.target,f=Object.fromEntries(new FormData(form))
  switch(form.id){
    case 'verseForm':{
      const line=f.line.trim(),source=f.source.trim()
      if(!line)return notify('先写下一句话')
      const id=f.id||'u'+uid()
      const item={id,line,source}
      db.myQuotes=[item,...myQuotes().filter(q=>q.id!==id)]
      const len=db.onlyMine?db.myQuotes.length:allQuotes().length
      quoteIndex=((db.onlyMine?0:anthology.length)-Math.floor(Date.parse(now)/86400000)%len+len)%len
      save();render();return library('mine')
    }
    case 'tagsForm':pickedTags=tagArray(f.tags);closeSheet();render();return
    case 'editEntry':{
      if(!f.content.trim()||!valid(f.day)||f.day>now)return notify('请检查内容与日期')
      Object.assign(db.entries.find(x=>x.id===f.id),{content:f.content.trim(),day:f.day,tags:tagArray(f.tags)})
      db.entries.sort((a,b)=>(b.day+b.time).localeCompare(a.day+a.time));break
    }
    case 'dayEdit':{
      const row=db.days[day]??={}
      if(f.key==='focus'&&row.focus!==f.content.trim())row.done=false
      row[f.key]=f.content.trim();break
    }
    case 'taskForm':{
      if(!f.text.trim())return notify('请写下约定')
      const timed=f.scene==='具体时间'
      if(timed&&!f.time)return notify('请选择具体时间')
      const action={text:f.text.trim(),min:f.min.trim(),scene:timed?'':f.scene,time:timed?f.time:''}
      if(f.id){
        const x=db.tasks.find(t=>t.id===f.id)
        Object.assign(x,action);if(!x.min)x.low=false
      }else db.tasks.unshift({...action,id:uid(),day,done:false,low:false})
      if(f.template)db.templates.push({...action,id:uid()})
      break
    }
    case 'custom':{
      const label=f.label.trim()
      if(!label||categories().some(x=>x[1]===label))return notify('请使用不重复的名称')
      const type=f.type==='choice'?f.choices.split(/[,，]/).map(x=>x.trim()).filter(Boolean):f.type==='rating'?['1','2','3','4','5']:f.type
      if(Array.isArray(type)&&type.length<2)return notify('至少输入两个选项')
      db.custom.push({id:'x'+uid(),label,icon:'FileText',type});save();render();manage();return
    }
    default:return
  }
  const ok=save();closeSheet();render();if(legacyMode?ok:await ok)notify('已保存')
})
let longTimer,longPress=false
function toggleStar(i){
  if(db.favorites.includes(i))db.favorites=db.favorites.filter(v=>v!==i)
  else db.favorites.push(i)
  save();render()
}
document.addEventListener('pointerdown',e=>{
  longPress=false
  if(e.target.closest('[data-a="nextQuote"]'))longTimer=setTimeout(()=>{
    longPress=true;toggleStar(currentQuote().id)
  },650)
})
for(const n of ['pointerup','pointercancel','pointermove'])document.addEventListener(n,()=>clearTimeout(longTimer))
document.addEventListener('click',async e=>{
  if(e.target===sheet){
    if(e.clientY<sheet.getBoundingClientRect().top)closeSheet()
    return
  }
  const el=e.target.closest('[data-a]')
  if(!el)return
  const [a,v,u]=el.dataset.a.split(':')
  const task=db.tasks.find(x=>x.id===v)
  switch(a){
    case 'tab':mode=0;category='all';query='';return goto(+v)
    case 'close':return closeSheet()
    case 'checkVersion':return checkUpdate(true)
    case 'settings':return settings()
    case 'kind':kind=v;pickedTags=[];render();$('#draft').focus();return
    case 'nextQuote':if(!longPress){quoteIndex++;render()}longPress=false;return
    case 'star':toggleStar(v);return
    case 'stars':return library('mine')
    case 'ql':return library(v)
    case 'qedit':return editQuote(v)
    case 'qstar':toggleStar(v);return library()
    case 'qdelete':
      if(!confirm('删除这条格言？'))return
      db.myQuotes=myQuotes().filter(q=>q.id!==v)
      db.favorites=db.favorites.filter(id=>id!==v)
      if(!db.myQuotes.length)db.onlyMine=false
      quoteIndex=0;save();render();return library('mine')
    case 'tags':{
      const tags=[...new Set([...pickedTags,...db.entries.flatMap(x=>x.tags),'工作','生活','状态','家务','自己','灵感','行动'])]
      return modal('标签',`<form id="tagsForm"><input id="tagInput" name="tags" placeholder="多个标签用空格分隔" value="${esc(pickedTags.join(' '))}"><div class="options">${tags.slice(0,14).map(t=>btn('tag',esc(t),pickedTags.includes(t)?'selected':'')).join('')}</div><button class="primary">完成</button></form>`)
    }
    case 'tag':{
      const input=$('#tagInput'),tags=new Set(tagArray(input.value)),t=el.textContent
      if(tags.has(t))tags.delete(t);else if(tags.size<8)tags.add(t)
      el.classList.toggle('selected',tags.has(t));input.value=[...tags].join(' ');return
    }
    case 'post':{
      const content=$('#draft').value.trim()
      if(!content){$('#draft').focus();return notify('先写一点内容')}
      db.entries.unshift({id:uid(),day:now,time:hm(new Date()),kind,content,tags:pickedTags})
      db.drafts[kind]='';pickedTags=[];break
    }
    case 'entry':return editEntry(v)
    case 'allNotes':mode=1;category='notes';query='';return goto(3)
    case 'deleteTask':case 'deleteTemplate':case 'deleteEntry':{
      if(!confirm('确认删除这一项？'))return
      const group={deleteTask:'tasks',deleteTemplate:'templates',deleteEntry:'entries'}[a]
      db[group]=db[group].filter(x=>x.id!==v);closeSheet();break
    }
    case 'focus':case 'letter':return editDay(a)
    case 'doneFocus':rec().done=!rec().done;break
    case 'task':return taskForm(v)
    case 'preset':return taskForm(null,+v)
    case 'done':task.done=!task.done;task.completedAt=task.done?new Date().toISOString():'';break
    case 'low':task.low=!task.low;break
    case 'pick':{
      const f=fields().find(f=>f.id===v)
      storeField(v,rec()[v]===f.type[u]?'':f.type[u]);render()
      if(guide>=0)$('#solo').innerHTML=field(f,true)
      return
    }
    case 'manage':return manage()
    case 'guide':if(!fields().length)return manage();guide=0;return guideView()
    case 'backStep':guide--;return guideView()
    case 'nextStep':guide++;return guideView()
    case 'shift':return changeDay(offset(day,+v))
    case 'now':return changeDay(now)
    case 'choose':calendarDay=day;return modal('选择日期',calendar())
    case 'date':closeSheet();return changeDay(v)
    case 'month':{
      if(sheet.open){calendarDay=monthStep(+v,calendarDay);modal('选择日期',calendar());return}
      return changeDay(monthStep(+v,day))
    }
    case 'stats':statsDay=day;return stats()
    case 'statMonth':statsDay=monthStep(+v,statsDay);return stats()
    case 'history':histKey=v;range=['tasks','focus','letter'].includes(v)||day<offset(now,-6)?0:7;query='';return historyView()
    case 'range':range=+v;return historyView()
    case 'mode':mode=+v;category='all';query='';render();return
    case 'period':period=+v;render();return
    case 'filter':category=category===v?'all':v;render();return
    case 'jump':{
      goto(['tasks','focus','letter'].includes(u)?1:2,v)
      if(db.hidden.includes(u))notify('该项已隐藏，可在管理记录项中恢复')
      root.querySelector('.'+CSS.escape(u))?.scrollIntoView({block:'center'});return
    }
    case 'mac':return macSettings()
    case 'linkMac':{
      const code=$('#macCode').value.trim()
      if(!/^[a-z0-9-]+\.local#[a-f0-9]{48}$/i.test(code))return notify('请粘贴完整配对码')
      localStorage.setItem(pairKey,code)
      localStorage.removeItem(receiptKey)
      macSettings()
      return sendMac()
    }
    case 'unlinkMac':
      localStorage.removeItem(pairKey);localStorage.removeItem(receiptKey)
      clearTimeout(backupTimer);showBackup('');return macSettings()
    case 'sendMac':return sendMac(true)
    case 'backup':return download(false)
    case 'csv':return download(true)
    case 'oldSop':{
      try{
        const read=k=>JSON.parse(localStorage.getItem('sop_'+k))
        previewImport({questions:read('questions')||[],records:read('records'),routines:read('routines'),routineRecords:read('routine_records')})
      }catch{notify('旧版记录无法读取，原数据已保留')}
      return
    }
    case 'import':return $('#importer').click()
    case 'merge':{
      if(!preview)return
      const old=db;db=preview.db
      document.body.inert=true
      const imported=legacyMode?save():await save()
      document.body.inert=false
      if(!imported){db=old;closeSheet();return notify('存储空间不足或数据已更新，未导入')}
      closeSheet();render();return notify('已合并导入')
    }
    default:return
  }
  const ok=save();render();if(a==='post'&&(legacyMode?ok:await ok))notify('随记已保存')
})
sheet.addEventListener('cancel',()=>{guide=-1;preview=null})
const reminded=new Set()
function tick(){
  if(document.hidden)return
  const date=today()
  if(now!==date&&!sheet.open&&!['INPUT','TEXTAREA'].includes(document.activeElement.tagName)){
    if(day===now)day=date
    now=date;quoteIndex=0;render()
  }
  for(const t of db.tasks){
    if(t.day!==date||t.done||t.time!==hm(new Date())||reminded.has(t.id))continue
    reminded.add(t.id);notify('约定时间到了 · '+t.text)
  }
}
document.addEventListener('visibilitychange',tick)
window.addEventListener('storage',e=>{
  if(legacyMode&&e.key===storageKey&&e.newValue&&e.newValue!==previous){
    if(sheet.open||document.activeElement.matches('textarea,input')){save();return}
    previous=e.newValue;db=JSON.parse(previous);render()
  }
})
window.addEventListener('resize',autoSize)
start()
checkOffline()
window.addEventListener('online',scheduleMac)
document.addEventListener('visibilitychange',()=>{if(!document.hidden)scheduleMac()})
setInterval(()=>{if(!document.hidden)scheduleMac()},300000)
