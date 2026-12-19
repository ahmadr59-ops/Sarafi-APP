const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(__dirname+'/../ledger.js','utf8');
const codes=['USD','EUR','CNY','CAD','GBP','TRY','AED'];
const date={y:1405,m:8,d:20};
function book(){
  const ctx=vm.createContext({});
  vm.runInContext(source+'\nthis.current=()=>ST;this.replace=s=>ST=normalize(s);this.selected=curs;this.target=bridgeTarget;',ctx);
  return ctx;
}
test('new books have one generic wallet and can hold yuan alone',()=>{
  const b=book(),s=b.current();
  assert.deepEqual([...b.selected()],['USD']);
  assert.equal(s.settings.locs.length,1);
  assert.equal(s.settings.locs[0].name,'کیف پول');
  assert.equal(s.settings.watch.length,0);
  s.settings.cur='CNY';s.settings.currencies=['CNY'];
  s.openings.push({cur:'CNY',bals:{me:1000},date,cost:20000000});
  b.replace(JSON.parse(JSON.stringify(s)));
  assert.deepEqual([...b.selected()],['CNY']);
  assert.equal(b.vault().amt,1000);
  assert.equal(b.target(),20000000);
});
test('legacy custom names, selected currency and unswitched balances survive reload',()=>{
  const b=book();
  const legacy={v:3,settings:{cur:'EUR',usd:false,locs:[{id:'old',name:'بایگانی'}]},
    openings:[{cur:'USD',bals:{old:200},cost:2000,date}]};
  b.replace(legacy);
  b.replace(JSON.parse(JSON.stringify(b.current())));
  assert.deepEqual([...b.selected()],['EUR','USD']);
  assert.equal(b.CV(),'EUR');
  assert.equal(b.getLocs()[0].name,'بایگانی');
  assert.equal(b.vault('USD').L.old,200);
  assert.equal(b.target(),2000);
});
test('seven independent cost bases, fractional expenses, CSV and linked target',()=>{
  const b=book();
  for(const cur of codes){
    const deal=b.addDeal({cur,kind:'buy',amt:100,rate:20000,date});
    b.addPay(deal.id,{amount:2000000,date});
    b.setDone(deal.id,true,date);
    b.addRate(22000,date,cur);
    b.addSpend({cur,amt:1.25,date:{...date,d:21}});
    assert.equal(b.vault(cur).cost,1975000);
    assert.equal(b.vault(cur).amt,98.75);
    assert.ok(b.buildExportCSV().includes('"'+cur+'"'));
  }
  assert.equal(b.target(),7*98.75*22000);
  assert.throws(()=>b.addSpend({cur:'XXX',amt:1,date}));
  assert.throws(()=>b.addSwap({fromCur:'CNY',toCur:'CNY',fromAmt:10,toAmt:1,date}));
});
test('all 42 currency pairs carry over proportional cost',()=>{
  for(const fromCur of codes)for(const toCur of codes){
    if(fromCur===toCur)continue;
    const b=book();
    b.current().openings.push({cur:fromCur,bals:{me:100},cost:100000,date});
    b.addSwap({fromCur,toCur,fromAmt:25,toAmt:10,date:{...date,d:21}});
    assert.equal(b.vault(fromCur).cost,75000);
    assert.equal(b.vault(toCur).cost,25000);
    assert.equal(b.vault(toCur).amt,10);
    assert.equal(b.target(),100000);
  }
});
test('automatic CNY rate respects selected codes, manual entries and the 15% guard',()=>{
  const b=book(),now=Date.now();
  const q={source:'TGJU',toman:20000,fetchedMs:now,stale:false,proxy:false};
  const feed={v:3,updatedMs:now,rates:{CNY:q,USD:{...q,toman:150000}}};
  const apply=()=>b.applyAutoRates(feed,{codes:['CNY']});
  assert.deepEqual([...apply().applied],['CNY']);
  assert.equal(b.lastRate('USD'),null);
  q.toman=26000;
  assert.equal(apply().skippedGuard.length,1);
  b.addRate(20100,b.today(),'CNY');
  assert.deepEqual([...apply().skippedManual],['CNY']);
});
