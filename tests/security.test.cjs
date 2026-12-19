// Run with node --test tests/security.test.cjs. All operations stay inside this VM.
const {test}=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),{webcrypto}=require('node:crypto');
const read=f=>fs.readFileSync(__dirname+'/../'+f,'utf8');
const sha='a'.repeat(40),ref='b'.repeat(40);
const file=d=>({sha,type:'file',encoding:'base64',content:Buffer.from(JSON.stringify(d)).toString('base64')});
const item={id:'one',a:400,bank:'demo',acc:'test',date:{y:1405,m:0,d:1},kind:'pay',createdAt:1000};
function fixture(t){
  const mem=new Map(),fields={},req=[],db=new Map(),messages=[];
  const el=id=>fields[id]??={isConnected:true,classList:{contains:()=>true},querySelectorAll:()=>[]};
  const context=vm.createContext({
    crypto:webcrypto,TextEncoder,TextDecoder,atob,btoa,AbortController,clearTimeout,setTimeout,
    localStorage:{getItem:k=>mem.get(k)??null,setItem:(k,v)=>mem.set(k,v),removeItem:k=>mem.delete(k)},
    $:el,val:id=>el(id).value||'',ntf:m=>messages.push(m),confirm:()=>true,prompt:()=>null,
    applyTheme(){},render(){},openSettings(){},closeSheet(){},db,
    respond:(path,opt)=>path===''?{private:true,full_name:'demo/test'}:opt.method==='PUT'?{content:{sha}}:null,
    async fetch(url,opt){
      assert.ok(url.startsWith('https://api.github.com/repos/demo/test'));
      assert.equal(opt.redirect,'error');assert.equal(opt.credentials,'omit');
      const path=url.split('/demo/test')[1];req.push({path,method:opt.method,body:opt.body});
      let result=await context.respond(path,opt);
      if(result?.content&&result?.sha&&path.includes('fx1-')&&opt.method==='GET'){
        const data=JSON.parse(Buffer.from(result.content,'base64'));
        result={...result,content:await run('FxChannel.seal')(context.link,path.includes('inbox')?'inbox':'status',data)};
      }
      return new Response(JSON.stringify(result),{status:result===null?404:200});
    }
  });
  const run=s=>vm.runInContext(s,context);
  run(read('ledger.js'));run(read('sync.js'));
  run("openGhSheet=()=>{};dbSet=async(k,v)=>db.set(k,v);ST.started=true");
  const config={owner:'demo',repo:'test',token:'fake-local-demo',pass:'only-for-this-test',approved:true,share:false};
  for(const key of ['owner','repo','token','pass'])el('gh-'+key).value=config[key];
  el('gh-repeat').value=config.pass;
  const connect=async(extra={})=>{
    await run('persistGhCfg('+JSON.stringify({...config,...extra})+')');
    if(extra.share&&!context.link){
      context.link=await run("FxChannel.derive(FxChannel.generate(),'demo/test')");
      run("FxChannel.load=async()=>link;FxChannel.active=dest=>dest===link.dest?link.ref:null");
    }
  };
  const writes=()=>req.filter(r=>r.method==='PUT');
  t.after(()=>run('stopGh()'));
  return {run,connect,req,context,mem,el,db,writes,config,messages};
}
test('test and setup requests never write or expose secrets in session metadata',async t=>{
  const {run,req,mem,config}=fixture(t);
  assert.ok(await run('saveGh(false)'));assert.equal(mem.size,0);
  assert.ok(await run('saveGh(true)'));assert.equal(run('backupOn()'),true);
  assert.deepEqual(req.map(r=>[r.method,r.path]),[['GET',''],['GET','']]);
  for(const s of [config.pass,config.token])assert.ok(!JSON.stringify([...mem]).includes(s));
  run('stopGh()');assert.equal(run('ghOn()'),false);
});
test('unverified legacy credentials cannot initiate network traffic, restore password retained',async t=>{
  const {run,req,mem,config}=fixture(t);
  mem.set('sarafi_gh_cfg',JSON.stringify(config));
  assert.equal(await run('ghBackup(true)'),false);assert.equal(run('ghCfg().pass'),config.pass);
  assert.equal(await run('fetchSfInbox()'),0);assert.equal(req.length,0);
});
test('public and renamed repositories reject new setup, backup and bridge traffic',async t=>{
  const {run,req,context,connect}=fixture(t);await connect({share:true});
  for(const repo of [{private:false,full_name:'demo/test'},{private:true,full_name:'other/test'}]){
    context.respond=()=>repo;
    assert.equal(await run('saveGh(true)'),false);
    assert.equal(await run('ghBackup(false)'),false);assert.equal(await run('fetchSfInbox()'),0);
  }
  assert.ok(req.length&&req.every(r=>!r.path));
});
test('no backup password and no sharing consent prevent every write',async t=>{
  const {run,req,connect}=fixture(t);await connect({pass:''});
  assert.equal(await run('ghBackup(false)'),false);assert.equal(await run('ghBackup(true)'),false);
  assert.equal(await run('publishStatus()'),false);assert.equal(await run("sfInboxRemove('one')"),false);
  assert.equal(req.length,0);
});
test('encrypted backup round trip, wrong password refusal and restore without outgoing sync',async t=>{
  const {run,context,writes,connect,mem,db}=fixture(t);await connect();
  assert.ok(await run("ST.settings.custom='private-only';ghBackup(false)"));
  const payload=Buffer.from(JSON.parse(writes()[0].body).content,'base64').toString();
  assert.ok(!payload.includes('private-only'));context.envelope=JSON.parse(payload);
  assert.equal(context.envelope.sarafiEnc,2);
  await assert.rejects(run("ghDec(envelope,'other-password')"));
  assert.equal(mem.get('sarafi_gh_sha'),sha);
  const old=context.respond;context.respond=(path,opt)=>path.includes('?ref=')?context.envelope:old(path,opt);
  await run("ST.settings.custom='before';ghRestore('"+ref+"')");
  assert.equal(run('ST.settings.custom'),'private-only');
  assert.equal(db.get('state_before_gh_restore').settings.custom,'before');
  assert.equal(writes().length,1);assert.equal(mem.get('sarafi_gh_conflict'),'1');
});
test('private check is repeated before PUT and stale connection is rejected',async t=>{
  const {run,context,writes,connect}=fixture(t);await connect();
  let n=0;context.respond=path=>path?null:{private:++n===1,full_name:'demo/test'};
  assert.equal(await run('ghBackup(true)'),false);assert.equal(n,2);
  context.respond=()=>{run('stopGh()');return {private:true,full_name:'demo/test'}};
  assert.equal(await run('ghBackup(true)'),false);assert.equal(writes().length,0);
});
test('lock key protects persistent settings and binds them to the destination',async t=>{
  const {run,connect,mem,config}=fixture(t);
  await run("localStorage.setItem(PIN_KEY,JSON.stringify({hash:'x'}));crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']).then(k=>__pinWrapKey=k)");
  await connect({share:true});const saved=mem.get('sarafi_gh_cfg');
  assert.ok(!saved.includes(config.token)&&!saved.includes(config.pass));
  await run('stopGh();unlockGhSecrets(__pinWrapKey)');assert.ok(run('bridgeOn()'));
  mem.set('sarafi_gh_cfg',saved.replace('"test"','"other"'));assert.equal(run('ghOn()'),false);
  await run('unlockGhSecrets(__pinWrapKey)');assert.equal(run('ghOn()'),false);
});
test('damaged inbox cannot be acknowledged or overwritten',async t=>{
  const {run,context,connect,writes}=fixture(t);await connect({share:true});run('ST.bridgeDone.one=1');
  const old=context.respond;
  for(const bad of [{items:[]},{items:{one:{...item,id:'two'}}},{items:{},enc:1},{items:{one:{...item,a:-1}}}]){
    context.respond=(path,opt)=>path?file(bad):old(path,opt);
    await assert.rejects(run("sfInboxRemove('one')"));assert.equal(await run('fetchSfInbox()'),0);
  }
  assert.equal(writes().length,0);
});
test('duplicate read and removal preserve unrelated transfers',async t=>{
  const {run,context,connect,writes}=fixture(t);await connect({share:true});
  const old=context.respond;
  context.respond=(path,opt)=>path&&opt.method==='GET'?file({items:{one:item,two:{...item,id:'two'}}}):old(path,opt);
  assert.equal(await run('fetchSfInbox()'),2);assert.equal(await run('fetchSfInbox()'),0);
  assert.ok(await run("ST.bridgeDone.one=1;sfInboxRemove('one',ST.bridge[0])"));
  const sent=JSON.parse(writes()[0].body);assert.equal(sent.sha,sha);
  assert.deepEqual(Object.keys((await run('FxChannel.open')(context.link,'inbox',{...file({}),content:sent.content})).items),['two']);
});
test('status keeps protocol v2, excludes free text, and never replaces an unknown envelope',async t=>{
  const {run,context,connect,writes}=fixture(t);await connect({share:true});
  run("ST.openings=[{cur:'USD',bals:{me:10},cost:2000}];ST.spends=[{id:'one',note:'secret-note',cur:'USD',date:today(),amt:1,cat:'sample'}]");
  const old=context.respond;
  context.respond=(path,opt)=>path&&opt.method==='GET'?file({future:true}):old(path,opt);
  await assert.rejects(run('publishStatus()'));assert.equal(writes().length,0);
  context.respond=old;
  assert.ok(await run('publishStatus()'));
  const payload=Buffer.from(JSON.parse(writes()[0].body).content,'base64').toString();
  assert.equal(JSON.parse(payload).v,1);assert.ok(!payload.includes('spends'));
  const st=await run('FxChannel.open')(context.link,'status',{...file({}),content:JSON.parse(writes()[0].body).content});
  assert.equal(st.v,2);assert.ok(!JSON.stringify(st).includes('secret-note'));
});
test('a later change to a transfer with the same id prevents deleting it',async t=>{
  const {run,context,connect,writes}=fixture(t);await connect({share:true});
  const old=context.respond;context.respond=(path,opt)=>path?file({items:{one:{...item,a:401}}}):old(path,opt);
  context.original=item;
  assert.equal(await run("ST.bridgeDone.one=1;sfInboxRemove('one',original)"),false);
  assert.equal(writes().length,0);
});
test('failed local persistence cannot confirm a payment or replace the working ledger',async t=>{
  const {run,context,connect,db,req,messages}=fixture(t);await connect({share:true});
  context.old=run('JSON.parse(JSON.stringify(ST))');
  run("ST.settings.marker='local';dbSet=async(k,v)=>{if(k==='state')throw Error('quota');db.set(k,v)}");
  assert.equal(await run("commit(()=>ST.bridgeDone.one=1,'ok')"),false);
  assert.equal(run("ST.bridgeDone.one"),undefined);
  assert.equal(req.length,0);
  const old=context.respond;context.respond=(path,opt)=>path?context.old:old(path,opt);
  await run("ghRestore('"+ref+"')");
  assert.equal(run("ST.settings.marker"),'local');
  assert.equal(db.get('state_before_gh_restore').settings.marker,'local');
  assert.ok(messages.at(-1).includes('تأیید نشد'));
});
test('newer or broken backup structures are rejected before replacement',t=>{
  const {run}=fixture(t);
  for(const bad of ["{...def(),v:5}","{v:4,deals:[]}","{v:'next',deals:[]}","{v:3,deals:[]}","{...def(),moves:[null]}"]){
    assert.throws(()=>run('restoreCandidate('+bad+')'));
  }
  assert.equal(run('restoreCandidate({...def(),v:2}).v'),4);
});
test('an unpriced spend cannot replace the last usable report',async t=>{
  const {run,connect,writes,mem}=fixture(t);await connect({share:true});
  run("ST.bridgeCleared=true;ST.spends=[{id:'one',cur:'USD',date:today(),amt:1}]");
  assert.equal(await run('publishStatus()'),false);
  assert.equal(writes().length,0);assert.equal(mem.get('sarafi_bridge_invalid'),'1');
});
test('a conflict suspends automatic backup even if the remote file is missing',async t=>{
  const {run,connect,writes,mem}=fixture(t);await connect();mem.set('sarafi_gh_conflict','1');
  assert.equal(await run('ghBackup(true)'),false);
  assert.equal(writes().length,0);assert.ok(await run('ghBackup(false)'));
  assert.equal(mem.has('sarafi_gh_conflict'),false);
});
test('FX1 requires both permission and a key, rejects wrong file, account, plaintext and damage',async t=>{
  const {run,req,connect}=fixture(t);await connect();
  run('__ghSecretCache.values.share=true;ST.bridgeCleared=true');
  assert.equal(await run('publishStatus()'),false);assert.equal(req.length,0);
  const c=run('FxChannel'),l=await c.derive(c.generate(),'demo/test');
  const box={...file({}),content:await c.seal(l,'status',{x:123})};
  assert.equal((await c.open(l,'status',box)).x,123);
  await assert.rejects(c.open(l,'inbox',box));
  await assert.rejects(c.open({...l,dest:'demo/else'},'status',box));
  await assert.rejects(c.open(l,'status',file({x:123})));
  const e=JSON.parse(Buffer.from(box.content,'base64'));
  e.ct=(e.ct.startsWith('a')?'b':'a')+e.ct.slice(1);
  await assert.rejects(c.open(l,'status',file(e)));
});

