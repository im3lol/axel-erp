// Isolated Docker regression: start without API, recover, then change API IP.
// No production containers, ports, volumes, credentials or data are accessed.
const {execFileSync}=require('node:child_process');const assert=require('node:assert/strict');
const tag='axel-proxy-test-'+process.pid,network=tag,web=tag+'-web',client=tag+'-client',api=tag+'-api';
function docker(...args){return execFileSync('docker',args,{encoding:'utf8',timeout:30000,stdio:['ignore','pipe','pipe']}).trim();}
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const fixture=`require('http').createServer(async(req,res)=>{let body='';for await(const c of req)body+=c;res.setHeader('Content-Type','application/json');res.statusCode=req.url==='/api/fail'?409:200;res.end(JSON.stringify({generation:process.env.GENERATION,url:req.url,method:req.method,body,host:req.headers.host,proto:req.headers['x-forwarded-proto'],error:req.url==='/api/fail'?'Expected conflict':undefined}));}).listen(3000,'0.0.0.0');`;
function probe(url='/healthz',method='GET',body){const script=`(async()=>{const r=await fetch(${JSON.stringify('http://'+web+':3000'+url)},{method:${JSON.stringify(method)},headers:{'X-Forwarded-Proto':'https','Content-Type':'application/json'},body:${JSON.stringify(body)}});console.log(JSON.stringify({status:r.status,type:r.headers.get('content-type'),data:await r.json()}))})().catch(e=>{console.error(e.message);process.exit(1)});`;return JSON.parse(docker('exec',client,'node','-e',script));}
async function until(check,label){let last;for(let i=0;i<20;i++){try{last=probe();if(check(last)){console.log('PASS '+label);return last;}}catch(e){last=e.message;}await pause(1000);}throw Error(label+' failed: '+JSON.stringify(last));}
async function main(){
 try{
  docker('network','create','--internal',network);const subnet=JSON.parse(docker('network','inspect',network))[0].IPAM.Config[0].Subnet,prefix=subnet.split('/')[0].split('.').slice(0,3).join('.');
  docker('run','-d','--name',client,'--network',network,'--read-only','axel-erp-api:local','node','-e','setInterval(()=>{},100000)');
  docker('run','-d','--name',web,'--network',network,'--read-only','--tmpfs','/tmp','--tmpfs','/var/cache/nginx','--tmpfs','/var/run','axel-erp-web:local');
  docker('exec',web,'nginx','-t');
  const unavailable=await until(r=>r.status===503&&r.data.code==='API_UNAVAILABLE','startup without API returns JSON 503');assert.match(unavailable.type,/application\/json/);
  const start=(ip,generation)=>docker('run','-d','--name',api,'--network',network,'--network-alias','api','--ip',ip,'--read-only','-e','GENERATION='+generation,'axel-erp-api:local','node','-e',fixture);
  start(prefix+'.10','first');await until(r=>r.status===200&&r.data.generation==='first','API becomes available without nginx reload');
  const before=docker('inspect',web,'--format','{{.State.StartedAt}}');
  const route='/api/views/report-details?metric=Gross%20Sales&account=test';const read=probe(route);assert.equal(read.data.url,route);assert.equal(read.data.proto,'https');
  const write=probe('/api/example','POST','{"value":1}');assert.equal(write.data.method,'POST');assert.equal(write.data.body,'{"value":1}');
  const conflict=probe('/api/fail');assert.equal(conflict.status,409);assert.equal(conflict.data.error,'Expected conflict');
  docker('rm','-f',api);await until(r=>[503,504].includes(r.status)&&['API_UNAVAILABLE','API_TIMEOUT'].includes(r.data.code),'API outage returns structured JSON');
  start(prefix+'.11','second');await until(r=>r.status===200&&r.data.generation==='second','new API IP is discovered automatically');
  assert.equal(docker('inspect',web,'--format','{{.State.StartedAt}}'),before);console.log('PASS paths/query/body/errors preserved; nginx never restarted');
 }finally{for(const name of [api,web,client])try{docker('rm','-f',name);}catch{}try{docker('network','rm',network);}catch{}}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
