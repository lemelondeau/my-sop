'use strict'
const types = {
  good:['今天发生的好事','Flower2','#ce724f'], great:['我太棒啦','Sparkle','#b3791b'],
  insight:['今日感悟','Leaf','#5d8649'], idea:['我有一个主意','Lightbulb','#507cb3']
}
const moods = ['很好','还行','低落','很差']
const energyLevels = ['耗尽了','有点累','还可以','很充沛']
const foods = ['没有','一点点','有','严重']
const baseFields = [
  ['dayTitle','给今天起个名字','PenLine'],
  ['mood','心情','Sun',moods], ['energy','今天的精力','Battery',energyLevels], ['health','身体状况','Heart'], ['exercise','运动','Dumbbell'],
  ['bedtime','躺下时间','Moon','time'], ['overeating','暴饮暴食','Utensils',foods],
  ['unpleasant','今天的不愉快','FileText','long'], ['progress','今日进步','Sprout','long']
].map(([id,label,icon,type='text'])=>({id,label,icon,type}))
const journalIds={q_good_things:'good',q_awesome:'great',q_reflection:'insight',q_idea:'idea'}
const fieldNames=new Map([...baseFields.map(f=>[f.label,'q_'+f.id]),...Object.entries(journalIds).map(([id,k])=>[types[k][0],id])])
const scenes=['起床后','早餐后','到公司后','午休时','下班后','到家后','晚饭后','睡前']
const pad=n=>String(n).padStart(2,'0')
function dateKey(d){return [d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-')}
function today(d=new Date()){
  d=new Date(d)
  if(d.getHours()<4)d.setDate(d.getDate()-1)
  return dateKey(d)
}
function offset(day,n){
  const d=new Date(day+'T12:00:00')
  d.setDate(d.getDate()+n)
  return dateKey(d)
}
function valid(day){return /^\d{4}-\d\d-\d\d$/.test(day)&&offset(day,0)===day}
function stamp(day){
  const d=new Date(day+'T12:00:00')
  return `${d.getMonth()+1}月${d.getDate()}日 周${'日一二三四五六'[d.getDay()]}`
}
const hm=d=>pad(d.getHours())+':'+pad(d.getMinutes())
const uid=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2)
const empty=()=>({version:1,entries:[],days:{},tasks:[],templates:[],custom:[],hidden:[],favorites:[],myQuotes:[],onlyMine:false,quotes:true,drafts:{},legacy:[]})
const fieldsOf=d=>[...baseFields,...d.custom]
const clean=x=>typeof x==='string'||typeof x==='number'?String(x).trim():''
function dayItems(db,day){
  const rec=db.days[day]||{}
  let list=db.entries.filter(x=>x.day===day).map(x=>({...x,key:x.kind,label:types[x.kind][0]}))
  if(rec.focus)list.push({key:'focus',label:'今天的一件事',content:rec.focus,done:!!rec.done})
  if(rec.letter)list.push({key:'letter',label:'我对自己说',content:rec.letter})
  for(const task of db.tasks.filter(t=>t.day===day)){
    list.push({key:'tasks',label:'我的约定',content:task.low&&task.min?task.min:task.text,done:task.done,low:task.low,id:task.id})
  }
  for(const f of fieldsOf(db))if(rec[f.id])list.push({key:f.id,label:f.label,content:rec[f.id]})
  return list.map(x=>({...x,day}))
}
function dates(db){
  return [...new Set([...Object.keys(db.days).filter(k=>Object.values(db.days[k]).some(v=>typeof v==='string'&&v.trim())),...db.entries.map(x=>x.day),...db.tasks.map(x=>x.day)])].sort().reverse()
}
function minutes(s){
  let m=String(s||'').match(/(\d+(?:\.\d+)?)\s*(?:小时|h)/i), n=String(s||'').match(/(\d+)\s*(?:分|min)/i)
  return m||n?Math.round(Number(m?.[1]||0)*60+Number(n?.[1]||0)):null
}
// Only introduce whitelisted fields. Keep conflicts separate from the live store until confirmed.
function mergeBackup(current,src){
  const db=JSON.parse(JSON.stringify(current))
  const fresh=!dates(db).length&&!db.templates.length&&!db.custom.length
  let count=0,skipped=0
  const assert=ok=>{if(!ok)throw Error('无法识别的备份格式或日期')}
  const ids=new Set()
  const add=(list,obj)=>{
    assert(obj.id&&(!('day' in obj)||valid(obj.day)))
    const key=(list===db.tasks?'t':list===db.entries?'e':'c')+obj.id
    if(ids.has(key)||list.some(x=>x.id===obj.id)){skipped++;return}
    ids.add(key);list.push(obj);count++
  }
  function put(day,k,v,done){
    assert(valid(day))
    if(!clean(v))return
    const row=db.days[day]??={}
    if(row[k]){skipped++;return}
    row[k]=clean(v)
    if(k==='focus')row.done=!!done
    count++
  }
  function custom(id,label,type,opts){
    assert(/^x[\w-]+$/.test(id)&&clean(label))
    if(!db.custom.some(f=>f.id===id)){
      const style=Array.isArray(opts)&&opts.length?opts.map(clean).filter(Boolean):['number','time','long'].includes(type)?type:'text'
      db.custom.push({id,label:clean(label),icon:'FileText',type:style});count++
    }
  }
  function entry(id,kind,day,content,tags,time){
    assert(Object.hasOwn(types,kind)&&clean(content))
    add(db.entries,{id:clean(id),kind,day,content:clean(content),tags:Array.isArray(tags)?tags.map(clean).filter(Boolean):[],time:clean(time)})
  }
  function action(x,template){
    const item={id:clean(x.id),text:clean(x.text??x.standardAction??x.title),min:clean(x.min??x.minimumAction),scene:clean(x.scene),time:clean(x.time)}
    assert(item.text)
    if(!item.time&&x.executionDate)item.time=hm(new Date(x.executionDate))
    if(template)add(db.templates,item)
    else add(db.tasks,{...item,day:x.day||x.dayKey,done:!!(x.done??x.isCompleted),low:!!(x.low??(x.completionKind==='minimum')),completedAt:clean(x.completedAt)})
  }
  assert(src&&typeof src==='object')
  if(src.app==='MyLife-Web'&&src.version===1){
    for(const f of src.custom)custom(f.id,f.label,f.type,Array.isArray(f.type)?f.type:null)
    for(const x of src.entries)entry(x.id,x.kind,x.day,x.content,x.tags,x.time)
    for(const [day,row] of Object.entries(src.days))
      for(const k of ['focus','letter',...fieldsOf(db).map(f=>f.id)])put(day,k,row[k],row.done)
    src.tasks.forEach(x=>action(x,false));src.templates.forEach(x=>action(x,true))
    db.myQuotes??=[]
    if(!db.myQuotes.length&&src.myQuotes?.length)db.onlyMine=src.onlyMine===true
    for(const q of src.myQuotes||[]){
      assert(/^u[\w-]+$/.test(q.id)&&clean(q.line))
      if(db.myQuotes.some(item=>item.id===q.id)){skipped++;continue}
      db.myQuotes.push({id:clean(q.id),line:clean(q.line),source:clean(q.source)});count++
    }
    db.favorites=[...new Set([...db.favorites,...(src.favorites||[]).filter(id=>typeof id==='string'&&/^([bu])[\w-]+$/.test(id))])]
    if(fresh){
      db.hidden=src.hidden.filter(k=>fieldsOf(db).some(f=>f.id===k))
      db.quotes=src.quotes!==false
      for(const k of Object.keys(types))if(src.drafts?.[k]&&!db.drafts[k])db.drafts[k]=clean(src.drafts[k])
    }
    for(const old of src.legacy||[])if(!db.legacy.some(x=>JSON.stringify(x)===JSON.stringify(old)))db.legacy.push(old)
  }else if(Array.isArray(src.entries)&&Array.isArray(src.dailyFocuses)){
    for(const x of src.entries){
      const d=new Date(x.createdAt)
      assert(Number.isFinite(+d))
      entry(x.id,x.kind==='review'?'insight':x.kind,today(d),x.content,x.tags,hm(d))
    }
    for(const x of src.dailyFocuses)put(x.dayKey,'focus',x.content,x.status==='completed')
    for(const x of src.commitments||[])action(x,false)
    for(const x of src.commitmentTemplates||[])action(x,true)
  }else if(Array.isArray(src.questions)&&src.records&&typeof src.records==='object'){
    const map=new Map()
    for(const q of src.questions){
      let k=fieldNames.get(q.label)||q.id
      if(!Object.hasOwn(journalIds,k)&&!baseFields.some(f=>'q_'+f.id===k)){
        k='xold_'+Array.from(String(q.id),c=>c.codePointAt(0).toString(16)).join('_')
        custom(k,q.label,q.type,q.type==='choice'?q.options:q.type==='rating'?['1','2','3','4','5']:null)
        if(!q.active&&!db.hidden.includes(k)&&fresh)db.hidden.push(k)
      }
      map.set(q.id,k)
    }
    for(const [day,row] of Object.entries(src.records)){
      assert(valid(day)&&row.responses)
      for(const [id,v] of Object.entries(row.responses)){
        if(!clean(v))continue
        let k=map.get(id)||id
        if(Object.hasOwn(journalIds,k)){
          entry('day-'+day+'-'+k,journalIds[k],day,v,[],'');continue
        }
        k=k.replace(/^q_/,'')
        if(!fieldsOf(db).some(x=>x.id===k)){skipped++;continue}
        const parts=clean(v).split('/').map(x=>x.trim())
        const choices=k==='mood'?moods:k==='overeating'?foods:[]
        put(day,k,parts.find(x=>choices.includes(x))||v)
      }
    }
    const old={routines:src.routines||[],routineRecords:src.routineRecords||{}}
    if(!db.legacy.some(x=>JSON.stringify(x)===JSON.stringify(old)))db.legacy.push(old)
  }else assert(false)
  db.entries.sort((a,b)=>(b.day+b.time).localeCompare(a.day+a.time))
  return {db,count,skipped}
}
