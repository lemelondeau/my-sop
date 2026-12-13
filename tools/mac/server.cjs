'use strict'
const fs=require('node:fs'),https=require('node:https'),crypto=require('node:crypto')
const origin='https://lemelondeau.github.io'
const limit=16*1024*1024
function write(name,data){
  const tmp=name+'.tmp'
  fs.writeFileSync(tmp,data,{mode:0o600,flush:true})
  fs.renameSync(tmp,name)
}
function archive(raw,now=new Date()){
  const data=JSON.parse(raw)
  if(data?.app!=='MyLife-Web'||data.version!==1||!data.days||Array.isArray(data.days)||typeof data.days!=='object'||
    !data.drafts||!['entries','tasks','custom','templates','hidden','favorites','legacy'].every(k=>Array.isArray(data[k])))throw Error()
  const date=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-')
  fs.mkdirSync('Backups',{recursive:true,mode:0o700})
  const latest='Backups/latest.json'
  if(fs.existsSync(latest)){
    const old=fs.readFileSync(latest,'utf8')
    if(raw===old)return
    // Keep the previous snapshot as well as each day's last successful upload.
    write('Backups/previous.json',old)
  }
  write('Backups/'+date+'.json',raw)
  write(latest,raw)
}
function handler(cfg){
  const expected=Buffer.from('Bearer '+cfg.token)
  return async(req,res)=>{
    const end=code=>{res.writeHead(code);res.end()}
    const ip=req.socket.remoteAddress
    if(!/^(127\.0\.0\.1$|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)||
       req.headers.origin!==origin||req.headers.host?.toLowerCase()!==cfg.host.toLowerCase()+':8743'||req.url!=='/backup')return end(403)
    res.setHeader('Access-Control-Allow-Origin',origin)
    res.setHeader('Cache-Control','no-store')
    if(req.method==='OPTIONS'){
      res.setHeader('Access-Control-Allow-Methods','POST')
      res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type')
      res.setHeader('Access-Control-Allow-Private-Network','true')
      return end(204)
    }
    const auth=Buffer.from(req.headers.authorization||'')
    if(req.method!=='POST'||auth.length!==expected.length||!crypto.timingSafeEqual(auth,expected))return end(403)
    if(req.headers['content-type']!=='application/json')return end(415)
    let bytes=0,parts=[]
    try{
      for await(const chunk of req){
        bytes+=chunk.length
        if(bytes>limit)return end(413)
        parts.push(chunk)
      }
      archive(Buffer.concat(parts).toString('utf8'))
      end(204)
    }catch{end(422)}
  }
}
if(require.main===module){
  process.umask(0o077)
  const server=https.createServer({cert:fs.readFileSync('server.pem'),key:fs.readFileSync('server.key'),minVersion:'TLSv1.2',requestTimeout:30000},handler(require('./config.json')))
  server.listen(8743,'0.0.0.0')
}
module.exports={handler,archive}
