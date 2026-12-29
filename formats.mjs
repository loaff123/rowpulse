import {profile,validate} from './core.mjs'
export function parse(raw){
  const input=validate(JSON.parse(raw))
  if(raw.replace(/[ \t\n\r]+/g,'')!==JSON.stringify(input))
    throw Error('Use unique plain keys and decimal integers without negative zero or exponents')
  return input
}
export function csv(report,exposure=report.best){
  const row=report.rows.find(r=>r.exposure===exposure)
  if(!row)throw Error('Unknown exposure')
  const data=['exposure_us,row,start_ns_numerator,denominator,signal_numerator,full_scale_numerator']
  profile(report.job,row).forEach((v,i)=>data.push([exposure,i,i*row.delay,row.gap,v,row.scale*row.gap].join(',')))
  return data.join('\r\n')+'\r\n'
}