test('a pending save cannot be submitted twice',async t=>{
  const {run,context,db}=fixture(t);
  let release;
  context.hold=new Promise(resolve=>{release=resolve;});
  run("dbSet=async(k,v)=>{await hold;db.set(k,v)};ST.settings.count=0");
  const first=run("commit(()=>ST.settings.count++,'saved')");
  assert.equal(await run("commit(()=>ST.settings.count++,'duplicate')"),false);
  release();
  assert.equal(await first,true);
  assert.equal(db.get('state').settings.count,1);
});

test('payment links survive reload, exclude double matching and reopen on deletion',async t=>{
  const {run,context}=fixture(t);
  context.bank=structuredClone(item);
  run(`const deal=addDeal({date:bank.date,cur:'EUR',amt:1,rate:400});
    const pay=addPay(deal.id,{amount:400,date:bank.date});
    queueFxReceipt(bank,1,deal,pay);
    ST=restoreCandidate(JSON.parse(JSON.stringify(ST)))`);
  assert.equal(run("settlementReceipt().stamps[0][1]"),'pay|400|1405|0|1|0');
  assert.equal(run("matchingPayments({...bank,id:'two'}).length"),0);
  assert.equal(await run("commit(()=>{ST.deals[0].pays=[]},'removed')"),true);
  assert.equal(run("settlementReceipt().settled.length"),0);
  assert.equal(run("settlementReceipt().review[0]"),'one');
  assert.equal(run("ST.bridge[0].bank+ST.bridge[0].acc"),'');
  assert.throws(()=>run("restoreCandidate({...def(),fxLinks:{one:{}}})"));
  await run('undo()');
  assert.equal(run("settlementReceipt().settled[0]"),'one');
});

test('receipt-only notices never claim to value an empty book',async t=>{
  const {run,context,connect,writes}=fixture(t);await connect({share:true});
  context.bank=structuredClone(item);
  run("queueFxReceipt(bank,'ignored')");
  assert.equal(await run("publishStatus()"),true);
  const body=JSON.parse(writes().at(-1).body);
  context.box={type:'file',encoding:'base64',content:body.content,sha};
  const notice=await run("FxChannel.open(link,'status',box)");
  assert.equal(notice.phase,'receipts');
  assert.equal(notice.ready,false);
  assert.equal(notice.receipts.ignored[0],'one');
  assert.equal(notice.target,0);
  context.notice=notice;
  assert.equal(run("validStatus({...notice,ready:true})"),false);
  assert.equal(run("validStatus({...notice,target:99})"),false);
});
