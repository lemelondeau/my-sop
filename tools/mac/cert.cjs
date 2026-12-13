const fs=require('node:fs'),crypto=require('node:crypto'),{execFileSync:run}=require('node:child_process')
const ssl=(args,input)=>run('openssl',args.split(' '),{input,stdio:['pipe','pipe','pipe']})
function setup(host){
  if(!/^[a-z0-9-]+\.local$/i.test(host))throw Error('Mac 名称不可用')
  if(fs.existsSync('config.json')){
    const cfg=JSON.parse(fs.readFileSync('config.json'))
    const cert=new crypto.X509Certificate(fs.readFileSync('server.pem'))
    if(cfg.host===host&&cert.checkHost(host)&&Date.parse(cert.validTo)>Date.now()+86400000)return cfg
  }
  // Only the leaf key survives setup. Never persist a signing key.
  const key=ssl('genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256')
  const name='MyLife-Mac-'+crypto.randomBytes(4).toString('hex')
  const ca=ssl('req -new -x509 -sha256 -days 400 -key /dev/stdin -subj /CN='+name+' -addext basicConstraints=critical,CA:TRUE,pathlen:0 -addext keyUsage=critical,keyCertSign,cRLSign -addext subjectKeyIdentifier=hash',key)
  fs.writeFileSync('public.pem',ca)
  fs.writeFileSync('MyLife-Mac.cer',new crypto.X509Certificate(ca).raw)
  ssl('req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -keyout server.key -out server.csr -subj /CN='+host)
  fs.writeFileSync('extensions','basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:'+host+'\n')
  ssl('x509 -req -in server.csr -CA public.pem -CAkey /dev/stdin -set_serial 0x'+crypto.randomBytes(16).toString('hex')+' -sha256 -days 365 -extfile extensions -out server.pem',key)
  key.fill(0)
  ssl('verify -CAfile public.pem -verify_hostname '+host+' server.pem')
  const cfg={host,token:crypto.randomBytes(24).toString('hex'),name}
  fs.writeFileSync('config.json',JSON.stringify(cfg))
  return cfg
}
if(require.main===module){
  process.umask(0o077)
  const cfg=setup(process.argv[2])
  console.log('仅隔空投送 MyLife-Mac.cer 到自己的 iPhone。证书名称 '+cfg.name)
  console.log('配对码（仅粘贴至自己的 MyLife 设置）\n'+cfg.host+'#'+cfg.token)
  console.log('证书到期时间 '+new crypto.X509Certificate(fs.readFileSync('server.pem')).validTo)
}
module.exports=setup
