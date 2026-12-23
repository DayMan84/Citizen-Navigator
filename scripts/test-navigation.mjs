import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {buildSync} from 'esbuild'
const mod={}
const bundle=buildSync({stdin:{contents:['data/stanton','nav/liveNav','nav/telemetry','nav/flightLab','nav/terrainMatch','nav/frames'].map(n=>"export * from './src/"+n+"'").join('\n'),resolveDir:process.cwd()},jsx:'automatic',packages:'external',bundle:true,platform:'node',write:false})
new Function('module','require',bundle.outputFiles[0].text)(mod,createRequire(import.meta.url))
const {getBodies,fixReadout,Tracker,parseGrid,groundHeight,requestInterval,replay,globalToLocalKm}=mod.exports
const world={id:'test',kind:'moon',radiusKm:1000,position:[0,0,0]}
getBodies().push(world)
const fix={at:1000,source:'clipboard',x:0,y:1000500,z:0}
function frame(t,flight={}) {
  return {at:1000+t,gameAt:1000+t,sequence:1+t/50,actor:true,locations:[],
    flight:{altitude:500,radar:500,climb:0,speed:100,heading:0,coupled:true,landed:false,...flight}}
}
test('clock uses game delta despite packet jitter, ASL corrects climb bias',()=>{
  const tr=new Tracker()
  tr.update(frame(0),fix)
  const result=tr.update({...frame(500,{climb:1}),at:1900},null)
  assert(Math.abs(result.pos[2]-50)<0.01)
  assert(Math.abs(Math.hypot(...result.pos)-1000500)<0.2)
  for(let t=1000;t<=60000;t+=500) {
    const pos=tr.update(frame(t,{climb:1}),null).pos
    assert(Math.abs(Math.hypot(...pos)-1000500)<0.3)
  }
  assert(!tr.update(frame(3000),null).pos)
})
test('parked ship stays fixed on a spinning moon and asks for a new fix at launch',()=>{
  world.rotationSpeedHours=2
  try {
    const tr=new Tracker()
    const parked=t=>frame(t,{landed:true,speed:0,radar:5})
    tr.update(parked(0),fix)
    let last
    for(let n=1;n<=180;n++)last=tr.update(parked(n*1000),null)
    const expected=globalToLocalKm([fix.x,fix.y,fix.z],world,fix.at)
    const actual=globalToLocalKm(last.pos,world,181000)
    assert(Math.hypot(...expected.map((x,k)=>x-actual[k]))<1e-7)
    assert.equal(last.confidence,'TRACKING')
    assert(!tr.update(frame(181000),null).pos)
  } finally {delete world.rotationSpeedHours}
})
test('scheduler respects minimum, approach, stationary and quantum states',()=>{
  const decide=(f,close=false)=>requestInterval(20000,1000,f,'TRACKING',5,close)
  assert.equal(decide(frame(0)),90000)
  assert.equal(decide(frame(0),true),20000)
  assert.equal(decide(frame(0,{speed:0,landed:true,radar:2})),Infinity)
  assert.equal(decide({...frame(0),qt:{state:4}}),Infinity)
  assert.equal(decide(undefined),20000)
  assert.equal(decide(frame(0,{coupled:false})),20000)
})
const degree=180/Math.PI/1000500
function grid(height){
  const metres=[]
  for(let y=80;y>=-80;y--)for(let x=-80;x<=80;x++)metres.push(height(x*10,y*10))
  return parseGrid({system:'stanton',body:'test',build:'simulated',north:800*degree,west:-800*degree,stepDeg:10*degree,width:161,height:161,metres})
}
function fly(height,steps=120){
  const tr=new Tracker()
  tr.setGrid(grid(height))
  let result
  for(let k=0;k<=steps;k++) {
    const f=frame(k*50,{coupled:false,radar:500-height(k*5,0)})
    result=tr.update(f,k===0?fix:null)
  }
  return result
}
const hills=(x,y)=>120*Math.exp(-((x-220)**2+y*y)/6000)+60*Math.exp(-((x-430)**2+y*y)/4000)
test('north-facing ship moving east matches distinctive hills',()=>{
  const result=fly(hills)
  assert.equal(result.course,90)
  assert.equal(result.confidence,'ESTIMATED')
  assert(Math.abs(result.pos[0]+600)<0.1)
  assert(Math.abs(fly(hills,119).pos[0]+595)<0.1)
})
test('flat, mirrored hills and missing terrain cannot identify course',()=>{
  for(const fn of [()=>0,(x,y)=>hills(Math.abs(x),y),(x,y)=>x<0?null:hills(x,y)])assert(!fly(fn).pos)
  assert.equal(groundHeight({altitude:500,radar:-1}),undefined)
})
test('replay holds out the second measurement',()=>{
  const r=replay([{frame:frame(0),fix},{frame:frame(1000),fix:{...fix,at:2000,z:130}}])
  assert.equal(r.checked,1)
  assert(Math.abs(r.mean-30)<0.1)
})
test('estimates keep the age of the original coordinate, including long parking stops',()=>{
  const player={...fix,source:'telemetry',at:75000}
  assert.match(fixReadout(76000,player,'TRACKING',1000).text,/FIX 1m 15s/)
  assert.equal(fixReadout(76000,{...player,label:'LAST KNOWN'},'LOST',1000).state,'LAST KNOWN')
  assert.equal(fixReadout(76000,null,'LOST',1000).text,'LOST')
  assert.equal(fixReadout(76000,{...player,label:'APPROXIMATE'},'APPROXIMATE',1000).text,'APPROXIMATE')
})
test('large recent corrections shorten adaptive timing, clean segments can stay longer',()=>{
  function segment(miss){
    const tracker=new Tracker()
    tracker.update(frame(0),fix)
    for(let t=100;t<10000;t+=100) tracker.update(frame(t),null)
    const measured={...fix,at:11000,x:miss,z:1000}
    tracker.update(frame(10000),measured)
    assert(Math.abs(tracker.lastCorrection-miss)<1)
    assert.equal(tracker.measuredAt,11000)
    let r
    for(let t=10100;t<=30000;t+=100)r=tracker.update(frame(t),null)
    const interval=requestInterval(20000,31000,frame(30000),r.confidence,r.drift,false)
    tracker.reset(32000)
    assert.equal(tracker.lastCorrection,undefined)
    assert.equal(tracker.measuredAt,undefined)
    return interval
  }
  assert.equal(segment(0),90000)
  assert.equal(segment(300),20000)
})
test('manual corrections and large discontinuities do not teach the drift model',()=>{
  for(const correction of [{x:4000},{source:'manual',x:200}]){
    const tracker=new Tracker()
    tracker.update(frame(0),fix)
    for(let t=100;t<10000;t+=100) tracker.update(frame(t),null)
    tracker.update(frame(10000),{...fix,at:11000,z:1000,...correction})
    assert.equal(tracker.lastCorrection,undefined)
  }
})
