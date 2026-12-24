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
  assert.equal(decide(frame(0,{altitude:undefined})),20000)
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

test('in space, two fixes give a course and the live speed carries the position along it',()=>{
  const space=(t,flight)=>frame(t,{altitude:undefined,radar:-1,heading:0,...flight})
  // Closing on the test moon from 60 km up at 200 m/s, slowing to 100 m/s after the second fix.
  const at=(t,y)=>({at:1000+t,source:'clipboard',x:0,y,z:0})
  const tr=new Tracker()
  let y=1060000,r=tr.update(space(0,{speed:200}),at(0,y))
  assert.equal(r.confidence,'FIXED')
  for(let t=200;t<=20000;t+=200){ y-=40; r=tr.update(space(t,{speed:200}),t===20000?at(t,y):null) }
  assert.equal(r.confidence,'FIXED')
  let before=y
  for(let t=20200;t<=80000;t+=200){
    y-=20
    r=tr.update(space(t,{speed:100}),null)
    assert.equal(r.confidence,'ESTIMATED')
    assert(r.pos[1]<before,'moves on every frame'); before=r.pos[1]
  }
  assert(Math.abs(r.pos[1]-y)<1 && r.drift>=6000*0.05,JSON.stringify(r))
  // Without a new fix it stops after two minutes.
  for(let t=80200;t<=142000;t+=200) r=tr.update(space(t,{speed:100}),null)
  assert(!r.pos)
})
test('in space, no course from one fix, a detour, a jump or a gap in telemetry',()=>{
  const space=(t,extra={},flight={})=>({...frame(t,{altitude:undefined,radar:-1,speed:200,...flight}),...extra})
  const run=(mid,end)=>{
    const tr=new Tracker()
    tr.update(space(0),{at:1000,source:'clipboard',x:0,y:1060000,z:0})
    for(let t=200;t<20000;t+=200) mid(tr,t)
    tr.update(space(20000),end&&{at:21000,source:'clipboard',x:0,y:end,z:0})
    return Boolean(tr.update(space(22000-1000),null).pos)
  }
  const plain=(tr,t)=>tr.update(space(t),null)
  assert.equal(run(plain,1056000),true)
  assert.equal(run(plain,null),false)
  assert.equal(run(plain,1058500),false,'flew 4 km but moved 1.5 km')
  assert.equal(run((tr,t)=>tr.update(space(t,t===10000?{qt:{state:4}}:{}),null),1056000),false)
  assert.equal(run((tr,t)=>(t<8000||t>12000)&&plain(tr,t),1056000),false)
})
test('a course from space carries on over the ground when altitude returns',()=>{
  const tr=new Tracker(),fall=(t,y,alt)=>frame(t,{altitude:alt,radar:alt??-1,speed:200,climb:-200})
  let y=1034000
  tr.update(fall(0),{at:1000,source:'clipboard',x:0,y,z:0})
  for(let t=200;t<20000;t+=200){y-=40;tr.update(fall(t),null)}
  y-=40;tr.update(fall(20000),{at:21000,source:'clipboard',x:0,y,z:0})
  for(let t=20200;t<=25000;t+=200){y-=40;tr.update(fall(t),null)}
  let r
  for(let t=25200;t<=30000;t+=200){y-=40;r=tr.update(fall(t,0,y-1000000),null);assert(r.pos,'at '+t)}
  assert(Math.abs(Math.hypot(...r.pos)-y)<60,JSON.stringify([r.pos,y]))
})

