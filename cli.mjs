import {statSync,readFileSync} from 'node:fs'
import {solve} from './core.mjs'
import {parse,csv} from './formats.mjs'

function read(file){
  const s=statSync(file)
  if(!s.isFile()||s.size>1048576)throw Error('Expected a regular file of at most 1 MiB')
  return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(readFileSync(file))
}
function main([op,file,extra,...rest]){
  const usage='Usage: node cli.mjs demo | plan FILE | csv FILE [EXPOSURE_US] | verify FILE REPORT'
  if(rest.length)throw Error(usage)
  if(op==='demo'&&file===undefined){
    for(const name of ['rig','sensor']){
      const r=solve(parse(read(new URL('./examples/'+name+'.json',import.meta.url))))
      console.log(name,'best',r.best,'us, shortest pass',r.fast??'none')
      for(const x of r.rows)console.log(x.exposure+' us',(100*x.spread/x.scale).toFixed(4)+'%',x.pass?'PASS':'FAIL','rows 0 and',x.gap)
    }
    return
  }
  if(!file || !['plan','csv','verify'].includes(op) ||
      (op==='plan'&&extra!==undefined)||(op==='verify'&&!extra)||
      (op==='csv'&&extra!==undefined&&!/^[1-9][0-9]{0,5}$/.test(extra)))throw Error(usage)
  const report=solve(parse(read(file)))
  if(op==='csv')return process.stdout.write(csv(report,extra===undefined?report.best:Number(extra)))
  const data=JSON.stringify(report)+'\n'
  if(op==='plan')return process.stdout.write(data)
  if(data!==read(extra))throw Error('Report mismatch')
  console.log('Verified')
}
try{main(process.argv.slice(2))}catch(err){
  console.error(err instanceof SyntaxError?'Invalid JSON':err.message)
  process.exitCode=1
}
