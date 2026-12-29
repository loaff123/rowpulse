// Synthetic paired tests. The constructed groups target specific failure modes.
import assert from 'node:assert/strict'
import {performance} from 'node:perf_hooks'
import {solve} from './core.mjs'

const seed=0x5250574d
let state=seed
function pick(a,b){
  state^=state<<13
  state^=state>>>17
  state^=state<<5
  return a+Math.floor((state>>>0)/2**32*(b-a+1))
}
const groups=['ordinary','shortROI','wide','cycles','otherLamp','gridTrap']
function generate(group){
  const line=pick(6000,40000)
  if(group==='cycles'){
    const p=pick(100,8000)
    return {height:pick(16,200),line:[line,line],lights:[[p,pick(1,p-1),100]],
      exposures:[Math.floor(p/2),p,2*p,3*p],limit:0}
  }
  if(group==='otherLamp'){
    // A full cycle of the strongest source leaves half a cycle of the second.
    const p=20*pick(15,75)
    return {height:160,line:[14000,16000],lights:[[p,p/2,pick(101,130)],[3*p/2,3*p/4,100]],
      exposures:[p/2,p,13*p/10,3*p/2,9*p/5],limit:1500}
  }
  if(group==='gridTrap'){
    // At P/5, 2P/5 and 3P/5 all row delays are multiples of P/5.
    // At P/2 two consecutive rows can see opposite halves of the cycle.
    const p=2*pick(50,83)
    return {height:pick(12,80),line:[200*p,600*p],lights:[[p,p/2,100]],
      exposures:[p/2,Math.round(.7*p),Math.round(1.39*p),3*p/2],limit:3000}
  }
  const short=group==='shortROI',wide=group==='wide'
  const height=short?pick(4,24):pick(32,220)
  const width=Math.floor(line*(short?pick(2,10):wide?pick(25,50):pick(0,2))/100)
  const lights=Array.from({length:pick(2,4)},()=>{
    const p=short?pick(100,1600):pick(300,8500)
    return [p,Math.round(p*pick(10,90)/100),pick(1,100)]
  })
  return {height,line:[line-width,line+width],lights,
    exposures:short?[40,125,250,500,625,733,860,950,1000,1100,1250]:
      [250,500,1000,1667,2000,2500,3333,4000,5000,6250,8000,8333,10000,12500,16667,20000],
    limit:pick(100,short?2000:1000)}
}

// Select by smallest numerator/exposure, breaking ties toward shorter settings.
function choose(pairs){
  return pairs.reduce(([a,v],[b,w])=>{
    const diff=BigInt(w)*BigInt(a)-BigInt(v)*BigInt(b)
    return diff<0n||(!diff&&b<a)?[b,w]:[a,v]
  })[0]
}
function strongest(job){
  const [p]=job.lights.reduce((x,y)=>x[2]>=y[2]?x:y)
  return choose(job.exposures.map(e=>[e,Math.min(e%p,p-e%p)]))
}

// Ablation: keep the analytic per-lamp phase optimum and all row gaps,
// but evaluate the shared line time only on a small integer-ns grid.
// Generated jobs always have an integer midpoint.
function sample(job,grid){
  const [a,b]=job.line,m=(a+b)/2
  const times=grid?[...new Set([a,m,b])]:[m]
  const denom=1000*job.lights.reduce((s,l)=>s+l[2],0)
  const pairs=job.exposures.map(e=>{
    const terms=job.lights.map(([p,on,w])=>[
      1000*p,1000*Math.min(e%p,p-e%p,on,p-on),w])
    let top=0
    for(const t of times)for(let k=1;k<job.height;k++){
      let value=0
      for(const [p,cap,w] of terms){
        const r=(k*t)%p
        value+=Math.min(cap,r,p-r)*w
      }
      top=Math.max(top,value)
    }
    return [e,top]
  })
  const best=choose(pairs)
  const passing=pairs.filter(([e,v])=>v*10000<=job.limit*e*denom)
  return {best,fast:passing.length?Math.min(...passing.map(x=>x[0])):null,pairs}
}

const methods={longest:j=>Math.max(...j.exposures),strongest,
  nominal:j=>sample(j,false),three:j=>sample(j,true),full:solve}
