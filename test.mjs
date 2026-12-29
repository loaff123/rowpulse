import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {solve,profile,integrated,validate} from './core.mjs'
import {parse,csv} from './formats.mjs'

const read=f=>readFileSync(new URL(f,import.meta.url),'utf8')
const rig=parse(read('examples/rig.json'))
const single={height:2,line:[50000,50000],lights:[[100,50,1]],exposures:[50],limit:0}
const row=opts=>solve({...single,...opts}).rows[0]
test('two half cycles in opposition',()=>{
  assert.deepEqual(row(),{exposure:50,spread:50000,scale:50000,pass:false,
    gap:1,delay:50000,phases:[0],bright:50000,dark:0})
})
test('wrapping pulses and signed phases',()=>{
  assert.equal(integrated(100,40,125,-10),55)
  assert.equal(integrated(100,40,225,38),82)
})
test('periodic cancellation and shorter tie',()=>{
  const r=solve({...single,exposures:[200,100,50]})
  assert.equal(r.best,100)
  assert.equal(r.fast,100)
  assert.deepEqual(r.rows.map(x=>x.exposure),[50,100,200])
})
test('steady and off sources still count toward full scale',()=>{
  const r=row({lights:[[500,500,3],[543,0,2],[100,50,1]]})
  assert.deepEqual([r.scale,r.bright,r.dark],[300000,200000,150000])
  assert.equal(row({lights:[[120,0,1]]}).spread,0)
})
test('inclusive threshold and no feasible setting',()=>{
  const j={...single,line:[10000,10000]}
  assert.equal(solve({...j,limit:2000}).fast,50)
  assert.equal(solve({...j,limit:1999}).fast,null)
})
test('no delay between disjoint feasible intervals',()=>{
  const r=row({height:3,line:[30000,31000]})
  assert.deepEqual([r.gap,r.delay,r.spread],[2,60000,40000])
})
test('attain a fractional line time in the interior',()=>{
  const r=row({height:4,line:[16000,17000]})
  assert.deepEqual([r.gap,r.delay,r.spread],[3,50000,50000])
})
test('touching intervals prefer smaller gap',()=>{
  assert.equal(row({height:4,line:[25000,50000]}).gap,1)
})
test('shared delay can prevent simultaneous lamp maxima',()=>{
  const j={height:2,line:[1,100000],lights:[[100,50,1],[200,100,1]],exposures:[75]}
  const r=row(j)
  assert.equal(r.spread,100000)
  // At 75 us both lamps reach their caps. Change exposure to shift the caps.
  const q=row({...j,exposures:[125],lights:[[100,50,1],[240,120,1]]})
  assert.equal(q.spread,100000)
  assert.equal(q.delay,75000)
})
test('timing example',()=>{
  const s=solve(parse(read('examples/sensor.json')))
  assert.equal(s.best,10000)
  assert.equal(s.fast,10000)
  assert.equal(s.rows[1].spread,119*35000)
})
test('three-light choices and report bytes',()=>{
  const s=solve(rig)
  assert.deepEqual([s.fast,s.best],[3000,3100])
  assert.equal(JSON.stringify(s)+'\n',read('evidence/plan.json'))
})
test('object field order is canonical, lamp order preserved',()=>{
  const shuffled=Object.fromEntries(Object.entries(rig).reverse())
  assert.equal(JSON.stringify(solve(shuffled)),JSON.stringify(solve(rig)))
})
test('do not retain mutable input',()=>{
  const j=structuredClone(rig)
  const report=solve(j)
  j.lights[0][0]++
  assert.deepEqual(report.job,rig)
})
test('grid trap concealed by endpoints and midpoint',()=>{
  const j=JSON.parse(read('evidence/benchmark.json')).examples.gridTrap.job
  assert.equal(solve(j).best,181)
  for(const value of [26000,52000,78000])
    assert.equal(solve({...j,line:[value,value]}).best,195)
})
test('maximum power, long exposure and maximum gap scaling stay exact',()=>{
  const j={...single,height:4096,lights:Array(6).fill([100000,100000,1000]),exposures:[100000],limit:10000}
  const r=row(j)
  const p=profile(j,{...r,gap:4095,delay:4095*50000})
  assert.ok(p.every(x=>x===2457000000000000&&Number.isSafeInteger(x)))
})
test('phase grid enumerated independently from lit microseconds',()=>{
  const light=[100,37,1]
  for(let d=1;d<=100;d+=3)for(let e=1;e<=202;e+=7){
    let top=0
    const count=x=>Math.floor(x/100)*37+Math.min(x%100,37)
    for(let i=0;i<100;i++)
      top=Math.max(top,count(i+e)-count(i)-count(i+d+e)+count(i+d))
    assert.equal(row({line:[d*1000,d*1000],lights:[light],exposures:[e]}).spread,1000*top)
  }
})
test('every profile spans the claimed interval, including broad timing bounds',()=>{
  let seed=42
  function rand(n){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    return seed%n
  }
  for(let i=0;i<100;i++){
    const j={height:2+rand(4095),line:[1+rand(50000),50001+rand(50000)],limit:97,
      exposures:[1,99999,100000,25000,300],lights:Array.from({length:6},()=>{
        const p=100+rand(99901)
        return [p,rand(p+1),1000]
      })}
    for(const r of solve(j).rows){
      const p=profile(j,r)
      assert.ok(p.every(Number.isSafeInteger))
      assert.equal(Math.max(...p),r.bright*r.gap)
      assert.equal(Math.min(...p),r.dark*r.gap)
    }
  }
})
test('CSV includes fractional row times',()=>{
  const r=solve({...single,height:4,line:[16000,17000]})
  assert.equal(csv(r).split('\r\n')[2],'50,1,50000,3,100000,150000')
  assert.throws(()=>csv(r,57))
})
test('strict JSON numeric and key handling',()=>{
  const s=JSON.stringify(single)
  for(const x of ['2.0','2e0','2.00000000000000001','2,"height":2'])
    assert.throws(()=>parse(s.replace(':2,',':'+x+',')))
  assert.throws(()=>parse(s.replace(':0}',':-0}')))
  assert.throws(()=>parse(s.replace('height','heig\\u0068t')))
  assert.deepEqual(parse(JSON.stringify(single,null,2)),single)
})
test('schema, duplicate settings, array and safety boundaries',()=>{
  for(const extra of [{height:true},{height:1},{height:4097},{line:[1]},{line:[3,1]},
    {line:[0,1]},{line:[1,100001]},{lights:[]},{lights:[[100,101,1]]},{lights:[[100,90,0]]},
    {lights:Array(7).fill(single.lights[0])},{exposures:Array(1)},{exposures:[100,100]},
    {exposures:Array.from({length:49},(_,i)=>i+1)},{exposures:[0]},{limit:NaN},{limit:10001},{other:1}])
    assert.throws(()=>validate({...rig,...extra}))
})
test('CLI rejects a damaged report, bad options and missing files',()=>{
  const cli=(...args)=>spawnSync(process.execPath,['cli.mjs',...args],{cwd:new URL('.',import.meta.url),encoding:'utf8'})
  const bad=cli('verify','examples/rig.json','evidence/damaged.json')
  assert.equal(bad.status,1)
  assert.match(bad.stderr,/Report mismatch/)
  for(const args of [['demo','oops'],['plan','missing'],['csv','examples/rig.json','1e3'],['verify']])
    assert.equal(cli(...args).status,1)
})
test('tiny nonzero risk never passes a zero threshold',()=>{
  const r=row({line:[1,1],lights:[[100000,50000,1]],exposures:[99999]})
  assert.equal(r.spread,1)
  assert.equal(r.pass,false)
})
test('risk decision invariant to lamp order and common weight scaling',()=>{
  const s=solve(rig)
  const r=solve({...rig,lights:[...rig.lights].reverse().map(([p,a,w])=>[p,a,200*w])})
  assert.deepEqual([r.fast,r.best],[s.fast,s.best])
  for(const [i,x] of s.rows.entries()){
    assert.equal(r.rows[i].spread,x.spread*200)
    assert.deepEqual(r.rows[i].phases,[...x.phases].reverse())
  }
})
