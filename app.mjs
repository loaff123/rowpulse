import {profile,solve} from './core.mjs'
import {parse,csv} from './formats.mjs'

const $=id=>document.getElementById(id)
const presets={}
let zh=false,report,selected
const t=(en,cn)=>zh?cn:en
const pct=v=>v>0&&v<0.0001?'＜0.01%':v<1&&v>0.9999?'＞99.99%':(100*v).toFixed(2)+'%'
const time=v=>v===null?t('None','无'):v+' µs'

// Draw the target once. The same reflectance pattern is used in both panes.
function target(){
  const c=document.createElement('canvas')
  c.width=720
  c.height=460
  const g=c.getContext('2d')
  function box(x,y,w,h,col='#101524'){
    g.fillStyle=col
    g.fillRect(x,y,w,h)
  }
  box(0,0,720,460,'#ffffff')
  for(let i=0;i<16;i++){
    const v=15*i+15
    box(24+i*42,401,42,38,'rgb('+[v,v,v]+')')
    box(24+i*42,19,42,35,i%2?'#1a202c':'#ecf1f6')
  }
  for(const x of [24,575]){
    for(let y=0;y<4;y++)for(let k=0;k<4;k++)if((y+k)%2)
      box(x+k*30,73+y*30,30,30)
    for(let i=0;i<3;i++){
      const u=20/(1<<i)
      for(let k=0;k<120;k+=2*u)box(x+k,216+i*56,u,44)
    }
  }
  g.translate(360,228)
  const tau=Math.PI*2
  for(let i=0;i<48;i++){
    g.beginPath()
    g.moveTo(0,0)
    g.arc(0,0,142,i*tau/48,(i+.5)*tau/48)
    g.fill()
  }
  for(const r of [151,156,24]){
    g.beginPath()
    g.arc(0,0,r,0,tau)
    g.lineWidth=3
    if(r===24){g.fillStyle='#fff';g.fill()}
    g.stroke()
  }
  for(const x of [-179,0,179]){
    box(x-14,-2,28,4)
    box(x-2,-14,4,28)
  }
  return c
}
const chart=target()
function preview(id,row){
  const {job}=report
  const shift=Number($('shift').value)*1000
  const values=profile(job,{...row,phases:row.phases.map(p=>p+shift)}).map(v=>v/(row.scale*row.gap))
  const ctx=$(id).getContext('2d')
  ctx.drawImage(chart,0,0)
  for(let y=0;y<460;y++){
    ctx.fillStyle='rgba(0,0,0,'+(1-Math.sqrt(values[Math.floor(y*job.height/460)]))+')'
    ctx.fillRect(0,y,720,1)
  }
  const i=Number($('probe').value)
  ctx.fillStyle='#26e1ff'
  ctx.fillRect(0,Math.min(456,Math.floor((i+.5)*460/job.height)),720,4)
  return [pct(Math.max(...values)-Math.min(...values)),pct(values[i])]
}
const lookup=e=>report.rows.find(r=>r.exposure===e)
function update(){
  const [a,x]=preview('a',lookup(selected)),[b,y]=preview('b',lookup(report.best))
  $('leftValue').textContent=a+t(' spread',' 行差')
  $('rightValue').textContent=b+t(' spread',' 行差')
  $('phaseValue').textContent='+'+$('shift').value+' µs'
  $('probeValue').textContent=$('probe').value+'  ·  '+x+' / '+y
}
function select(e,reset=true){
  selected=e
  $('compare').value=String(e)
  const r=lookup(e)
  if(reset){
    $('shift').value=0
    $('probe').max=report.job.height-1
    $('probe').value=r.gap
  }
  for(const btn of $('list').children)btn.setAttribute('aria-pressed',String(btn.value===String(e)))
  $('leftTitle').textContent=t('Selected','已选')+' · '+time(e)
  $('rightTitle').textContent=t('Lowest','最低行差')+' · '+time(report.best)
  $('proof').innerHTML='<h2>'+t('Reproduce the worst case','复现最坏情况')+' · '+time(e)+'</h2><p>'+
    t('At zero offset, rows ','偏移归零时，第 ')+
    '<strong>0 '+t('and','和')+' '+r.gap+'</strong>'+t(' differ by ',' 行相差 ')+pct(r.spread/r.scale)+
    t('. Line time is ','。每行间隔为 ')+'<code>'+r.delay+'/'+r.gap+' ns</code>.</p>'+
    '<table><thead><tr>'+[t('Light','光源'),t('Period','周期')+' µs',t('On','亮灯')+' µs',t('Weight','权重'),t('Phase','相位')+' ns'].map(x=>'<th scope="col">'+x+'</th>').join('')+
    '</tr></thead><tbody>'+report.job.lights.map((l,i)=>'<tr><th scope="row">'+(i+1)+'</th>'+[...l,r.phases[i]].map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+
    '</tbody></table><p>'+t('Exact spread','精确行差')+' = <code>('+r.bright+' − '+r.dark+') / '+r.scale+'</code></p>'
  update()
}
function render(reset=false){
  document.documentElement.lang=zh?'zh-Hans':'en'
  $('lang').lang=zh?'en':'zh-Hans'
  const words={
    lang:['简体中文','English'],help:['Guide','指南'],type:['Imaging  /  PWM lighting','成像  /  脉宽调制照明'],
    title:['Rolling shutter banding','卷帘快门条纹'],edit:['Edit setup','编辑参数'],
    viewerTitle:['Simulated test chart','模拟测试卡'],restore:['Reset preview','重置预览'],
    scope:['Each side starts at its own worst timing. Spread is the brightest minus darkest row, relative to all lights at full power.','两侧分别从各自最坏时序开始。行差是最亮行与最暗行的信号差，占所有灯持续全亮信号的比例。'],
    phaseLabel:['Start offset','起始偏移'],probeLabel:['Probe row · left / right','探测行 · 左 / 右'],
    legend:['The cyan line marks the probe. Moving it reads linear signal before the chart shading.','青线标出探测行。读数为叠加测试图案前的线性信号。'],
    options:['Exposure candidates','候选曝光时长'],pick:['Select a row to compare its worst spread.','选择一个曝光时长，比较最坏行差。'],
    save:['Export','导出'],file:['Setup JSON','参数 JSON'],json:['Report JSON','报告 JSON'],csv:['Rows CSV','逐行 CSV'],
    downloadHint:['The report covers every candidate. CSV gives the selected exposure at zero offset.','报告包含全部候选。CSV 导出所选曝光在零偏移下的逐行信号。'],
    footer:['Rectangular pulses · Linear sensor · Calculated in this browser · No uploads','矩形脉冲 · 线性传感器 · 浏览器内计算 · 无数据上传'],
    guideTitle:['Reading the chart','如何读图'],close:['Close','关闭'],editTitle:['Camera and lights','相机与灯光'],
    editHint:['Use whole numbers. Import a setup or edit below, then calculate.','请输入整数。导入参数或在下方编辑，然后计算。'],
    loadText:['Load setup JSON (≤ 1 MiB)','加载参数 JSON（≤ 1 MiB）'],heightText:['Rows (2–4096)','行数（2–4096）'],
    limitText:['Limit (0–10000 bp)','上限（0–10000 基点）'],loText:['Min line time (ns)','最小行间隔（ns）'],hiText:['Max line time (≤ 100000 ns)','最大行间隔（≤ 100000 ns）'],
    lightsText:['1–6 lights, one per line. Period (100–100000 µs), on time (0 to period, µs), weight (1–1000)','1–6 盏灯，每行一盏。周期（100–100000 µs），亮灯时间（0 至周期，µs），权重（1–1000）'],
    exposuresText:['1–48 unique exposures (1–100000 µs), comma separated','1–48 个不同的曝光时长（1–100000 µs），英文逗号分隔'],
    cancel:['Cancel','取消'],apply:['Calculate','计算']
  }
  for(const [k,v] of Object.entries(words))$(k).textContent=t(...v)
  document.title='RowPulse · '+$('title').textContent
  $('sample').setAttribute('aria-label',t('Setup','参数组'))
  const name=$('sample').value
  for(const o of $('sample').options){
    o.textContent=({rig:t('Studio rig','影棚三灯'),sensor:t('35 µs sensor','35 µs 传感器'),custom:t('Custom','自定义')})[o.value]
    o.hidden=o.value==='custom'&&name!=='custom'
  }
  $('notes').innerHTML=[
    t('Choose the shortest pass for motion or the lowest spread for uniformity. A pass means the exact worst row difference meets your limit. 100 basis points (bp) equal 1%. A dark frame can still pass.','需要凝固运动时可选最短达标曝光，注重均匀性时可选最低行差。按精确行差判定，100 基点等于 1%。全黑也可能达标。'),
    t('One line time applies to the entire frame. Each light has an independent starting phase and constant period. Weight is its contribution at full power. Phase measures time since the pulse began at row zero.','整帧共用一个行间隔。各灯初相独立，周期恒定。权重表示全亮贡献，相位表示第零行开始时距脉冲起点的时间。'),
    t('The offset advances all lights equally from each panel’s own worst case. Arrow keys change sliders by one step. Reset restores the darker witness row. The chart uses square-root shading and samples 460 lines. Trust the numerical spread for fine stripes.','偏移将两侧各自最坏时序中的所有灯同步推进。方向键微调，重置定位到最坏情况的暗行。图示采用平方根亮度，采样 460 行。细条纹请以数字为准。'),
    t('This is a simulation. Check brightness, blur, clipping and camera timing with test shots. The 35 µs example uses a published Basler acA4024-8gm line time and an assumed light.','本工具为模拟。请实拍确认亮度、运动模糊、饱和与相机时序。35 µs 示例采用 Basler acA4024-8gm 公开行间隔，灯光为假设。')
  ].map(v=>'<p>'+v+'</p>').join('')
  if(!report){
    $('error').textContent=t('Examples unavailable. Reload the site over HTTP.','示例不可用，请通过 HTTP 重新加载。')
    return
  }
  const {job,rows,fast,best}=report
  const peak=Math.max(...rows.map(r=>r.spread/r.scale))
  $('intro').textContent=({rig:t('Synthetic studio','模拟影棚'),sensor:t('Published line time, assumed lamp','公开行间隔，假设光源'),custom:t('Custom model','自定义模型')})[name]+
    ' · '+job.height+t(' rows',' 行')+' · '+job.line.map(v=>v/1000).filter((v,i,a)=>!i||a[0]!==v).join('–')+t(' µs per row',' µs 行间隔')+' · '+job.lights.length+t(job.lights.length===1?' light':' lights',' 盏灯')+
    (job.lights.every(l=>l[1]===0)?t(' · All lights off. No usable signal.',' · 全部灯关闭，无有效信号。'):'')
  $('stats').innerHTML=[[t('Lowest spread','最低行差'),pct(lookup(best).spread/lookup(best).scale)],[t('Best exposure','最佳曝光'),time(best)],[t('Shortest pass','最短达标'),time(fast)],[t('Spread limit','行差上限'),pct(job.limit/10000)]].map(([a,b])=>'<div><small>'+a+'</small><b>'+b+'</b></div>').join('')
  $('scale').textContent=t('Bars span 0 to ','条形范围为 0 到 ')+pct(peak)+t('. Pass uses unrounded values.','。达标判定采用未舍入值。')
  $('compare').setAttribute('aria-label',t('Selected exposure','所选曝光'))
  $('compare').innerHTML=rows.map(r=>'<option value="'+r.exposure+'">'+t('Compare ','比较 ')+time(r.exposure)+' · '+pct(r.spread/r.scale)+'</option>').join('')
  $('list').innerHTML=rows.map(({exposure:e,spread,scale,pass})=>
    '<button class="choice" value="'+e+'"><b>'+time(e)+'</b><svg aria-hidden="true"><rect width="100%" height="10" rx="3" fill="#d9e0ec"/><rect width="'+(peak?100*spread/scale/peak:0)+'%" height="10" rx="3" fill="'+(pass?'#04714e':'#4363bf')+'"/></svg><span>'+pct(spread/scale)+'</span><em class="'+(pass?'ok':'')+'">'+(pass?t('Pass','达标'):t('Fail','超标'))+'</em></button>').join('')
  if(reset)$('list').scrollTop=0
  select(reset?rows[0].exposure:selected,reset)
  $('board').hidden=false
}
$('lang').onclick=()=>{zh=!zh;render()}
$('help').onclick=()=>$('guide').showModal()
$('close').onclick=()=>$('guide').close()
$('list').onclick=ev=>{
  const btn=ev.target.closest('button')
  if(btn)select(Number(btn.value))
}
$('compare').onchange=()=>select(Number($('compare').value))
$('restore').onclick=()=>select(selected)
$('shift').oninput=$('probe').oninput=update
function load(job){
  report=solve(job)
  render(true)
}
$('sample').onchange=()=>load(presets[$('sample').value]??report.job)
function fill(j){
  for(const [id,v] of Object.entries({height:j.height,limit:j.limit,lo:j.line[0],hi:j.line[1],lights:j.lights.join('\n'),exposures:j.exposures.join(', ')}))$(id).value=v
  $('invalid').textContent=''
}
$('edit').onclick=()=>{
  fill(report.job)
  $('load').value=''
  $('editor').showModal()
}
$('cancel').onclick=()=>$('editor').close()
$('load').onchange=async()=>{
  const file=$('load').files[0]
  if(!file)return
  $('apply').disabled=true
  try{
    if(file.size>1048576)throw Error()
    const job=parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer()))
    if(file===$('load').files[0])fill(job)
  }catch{
    $('invalid').textContent=t('Invalid input. Load a setup JSON. Fields unchanged.','参数文件无效。请导入参数 JSON。表单未更改。')
  }finally{$('apply').disabled=false}
}
$('form').onsubmit=ev=>{
  ev.preventDefault()
  const num=x=>{
    if(!/^[0-9]+$/.test(x.trim()))throw Error()
    return Number(x)
  }
  const nums=x=>x.split(',').map(num)
  try{
    const j={height:num($('height').value),line:[num($('lo').value),num($('hi').value)],lights:$('lights').value.trim().split('\n').map(nums),exposures:nums($('exposures').value),limit:num($('limit').value)}
    report=solve(j)
  }catch(err){
    const key=({height:'heightText',line:'loText',lights:'lightsText',exposures:'exposuresText',limit:'limitText'})[err.message]
    $('invalid').textContent=t('Check positive line times, ordered bounds, integers and commas. ','请检查行间隔为正且最小值不超过最大值、整数和英文逗号。')+(key?$(key).textContent:'')
    return
  }
  $('sample').value='custom'
  render(true)
  $('editor').close()
}
for(const id of ['file','json','csv'])$(id).onclick=()=>{
  const data=id==='csv'?csv(report,selected):JSON.stringify(id==='file'?report.job:report)+'\n'
  const link=document.createElement('a')
  link.download=({file:'setup.json',json:'plan.json',csv:'rows-'+selected+'.csv'})[id]
  link.href=URL.createObjectURL(new Blob([data],{type:id==='csv'?'text/csv':'application/json'}))
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}
try{
  for(const name of ['rig','sensor']){
    const res=await fetch('./examples/'+name+'.json')
    if(!res.ok)throw Error()
    presets[name]=parse(await res.text())
  }
  load(presets.rig)
  $('edit').disabled=$('sample').disabled=false
}catch{render()}
