// Input times in microseconds except line. Internal times and phases in ns.
const within=(n,lo,hi)=>Number.isSafeInteger(n)&&n>=lo&&n<=hi
const array=(a,lo,hi)=>Array.isArray(a)&&within(a.length,lo,hi)
const mod=(x,p)=>((x%p)+p)%p

export function validate(j){
  if(!j||Object.keys(j).length!==5||Object.keys(j).sort().join('|')!=='exposures|height|lights|limit|line')throw Error('fields')
  if(!within(j.height,2,4096))throw Error('height')
  if(!array(j.line,2,2)||!within(j.line[0],1,100000)||!within(j.line[1],j.line[0],100000))throw Error('line')
  if(!within(j.limit,0,10000))throw Error('limit')
  if(!array(j.lights,1,6))throw Error('lights')
  for(const a of j.lights){
    if(!array(a,3,3)||!within(a[0],100,100000)||!within(a[1],0,a[0])||!within(a[2],1,1000))throw Error('lights')
  }
  if(!array(j.exposures,1,48)||new Set(j.exposures).size!==j.exposures.length||
    ![...j.exposures].every(e=>within(e,1,100000)))throw Error('exposures')
  return j
}

// Whole cycles plus overlap with the current and next lit intervals.
export function integrated(period,on,exposure,phase){
  const x=mod(phase,period),tail=exposure%period
  return Math.floor(exposure/period)*on+
    Math.max(0,Math.min(tail,on-x))+Math.min(on,Math.max(0,x+tail-period))
}

// A constant line time shared by the sensor gives a union of delay intervals.
// Once two consecutive intervals touch, so do all subsequent pairs.
function intervals({height,line:[lo,hi]}){
  const list=[]
  for(let g=1;g<height;g++){
    if(g*hi>=(g+1)*lo){
      list.push([g*lo,(height-1)*hi])
      break
    }
    list.push([g*lo,g*hi])
  }
  return list
}

function worst(domains,lamps){
  let spread=-1,delay
  const ceiling=lamps.reduce((a,[p,c,w])=>a+c*w,0)
  function visit(d){
    let value=0
    for(let i=0;i<lamps.length;i++){
      const lamp=lamps[i],p=lamp[0],r=d%p
      value+=lamp[2]*Math.min(lamp[1],r,p-r)
    }
    if(value>spread||(value===spread&&d<delay)){
      spread=value
      delay=d
    }
  }
  for(const [lo,hi] of domains){
    visit(lo)
    if(spread===ceiling)break
    if(lo===hi)continue
    visit(hi)
    // Each source gives a clipped triangle in delay. Between these knots
    // their weighted sum is affine. The maximum has an integral witness.
    for(const [p,c] of lamps){
      if(!c)continue
      for(let k=Math.floor(lo/p)*p;k<=hi;k+=p){
        if(k>lo)visit(k)
        if(k+c>lo&&k+c<hi)visit(k+c)
        if(k+p-c>lo&&k+p-c<hi&&p!==2*c)visit(k+p-c)
      }
    }
    if(spread===ceiling)break
  }
  return {spread,delay}
}

function setting(j,domains,exposure){
  const e=exposure*1000
  const lamps=j.lights.map(([period,on,w])=>{
    const p=period*1000,a=on*1000,r=e%p
    return [p,Math.min(a,p-a,r,p-r),w,a]
  })
  const {spread,delay}=worst(domains,lamps)
  const gap=Math.ceil(delay/j.line[1])
  const scale=e*lamps.reduce((v,x)=>v+x[2],0)
  let bright=0,dark=0
  const phases=lamps.map(([p,,w,a])=>{
    let best=-Infinity,phase
    // Overlap difference changes slope only at these two sets of knots.
    for(const k of [0,a,-e,a-e])for(const x of [k,k-delay]){
      const t=mod(x,p)
      const delta=integrated(p,a,e,t)-integrated(p,a,e,t+delay)
      if(delta>best||(delta===best&&t<phase)){phase=t;best=delta}
    }
    bright+=w*integrated(p,a,e,phase)
    dark+=w*integrated(p,a,e,phase+delay)
    return phase
  })
  if(bright-dark!==spread||gap*j.line[0]>delay||gap>=j.height)throw Error('inconsistent witness')
  const pass=spread*10000<=j.limit*scale
  return {exposure,spread,scale,pass,gap,delay,phases,bright,dark}
}

export function solve(input){
  const {height,line,lights,exposures,limit}=validate(input)
  const job=structuredClone({height,line,lights,exposures,limit})
  const domains=intervals(job)
  const rows=[...job.exposures].sort((a,b)=>a-b).map(e=>setting(job,domains,e))
  const best=rows.reduce((a,b)=>BigInt(a.spread)*BigInt(b.scale)<=BigInt(b.spread)*BigInt(a.scale)?a:b).exposure
  return {job,rows,best,fast:rows.find(r=>r.pass)?.exposure??null}
}

// Keep rational line times exact by evaluating in units of 1/gap ns.
// Pass a row from solve(job). A second exposure can replay the same scene.
export function profile(job,row,exposure=row.exposure){
  const {gap,delay,phases}=row
  return Array.from({length:job.height},(_,i)=>{
    let total=0
    for(const [k,[p,a,w]] of job.lights.entries())
      total+=w*integrated(p*1000*gap,a*1000*gap,exposure*1000*gap,phases[k]*gap+i*delay)
    return total
  })
}