const names=Object.keys(methods)
function permutations(xs){
  return xs.length?xs.flatMap(x=>permutations(xs.filter(y=>x!==y)).map(p=>[x,...p])):[[]]
}
const times=Object.fromEntries(names.map(n=>[n,[]]))
const trials=permutations(names).flatMap(order=>groups.map(group=>({group,order,job:generate(group)})))
function run({order,group,job},warm=false){
  const result={}
  for(const name of order){
    const start=performance.now()
    result[name]=methods[name](job)
    const elapsed=performance.now()-start
    if(!warm)times[name].push(elapsed)
  }
  const {best,fast,rows}=result.full
  const get=e=>rows.find(x=>x.exposure===e)
  const optimum=get(best)
  assert.equal(best,choose(rows.map(x=>[x.exposure,x.spread])))
  assert.equal(fast,rows.find(x=>x.pass)?.exposure??null)
  for(const [i,[e,v]] of result.nominal.pairs.entries()){
    assert.ok(v<=result.three.pairs[i][1]&&result.three.pairs[i][1]<=get(e).spread)
  }
  const out={group,job,best,fast,spread:optimum.spread,scale:optimum.scale}
  for(const name of names.slice(0,-1)){
    const r=result[name]
    const selected=get(r.best??r)
    const value=BigInt(selected.spread)*BigInt(optimum.scale)-
      BigInt(optimum.spread)*BigInt(selected.scale)
    assert.ok(value>=0n)
    const regret=10000*Number(value)/optimum.scale/selected.scale
    const detail={exposure:selected.exposure,spread:selected.spread,scale:selected.scale,
      pass:selected.pass,tie:value===0n,regretBp:regret}
    if(r.pairs){
      detail.estimated=r.pairs.find(x=>x[0]===r.best)[1]
      detail.fast=r.fast
      detail.unsafeFast=r.fast!==null&&!get(r.fast).pass
      assert.ok(fast===null||r.fast!==null&&r.fast<=fast)
      assert.equal(detail.unsafeFast,r.fast!==fast)
    }
    out[name]=detail
  }
  return out
}
for(const item of trials.slice(0,30))run(item,true)
const rows=trials.map(x=>run(x))
const rounded=x=>+x.toFixed(6)
function summarize(items){
  const count=f=>items.filter(f).length
  const data={jobs:items.length,feasible:count(x=>x.fast!==null)}
  for(const name of names.slice(0,-1)){
    const all=items.map(x=>x[name])
    const z=data[name]={equalRisk:count(x=>x[name].tie),
      sameChoice:count(x=>x[name].exposure===x.best),
      overLimit:count(x=>!x[name].pass),
      avoidable:count(x=>!x[name].pass&&x.fast!==null),
      meanRegretBp:rounded(all.reduce((s,x)=>s+x.regretBp,0)/items.length),
      maxRegretBp:rounded(Math.max(...all.map(x=>x.regretBp)))}
    if('estimated' in all[0]){
      z.underestimated=count(x=>x[name].estimated<x[name].spread)
      z.unsafeFast=count(x=>x[name].unsafeFast)
      z.falseFeasible=count(x=>x.fast===null&&x[name].fast!==null)
    }
  }
  return data
}
const all=summarize(rows)
const randomized=summarize(rows.filter(x=>groups.slice(0,3).includes(x.group)))
const byGroup=Object.fromEntries(groups.map(g=>[g,summarize(rows.filter(r=>r.group===g))]))
const examples={
  sameRisk:rows.find(x=>x.group==='cycles'),
  otherLamp:rows.find(x=>x.group==='otherLamp'&&!x.strongest.pass),
  gridTrap:rows.find(x=>x.group==='gridTrap'&&!x.three.pass),
  ordinary:rows.find(x=>x.group==='ordinary'&&x.strongest.regretBp>0),
  ordinaryTie:rows.find(x=>x.group==='ordinary'&&x.longest.tie),
  missedPeak:rows.find(x=>x.group==='shortROI'&&x.three.estimated<x.three.spread)
}
for(const x of Object.values(examples))assert.ok(x)
assert.equal(byGroup.cycles.longest.equalRisk,120)
assert.equal(byGroup.otherLamp.strongest.avoidable,120)
assert.equal(byGroup.gridTrap.three.avoidable,120)
const ms={}
for(const name of names){
  const t=times[name].sort((x,y)=>x-y)
  const at=q=>rounded(t[Math.ceil(q*t.length)-1])
  ms[name]={p50:at(.5),p95:at(.95),max:at(1)}
}
const stress=[]
for(const [key,line] of [['tight',[99990,100000]],['wide',[1,100000]]]){
  const job={height:4096,line,lights:[101,103,107,109,113,127].map((p,i)=>[p,(p-1)/2,1000-i]),
    exposures:Array.from({length:48},(_,i)=>100000-911*i),limit:5}
  const start=performance.now()
  const {best,fast,rows}=solve(job)
  ms[key]=rounded(performance.now()-start)
  assert.equal(rows.length,48)
  assert.equal(best,choose(rows.map(x=>[x.exposure,x.spread])))
  stress.push({key,job,best,fast,selected:rows.find(x=>x.exposure===best)})
}
const rssKiB=process.resourceUsage().maxRSS
console.log(JSON.stringify({seed,design:'Synthetic only. Xorshift32, 120 jobs per group. One JS thread, no timeout. 30 warmups. All 120 method orders once per group. Only full computes witnesses. Times exclude comparison checks. Randomized pools ordinary, shortROI and wide. Cycles, otherLamp and gridTrap are constructed controls.',
  measures:'Equal risk allows different choices. Regret is excess worst spread in basis points of full scale. Over limit includes infeasible jobs. Avoidable means another candidate passes. Underestimated compares the selected setting to its modelled continuous worst case. Unsafe fast counts sampled shortest passing settings that actually fail, including false feasibility.',
  all,randomized,byGroup,examples,stress,ms,rssKiB},null,2))
if(ms.tight>=3000||ms.wide>=3000||rssKiB>=384*1024)process.exitCode=1
