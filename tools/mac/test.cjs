const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {handler,archive}=require('./server.cjs')
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mylife-check-'))
process.umask(0o077)
process.chdir(dir)
const cfg=require('./cert.cjs')('Test.local')
const serve=handler(cfg)
const origin='https://lemelondeau.github.io'
async function request(body,mod={},method='POST'){
  let status
  const headers={host:'test.local:8743',origin,authorization:'Bearer '+cfg.token,'content-type':'application/json',...mod}
  await serve({url:'/backup',method,headers,socket:{remoteAddress:'192.168.1.8'},async *[Symbol.asyncIterator](){yield Buffer.from(body)}},
    {setHeader(){},writeHead(n){status=n},end(){}})
  return status
}
async function test(){
  const data=fs.readFileSync(path.join(__dirname,'../../web/data.js'),'utf8')
  const {empty,mergeBackup}=new Function(data+';return {empty,mergeBackup}')()
  const sample={...empty(),app:'MyLife-Web',days:{'2026-12-12':{letter:'sample'}}}
  const raw=JSON.stringify(sample)
  assert.equal(await request('',{},'OPTIONS'),204)
  assert.equal(await request(raw,{origin:'https://invalid.test'}),403)
  assert.equal(await request(raw,{authorization:'wrong'}),403)
  assert.equal(await request(raw,{},'GET'),403)
  assert.equal(await request('{}'),422)
  assert.equal(await request(raw),204)
  const read=name=>JSON.parse(fs.readFileSync('Backups/'+name+'.json'))
  assert.deepEqual(read('latest'),sample)
  assert.deepEqual(mergeBackup(empty(),read('latest')).db.days,sample.days)
  archive(JSON.stringify({...sample,quotes:false}),new Date(2026,10,1))
  assert.deepEqual(read('previous'),sample)
  assert.equal(read('2026-11-01').quotes,false)
  assert.equal(fs.statSync('Backups/latest.json').mode&0o777,0o600)
  console.log('PASS certificate, CORS, authorization, snapshots, JSON restore')
}
test().finally(()=>{process.chdir(os.tmpdir());fs.rmSync(dir,{recursive:true,force:true})})