test('distance to a planet or moon is to its surface, and arrival still counts from its centre',()=>{
  const {computeNavStatus,trackPointFor,toSurfaceM,shownDistanceM,arrivalRadiusM}=mod.exports
  const target={id:'test',name:'Test',place:world,position:[0,0,0],role:'destination'}
  const from=km=>computeNavStatus([trackPointFor([0,km*1000,0],1000)],[target],1000)
  const near=(a,b)=>assert(Math.abs(a-b)<1e-3,a+' '+b)
  near(from(1001.2).active.distanceM,1200)
  near(from(5000).active.distanceM,4e6)
  near(from(5000).totalRemainingM,4e6)
  near(from(999).active.distanceM,0)
  const edge=arrivalRadiusM(world)/1000
  assert.equal(from(edge-1).withinArrival,true)
  assert.equal(from(edge+1).withinArrival,false)
  // Over the ground the radar height is the distance, so both readouts agree. Not over another world, or without radar.
  const leg=from(1001.2).active
  assert.equal(shownDistanceM(leg,'test',1180),1180)
  near(shownDistanceM(leg,'other',1180),1200)
  near(shownDistanceM(leg,'test',-1),1200)
  assert.equal(shownDistanceM(null,'test',5),undefined)
  assert.equal(toSurfaceM({kind:'station',radiusKm:3},5000),5000)
  assert.equal(toSurfaceM({kind:'planet',shape:'asteroid',radiusKm:75},5000),5000)
})

/** Hovers for a while after one fix, and gives the last result. `y` is how far from the middle of the test moon. */
function hover(minutes,flight,y=1000050,start=0){
  const tr=new Tracker()
  let r
  for(let t=start;t<=start+minutes*60000;t+=200){
    r=tr.update(frame(t,{altitude:50,radar:50,speed:0.1,...flight}),t===start?{at:1000+t,source:'clipboard',x:0,y,z:0}:null)
    if(t>start+1600&&!r.pos)return {lost:(t-start)/1000}
  }
  return r
}
test('a hovering ship keeps its place while mining, coupled or not, and beside an asteroid',()=>{
  world.rotationSpeedHours=2
  try {
    for(const flight of [{},{coupled:false},{coupled:undefined}]){
      const r=hover(15,flight)
      assert(r.pos,JSON.stringify([flight,r]))
      const [a,b]=[globalToLocalKm([0,1000050,0],world,1000),globalToLocalKm(r.pos,world,1000+15*60000)]
      assert(Math.hypot(...a.map((v,k)=>v-b[k]))<1e-3,'stays over the same ground')
      assert.equal(r.confidence,'TRACKING')
      assert(Math.abs(r.drift-90)<1,'only as unsure as it has moved')
    }
  } finally {delete world.rotationSpeedHours}
  const space=hover(15,{altitude:undefined,radar:-1},1300000)
  assert.deepEqual(space.pos,[0,1300000,0])
  assert.equal(space.confidence,'TRACKING')
})
test('creeping between rocks decoupled is roughly placed, then given up, and fast flight is not guessed',()=>{
  const slow=hover(1,{coupled:false,speed:10})
  assert.equal(slow.confidence,'ESTIMATED')
  assert(Math.abs(slow.drift-600)<20)
  const far=hover(3,{coupled:false,speed:10})
  assert(Math.abs(far.lost-100)<2,JSON.stringify(far))
  assert(hover(1,{coupled:false,speed:100}).lost<2)
})
test('coupled flight carries on after a long hover, for two minutes of moving',()=>{
  const tr=new Tracker()
  tr.update(frame(0,{speed:0}),fix)
  for(let t=200;t<=600000;t+=200)tr.update(frame(t,{speed:0}),null)
  let r
  for(let t=600200;t<=610000;t+=200){r=tr.update(frame(t),null);assert(r.pos,'at '+t)}
  assert(Math.abs(r.pos[2]-1000)<5,'1 km north after ten seconds: '+r.pos[2])
  let lost
  for(let t=610200;t<=900000&&!lost;t+=200)if(!tr.update(frame(t),null).pos)lost=t
  assert(Math.abs(lost-720000)<1000,String(lost))
})
test('a hovering ship needs few fixes, and one that has crept away needs one soon',()=>{
  const f=frame(0,{speed:0.2,coupled:false})
  assert.equal(requestInterval(20000,1000,f,'TRACKING',5,false),90000)
  assert.equal(requestInterval(20000,1000,{...f,flight:{...f.flight,altitude:undefined}},'TRACKING',5,true),90000)
  assert.equal(requestInterval(20000,1000,f,'ESTIMATED',400,false),20000)
})
