const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const at=Date.parse('2026-12-19T13:00:00Z');
const ctx=vm.createContext({Date:class extends Date { static now(){return at;} }});
vm.runInContext(fs.readFileSync(__dirname+'/../ledger.js','utf8')+
  '\nST=def(); NOW_OVERRIDE={y:1405,m:8,d:28};',ctx);
const row = {symbol:'EUR_IRR_FREE',unit:'unit',unit_size:1,source:'tgju',
  price:3093400,currency:'IRR',timestamp:new Date(at).toISOString(),stale:false,quality:[]};
const alt=(...all)=>ctx.readIranMarket({data:{categories:{all}}});
function board(time=at-60000) {
  return {v:2,updatedMs:time,updatedAt:new Date(time).toISOString(),
    jalali:{y:1405,m:8,d:time===at-86400000?27:28},
    rates:{EUR:{source:'TGJU',toman:309230,stale:false,proxy:false,fetchedMs:time}}};
}
test('yesterday is diagnostic only and never blocks today’s secondary quote',()=>{
  const past=ctx.readMarketBoard(board(at-86400000));
  assert.equal(past.observed,at-86400000);
  assert.equal(past.rates.EUR,undefined);
  assert.equal(ctx.selectMarketRates([past],alt(row)).EUR.toman,309340);
});
test('reject ambiguous, estimated, flagged, wrongly denominated or misdated prices',()=>{
  for(const override of [{price:'3000000'},{price:1},{stale:true},{unit:'coin'},{unit_size:2},
    {quality:['stale']},{source:'unknown'},{currency:'IRT'},{timestamp:new Date(at+360000).toISOString()},
    {timestamp:new Date(at-86400000).toISOString()}])
    assert.equal(alt({...row,...override})?.rates.EUR,undefined);
  assert.equal(alt(row,row),null);
  const bad=board();bad.rates.EUR.fetchedMs--;
  assert.equal(ctx.readMarketBoard(bad).rates.EUR,undefined);
  assert.equal(ctx.readMarketBoard({...board(),updatedAt:'bad'}),null);
});
test('preserve the actual timestamp for every symbol and never roll back a newer observation',()=>{
  const earlier=new Date(at-120000).toISOString();
  const usd={...row,symbol:'USD_IRR_FREE',price:2875000,timestamp:earlier};
  const rates=ctx.selectMarketRates([ctx.readMarketBoard(board())],alt(row,usd));
  const cache={v:3,rates,updatedMs:at};
  assert.equal(rates.USD.fetchedMs,at-120000);
  assert.equal(rates.EUR.fetchedMs,at);
  assert.equal(ctx.selectMarketRates([ctx.readMarketBoard(board())],null,cache).EUR.toman,309340);
  ctx.applyAutoRates(cache);
  assert.equal(ctx.lastRate('USD').at,at-120000);
  assert.equal(ctx.lastRate('EUR').at,at);
  ctx.applyAutoRates(board());
  assert.equal(ctx.lastRate('EUR').rate,309340);
});
test('reject a secondary quote diverging by over 5% from a fresh direct quote',()=>{
  const rates=ctx.selectMarketRates([ctx.readMarketBoard(board())],alt({...row,price:3700000}));
  assert.equal(rates.EUR.toman,309230);
});
test('gold, Emami, ounce and BTC use distinct units and currencies',()=>{
  const item=(symbol,unit,price,currency='IRR')=>({...row,symbol,unit,price,currency});
  const data=alt(item('GOLD_18K_IRR','gram',251000000),item('COIN_EMAMI_IRR','coin',2500000000),
    item('XAU_USD','troy_ounce',3650.5,'USD'),item('BTC_USD','unit',47000,'USD'));
  assert.equal(data.rates.SEKE.toman,250000000);
  assert.equal(data.rates.GOLD18.toman,25100000);
  assert.equal(data.rates.ONS.usd,3650.5);
  assert.equal(data.rates.BTC.usd,47000);
});

