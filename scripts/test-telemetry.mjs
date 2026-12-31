import { readFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { createServer } from 'node:http2'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'

const { outputFiles } = await build({
  stdin: { contents: [
    'electron/services/telemetry','src/nav/telemetry','src/nav/station','src/nav/mode','src/nav/arrival','src/nav/hub','src/nav/jump','src/nav/liveNav','src/data/stanton','src/store/navStore','src/components/Telemetry','src/components/NavHud','src/hooks/useTelemetry',
  ].map(name => "export * from './"+name+"'").join('\n'), resolveDir: process.cwd() },
  loader:{'.css':'empty'}, jsx:'automatic', external:['react','react/*'], bundle:true, platform:'node', format:'cjs', write:false,
})
const mod = {}
new Function('module','require',outputFiles[0].text)(mod,createRequire(import.meta.url))
const { stream, records, decodeFrame, advance, Tracker, estimateMotion, getBodies } = mod.exports
const join = (...parts) => Buffer.concat(parts.map(p => Buffer.from(p)))
const msg = (id,...parts) => {
  const payload = join(...parts)
  assert(payload.length < 128)
  return join([id*8+2,payload.length],payload)
}
function real(id,n,double=false) {
  const buf = Buffer.alloc(double ? 8 : 4)
  if (double) buf.writeDoubleLE(n)
  else buf.writeFloatLE(n)
  return join([id*8+(double ? 1 : 5)],buf)
}
const location = msg(1,'Stanton')
const instruments = msg(3,real(1,100),real(6,0),real(10,90))
const ship = msg(2,msg(8,msg(2,msg(1,[16,1])),instruments),msg(13,[8,4],msg(4,location),real(6,1e9,true)))
const bytes = join(msg(1,[8,1]),msg(3,ship),msg(6,msg(2,[8,3],msg(6,msg(1,location)),msg(9,'private'))))
const wire = join([0,0,0,0,bytes.length],bytes)
const frame = decodeFrame(bytes)

test('fragmented and coalesced gRPC records, presence and privacy', () => {
  const values = []
  const read = records(f => values.push(f))
  read(wire.subarray(0,3))
  read(join(wire.subarray(3),wire))
  assert.equal(values.length,2)
  assert.equal(decodeFrame(msg(1,[8,7,16,150,1])).gameAt,150)
  assert.equal(frame.flight.altitude,0)
  assert.equal(frame.flight.quantum,undefined)
  assert.equal(frame.flight.coupled,true)
  assert.equal(frame.locations[0].id,'Stanton')
  assert.equal(frame.qt.remaining,1e9)
  assert(!JSON.stringify(frame).includes('private'))
  assert.throws(() => read(Buffer.from([1,0,0,0,0])))
  assert.throws(() => decodeFrame(Buffer.from([10,100])))
})
test('surrounding air, vacuum, missing altitude and private vitals', () => {
  const frameWith = (vitals,air,extra=[]) => decodeFrame(join(msg(1,[8,1]),...extra,msg(6,msg(1,...vitals),msg(2,[8,1]),msg(3,...air))))
  const vitals = [msg(1,real(1,0.42)),real(7,133),real(8,1.02),real(9,0.87)]
  const planet = frameWith(vitals,[real(1,-12.5),real(2,3),[24,1]])
  assert(Math.abs(planet.air.temperature+12.5)<1e-5)
  assert(Math.abs(planet.air.pressure-0.87)<1e-6)
  assert.equal(planet.air.breathable,true)
  // The time of reading is left out, as its digits can hold 133 by chance.
  const { at, ...sent } = planet
  assert(!JSON.stringify(sent).includes('133') && !JSON.stringify(sent).includes('0.4'))
  assert.equal(mod.exports.conditions(planet),'-13 °C · 0.87 atm · Breathable'.replace('-13',planet.air.temperature.toFixed(0)))
  const space = frameWith([],[real(1,-273.15)],[msg(3,msg(2,msg(8,msg(3,real(1,10),real(6,3.4028234663852886e38),real(7,3.4028234663852886e38)))))])
  assert.equal(space.air.temperature,undefined)
  assert.match(mod.exports.conditions(space),/No atmosphere/)
  assert.equal(space.flight.altitude,undefined)
  assert.equal(space.flight.radar,-1)
  assert.equal(frame.air,undefined)
  assert.equal(mod.exports.conditions(frame),null)
})
test('live conditions attach only to the world the player is at', async () => {
  const { loadSystemDump, liveConditions } = mod.exports
  const original = global.fetch
  const dump = createRequire(import.meta.url)('../public/data/systems/stanton.json')
  global.fetch = async () => ({ok:true,json:async () => dump})
  try { await loadSystemDump('stanton') } finally { global.fetch = original }
  const at = (names,air) => ({...frame,actor:true,flight:{...frame.flight,density:0.9},air,locations:names.map(name => ({id:'',name}))})
  const air = {temperature:-12,pressure:0.87,breathable:true,radiation:0}
  const f = at(['Stanton','microTech','New Babbage'],air)
  assert.match(liveConditions(f,'microtech'),/-12 °C/)
  assert.equal(liveConditions(f,'hurston'),null)
  assert.equal(liveConditions(f,'calliope'),null)
  assert.equal(liveConditions(at(['Stanton'],air),'microtech'),null)
  assert.equal(liveConditions(at(['Stanton','microTech'],{...air,temperature:undefined}),'microtech'),null)
  assert.equal(liveConditions(undefined,'microtech'),null)
})
test('system and world are read from the names the game really sends', () => {
  const { currentSystem, currentWorld } = mod.exports
  const at = (...locations) => ({...frame,locations:locations.map(([id,name]) => ({id,name}))})
  const f = at(['StantonSolarSystem','Stanton System'],['StantonStar','Stanton'],['Stanton1','Hurston'],['Stanton1b','Aberdeen'])
  assert.equal(currentSystem(f),'stanton')
  assert.equal(currentWorld(f).id,'aberdeen')
  assert.equal(currentSystem(frame),'stanton')
  assert.equal(currentSystem(at(['PyroSolarSystem','Pyro System'])),'pyro')
  assert.equal(currentSystem(at(['TerraSolarSystem','Terra System'])),undefined)
  assert.equal(currentSystem(at()),undefined)
})
test('the station the player is at', () => {
  const { currentStation, stationNear, getAllPlaces } = mod.exports
  const at = (...names) => currentStation({locations:names.map(name => ({id:'',name}))})
  // Rest stops are "R&R ..." on our map, but not in the game.
  assert.deepEqual(at('Stanton System','Stanton','HUR-L1 Green Glade Station'),{code:'HUR-L1',name:'Green Glade Station',model:'ring'})
  assert.deepEqual(at('Stanton System','Stanton','Hurston','Everus Harbor'),{code:undefined,name:'Everus Harbor',model:'ring'})
  assert.equal(at('Stanton','Hurston','Everus Harbor','Hangar 04').name,'Everus Harbor')
  assert.equal(at('Stanton','Pyro Gateway').model,'gateway')
  assert.equal(at('Stanton','Yela','GrimHEX').model,'hideout')
  assert.equal(at('Stanton','QV Breaker Station BRK-127').model,'ring')
  for (const names of [[],['Stanton'],['Stanton','Hurston'],['Stanton','Hurston','Lorville'],['Stanton','HUR L1'],['Stanton','HUR-L1']]) assert.equal(at(...names),null)
  assert.equal(currentStation({locations:[{id:'',name:'Everus Harbor'}],qt:{state:4}}),null)
  const stop = getAllPlaces().find(p => p.name === 'R&R HUR-L1 Green Glade Station')
  assert.equal(stationNear(stop.position,0).name,'Green Glade Station')
  assert.equal(stationNear(stop.position.map(v => v+20000),0),null)
})
test('vehicle type and food, water and oxygen levels', () => {
  const full = (id,now,max) => msg(id,real(1,now),real(2,max))
  const f = decodeFrame(join(msg(1,[8,1]),msg(3,msg(2,[32,2])),msg(6,msg(1,full(2,98,100),full(3,30,120),msg(4,real(1,5)),msg(5,real(1,36.5))),msg(2,[8,3]))))
  assert.equal(f.vehicle,2)
  assert(Math.abs(f.vitals.oxygen-0.98)<1e-6 && f.vitals.food === 0.25 && f.vitals.water === undefined && f.vitals.body === 36.5)
  assert.equal(frame.vehicle,0)
})
test('a jump shows where it goes, how far along it is and the real speed', () => {
  const { TripMeter } = mod.exports
  const meter = new TripMeter()
  const at = (ms,qt) => meter.update({...frame,at:ms,qt})
  const target = {id:'',name:'Stanton-Pyro Jump Point'}
  assert.equal(at(0,undefined),null)
  assert.deepEqual(at(0,{state:3,target}),{name:target.name,travelling:false,progress:0,speed:null})
  assert.equal(at(1000,{state:4,target,remaining:40e9}).progress,0)
  let t
  for (let i = 1; i <= 20; i++) t = at(1000+i*200,{state:4,target,remaining:40e9-i*200*2e5})
  assert(Math.abs(t.speed-2e8)<1 && Math.abs(t.progress-0.02)<1e-9)
  assert.equal(at(6000,{state:4,target:{id:'',name:'Hurston'},remaining:9e9}).progress,0)
  assert.equal(at(7000,{state:4,target:{id:'x',name:'@internal_name'},remaining:9e9}).name,null)
  assert.equal(at(8000,{state:4}).travelling,true)
  assert.equal(at(9000,{state:1}),null)
})
test('the percentage of a long jump keeps moving while the drive brakes',()=>{
  const { jumpPercent, TripMeter } = mod.exports
  // 30 s of gentle speeding up, 110 s at full speed and 30 s of braking, which covers almost nothing at its end.
  const ramp = 30, all = 170, v = 2e8
  const rise = t => v*ramp*((t/ramp)**6-3*(t/ramp)**5+2.5*(t/ramp)**4)
  const total = v*(all-ramp), gone = t => t < ramp ? rise(t) : t > all-ramp ? total-rise(all-t) : rise(ramp)+v*(t-ramp)
  const target = {id:'',name:'Hurston'}
  for (const step of [1,1e8]) {
    const meter = new TripMeter(), shown = []
    for (let ms = 0; ms < all*1000; ms += 50) {
      // Telemetry may pause for a moment.
      if (ms > 100_000 && ms < 102_000) { meter.update(undefined); continue }
      const left = Math.round((total-gone(ms/1000))/step)*step
      shown.push([ms/1000,jumpPercent(meter.update({at:ms,locations:[],qt:{state:4,target,remaining:left}}).progress)])
    }
    for (const [i,[t,p]] of shown.entries()) {
      assert(p >= (shown[i-1]?.[1] ?? 0))
      if (t > 40) assert(Math.abs(p-t/all*100) < 3,`${step} ${t} ${p}`)
    }
    const stuck = shown.filter(([,p]) => p === 99).length*0.05
    assert(stuck < 4,`99% for ${stuck} s`)
  }
})
test('a jump keeps its percentage when the distance goes blank, and the next one starts at zero',()=>{
  const meter = new mod.exports.TripMeter(), target = {id:'',name:'Hurston'}
  const at = (ms,remaining,to=target) => meter.update({at:ms,locations:[],qt:{state:4,target:to,remaining}}).progress
  for (let s = 0; s <= 50; s++) at(s*1000,1e10-s*1e8)
  assert(Math.abs(at(51_000,4.9e9)-0.51) < 0.02)
  assert(at(51_100,undefined) > 0.5 && at(51_200,undefined,undefined) > 0.5)
  assert.equal(at(52_000,8e9,{id:'',name:'Yela'}),0)
  assert.equal(meter.update({at:53_000,locations:[],qt:{state:1}}),null)
  assert.equal(at(54_000,4e9),0)
})
test('a jump under way never reads 100%',()=>{
  const { jumpPercent, TripMeter } = mod.exports
  assert.deepEqual([0,.29,.46,.994,.9951,.99999,1].map(jumpPercent),[0,29,46,99,99,99,99])
  // The game can report nothing left to go while the drive is still running.
  const meter = new TripMeter(), at = (at,remaining) => meter.update({at,locations:[],qt:{state:4,target:{id:'',name:'Hurston'},remaining}})
  at(0,4e10)
  assert.equal(jumpPercent(at(1000,1e8).progress),99)
  assert.equal(jumpPercent(at(2000,0).progress),99)
  assert.equal(meter.update({at:3000,locations:[],qt:{state:0}}),null)
})
test('jump points match by either end', async () => {
  const { resolve } = mod.exports
  const load = async (id) => {
    const original = global.fetch
    global.fetch = async () => Response.json(JSON.parse(await readFile('public/data/systems/'+id+'.json','utf8')))
    try { await mod.exports.loadSystemDump(id) } finally { global.fetch = original }
  }
  const find = name => resolve({id:'',name})?.id
  await load('stanton')
  assert.equal(find('Stanton-Pyro Jump Point'),'jump-pyro')
  assert.equal(find('Pyro Jump Point'),'jump-pyro')
  assert.equal(find('Stanton-Nyx Jump Point'),'jump-magnus')
  await load('pyro')
  assert.equal(find('Stanton-Pyro Jump Point'),'jump-stanton')
  assert.equal(find('Castra-Odin Jump Point'),undefined)
  await load('stanton')
})
test('a title waits for its delay, counted from the end of the jump', () => {
  const arrivals = new mod.exports.Arrivals()
  const at = (s,names,state) => arrivals.update({...frame,actor:true,air:undefined,at:s*1000,qt:state && {state},locations:names.map(name => ({id:'',name}))},6000)?.title
  const base = ['Stanton System','Stanton'], there = [...base,'Hurston']
  assert.equal(at(0,base),undefined)
  // Reported before the jump starts, and all the way through it.
  assert.equal(at(1,there,3),undefined)
  for (let s = 2; s <= 30; s++) assert.equal(at(s,there,4),undefined)
  for (let s = 31; s <= 36; s++) assert.equal(at(s,there,5),undefined)
  assert.equal(at(37,there,5),'Hurston')
  assert.equal(at(38,there,2),undefined)
})
test('the card folds at stations and cities, once the title is over', () => {
  const { HubFold } = mod.exports
  const base = ['Stanton System','Stanton','Hurston']
  const run = () => {
    const fold = new HubFold()
    return (s,names,titleEnds=0,state,vehicle=undefined) => fold.update({...frame,vehicle,locomotion:1,actor:true,at:s*1000,qt:state && {state},locations:names.map(name => ({id:'',name}))},6000,titleEnds*1000)
  }
  let at = run()
  const port = [...base,'Everus Harbor']
  assert.equal(at(1,base),false)
  assert.equal(at(2,port),false)
  assert.equal(at(8,port,13.5),false)
  assert.equal(at(13,port,13.5),false)
  assert.equal(at(13.6,port,13.5),true)
  // Walking about inside keeps it folded, and so does a moment's gap.
  assert.equal(at(20,[...port,'Hangar']),true)
  assert.equal(at(21,base),true)
  assert.equal(at(22,port),true)
  assert.equal(at(30,base),true)
  assert.equal(at(39.9,base),true)
  assert.equal(at(40,base),false)
  // Back again with no title this time: only the usual wait.
  assert.equal(at(40.1,port),false)
  assert.equal(at(46.7,port),true)
  // A jump opens it at once, and the place it reports early does not fold it.
  assert.equal(at(47,port,0,4),false)
  assert.equal(at(60,port,0,4),false)
  // Cities count, open ground and worlds do not.
  at = run(); at(0,base); at(1,[...base,'Lorville'])
  assert.equal(at(8,[...base,'Lorville']),true)
  at = run(); at(0,['Stanton System','Stanton']); at(1,base)
  assert.equal(at(60,base),false)
  // Starting up there needs no wait.
  assert.equal(run()(0,port),true)
  // Arriving in a ship leaves the map open. Disembark, then take control again.
  for (const vehicle of [0,1,2]) {
    at = run()
    assert.equal(at(1,port,0,4,vehicle),false)
    assert.equal(at(12,port,0,0,vehicle),false)
    assert.equal(at(25,port,0,0,vehicle),false)
    assert.equal(at(26,port),false)
    assert.equal(at(33,port),true)
    assert.equal(at(34,port,0,0,vehicle),false)
  }
})
test('a busy menu that stops the readings does not open the card', () => {
  const { HubFold } = mod.exports
  const names = ['Stanton System','Stanton','Hurston','Lorville']
  const fold = new HubFold()
  const at = (s,places=names,actor=true,vehicle) => fold.update({...frame,vehicle,flight:undefined,locomotion:1,actor,at:s*1000,qt:undefined,locations:places.map(name => ({id:'',name}))},6000,0)
  assert.equal(at(0),true)
  // Searching the lift: no place, then no player, then nothing at all for a while.
  for (const t of [10,12,15]) assert.equal(at(t,[]),true)
  for (const t of [16,20,29]) assert.equal(at(t,[],false),true)
  assert.equal(at(31),true)
  assert.equal(at(55),true)
  // Gone for good.
  assert.equal(at(84,[]),true)
  assert.equal(at(85.1,[]),false)
  // Taking off still opens it at once.
  assert.equal(at(90),false)
  assert.equal(at(97),true)
  assert.equal(at(97.2,names,true,1),false)
  fold.open()
  assert.equal(fold.folded,false)
})
test('the card folds in a ship landed at a station or city, and opens on takeoff', () => {
  const { HubFold } = mod.exports
  const base = ['Stanton System','Stanton','Hurston'], port = [...base,'Everus Harbor']
  const run = () => {
    const fold = new HubFold()
    return (s,names,{landed=true,vehicle=1,locomotion=3,titleEnds=0,state}={}) => fold.update({...frame,vehicle,locomotion,actor:true,at:s*1000,
      flight:vehicle == null ? undefined : {...frame.flight,landed},qt:state && {state},locations:names.map(name => ({id:'',name}))},6000,titleEnds*1000)
  }
  for (const place of [port,[...base,'Lorville']]) {
    const at = run()
    assert.equal(at(0,base,{landed:false}),false)
    // The title shows on the way in. Folding waits for touchdown, and for it to last.
    assert.equal(at(1,place,{landed:false}),false)
    assert.equal(at(30,place,{landed:false}),false)
    assert.equal(at(31,place),false)
    assert.equal(at(32,place,{landed:false}),false)
    assert.equal(at(33,place),false)
    assert.equal(at(34.5,place),false)
    assert.equal(at(35.1,place),true)
    // Out of the seat, walking about, back in the seat and the ship: still folded.
    for (const [i,o] of [{vehicle:undefined},{vehicle:undefined,locomotion:1},{vehicle:undefined,locomotion:1},{vehicle:undefined},{}].entries()) assert.equal(at(40+i*5,place,o),true,String(i))
    assert.equal(at(70,place,{landed:false}),false)
  }
  // Down before the title is over: it waits for that.
  let at = run()
  at(0,base,{landed:false}); at(1,port)
  assert.equal(at(5,port),false)
  assert.equal(at(8,port,{titleEnds:13}),false)
  assert.equal(at(13.1,port,{titleEnds:13}),true)
  // Landed on open ground, a ground vehicle in a city and a jump all leave it open.
  at = run(); at(0,base)
  assert.equal(at(60,base),false)
  at = run(); at(0,base); at(1,port,{vehicle:2})
  assert.equal(at(60,port,{vehicle:2}),false)
  at = run(); at(0,base); at(1,port,{state:4})
  assert.equal(at(60,port,{state:4}),false)
  // Starting the overlay while already landed there needs no wait.
  assert.equal(run()(0,port),true)
})
test('each situation has its mode, and its own readouts', () => {
  const { modeOf, rowsFor, Settled } = mod.exports
  const outside = {temperature:12,pressure:0.8,breathable:true,radiation:0,gravity:1}
  const indoor = {...outside,temperature:21,pressure:1}
  const loc = (...names) => names.map(name => ({id:'',name}))
  const world = loc('Stanton System','Stanton','Hurston')
  const none = loc('Stanton System','Stanton')
  const ship = {...frame,actor:true,vehicle:1,qt:undefined,flight:{...frame.flight,altitude:500,landed:false},air:outside}
  const foot = {...ship,vehicle:undefined,flight:undefined,ship:undefined,locomotion:1}
  const cases = [
    ['flight',{...ship,locations:world}], ['landed',{...ship,locations:world,flight:{...ship.flight,landed:true}}],
    ['space',{...ship,locations:none,flight:{...ship.flight,altitude:undefined}}], ['space',{...ship,locations:world},true],
    ['quantum',{...ship,locations:none,qt:{state:4}}],
    ['vehicle-planet',{...ship,vehicle:2,locations:world}], ['vehicle-planet',{...ship,vehicle:3,locations:world}], ['vehicle',{...ship,vehicle:2,locations:none},true],
    ['foot-planet',{...foot,locations:world}], ['foot-station',{...foot,locations:none},true],
    ['foot-ship',{...foot,locations:none,air:indoor}], ['eva',{...foot,locations:world,locomotion:2}], ['seated',{...foot,locations:world,locomotion:3}],
    [null,{...foot,actor:false}],
  ]
  const r = {heading:90,speed:120,height:{title:'HEIGHT AGL',value:'5'},distance:null}
  for (const [want,f,station=false] of cases) {
    assert.equal(modeOf(f,station),want)
    for (const distance of [null,{title:'DISTANCE',value:'1'}]) {
      const titles = rowsFor(want,{...r,frame:f,distance}).map(x => x.title)
      assert.equal(new Set(titles).size,4,String(want)+titles)
      if (distance) assert.equal(titles[3],'DISTANCE')
    }
  }
  assert.equal(rowsFor('foot-planet',{...r,frame:{...foot,vitals:{food:0.05,water:0.2,oxygen:1}}})[0].colour,'#ff5a4f')
  const steady = new Settled(800)
  assert.deepEqual([['a',0],['b',100],['a',300],['b',400],['b',1100],['b',1200]].map(([v,t]) => steady.update(v,t)),['a','a','a','a','a','b'])
})
test('a title for each arrival, and none for leaving, jumping past or coming straight back', () => {
  const { Arrivals } = mod.exports
  const arrivals = new Arrivals()
  let at = 0
  // Stay somewhere for two seconds and report the title it brought.
  const go = (names,extra={}) => {
    let got = null
    for (let i = 0; i < 11; i++) got = arrivals.update({...frame,actor:true,qt:undefined,air:undefined,...extra,at:at+=200,locations:names.map(name => ({id:'',name}))},1500) ?? got
    return got
  }
  const base = ['Stanton System','Stanton']
  assert.equal(go(base),null)
  assert.deepEqual(go([...base,'Hurston']),{kicker:'PLANET',title:'Hurston',where:'Stanton',detail:''})
  assert.deepEqual(go([...base,'Hurston','Everus Harbor']),{kicker:'SPACE STATION',title:'Everus Harbor',where:'Hurston  ·  Stanton',detail:''})
  assert.equal(go([...base,'Hurston']),null)
  assert.equal(go([...base,'Hurston','Everus Harbor']),null)
  assert.equal(go([...base,'Hurston','Lorville']).kicker,'LANDING ZONE')
  assert.equal(go([...base,'Crusader'],{qt:{state:4}}),null)
  assert.equal(go([...base,'HUR-L1 Green Glade Station']).where,'HUR-L1  ·  Stanton')
  assert.deepEqual(go(['Pyro System','Pyro']),{kicker:'STAR SYSTEM',title:'Pyro',where:'',detail:''})
  at += 11*60000
  assert.equal(go([...base,'Hurston','Everus Harbor']).title,'Everus Harbor')
})
test('cabin air is never shown as the weather outside', () => {
  const { airSource, liveConditions } = mod.exports
  const cabin = {...frame,actor:true,flight:{...frame.flight,density:0.00001},air:{temperature:20.99999,pressure:1,breathable:true,radiation:0},locations:[{id:'',name:'microTech'}]}
  assert.equal(airSource(cabin),'cabin')
  assert.equal(liveConditions(cabin,'microtech'),null)
  assert.equal(airSource({...cabin,flight:undefined}),'indoor')
  const open = {...cabin,flight:{...frame.flight,density:0.9},air:{temperature:-12,pressure:0.87,breathable:true,radiation:0}}
  assert.equal(airSource(open),'outside')
  assert.match(liveConditions(open,'microtech'),/-12/)
})
test('great-circle flight, landed freeze and high-rate motion', () => {
  const start = [0,1000,0]
  const next = advance(start,frame.flight,1)
  assert(Math.abs(next[0]+0.1)<1e-8)
  assert.deepEqual(advance(start,{...frame.flight,landed:true},1),start)
  const pt = { containerId:null, localKm:null, estimated:true }
  assert.equal(estimateMotion([{...pt,at:0,global:[0,0,0]},{...pt,at:200,global:[20,0,0]}]).speedMps,100)
})
const fix = { source:'clipboard', at:1000, x:0,y:1000000,z:0 }
test('anchoring, correction, decoupling and stale data', () => {
  const bodies = getBodies()
  bodies.push({ id:'world',kind:'planet',radiusKm:1000,position:[0,0,0] })
  try {
    const tracker = new Tracker()
    const step = (at,p=null,i=frame.flight) => tracker.update({...frame,at,flight:i,qt:undefined},p)
    assert.equal(step(1000,fix).confidence,'FIXED')
    assert.equal(step(1200).confidence,'TRACKING')
    assert.equal(step(1300,{...fix,at:1300}).confidence,'FIXED')
    step(2300)
    assert(!step(3200,null,{...frame.flight,coupled:false}).pos)
    assert(!step(3400).pos)
    step(3600,{...fix,at:3600})
    assert(!step(6000).pos)
  } finally { bodies.pop() }
})
test('quantum leg interpolation, interrupted jump and unknown target', () => {
  const t = new Tracker()
  const target = { id:'A',position:[1e9,1e6,0] }
  t.update({...frame,at:1000},fix,target)
  const half = t.update({...frame,at:1100,qt:{...frame.qt,remaining:5e8}},null,target)
  assert.equal(half.progress,0.5)
  assert.equal(half.pos[0],5e8)
  assert(!t.update({...frame,at:1200,qt:undefined},null).pos)
  assert(!new Tracker().update({...frame,at:1000},fix).pos)
})
for (const auth of [true,false]) test('loopback HTTP/2 '+(auth?'stream':'auth rejection'),{timeout:4000},async () => {
  const server = createServer()
  server.on('stream',(s,h) => {
    assert.equal(h[':path'],'/sc.game.telemetry.v1.GameTelemetryService/TelemetryStream')
    assert.equal(h.authorization,'Bearer test-key')
    const parts = []
    s.on('data',chunk => parts.push(chunk))
    s.on('end',() => {
      assert.deepEqual(join(...parts),Buffer.alloc(5))
      s.respond({':status':200,'content-type':'application/grpc',...(!auth && {'grpc-status':'16'})})
      if (auth) s.write(wire)
      else s.end()
    })
  })
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve))
  let stop
  try {
    const result = await new Promise(resolve => {
      stop = stream('test-key',feed => { if (!feed.active || feed.frame) resolve(feed) },server.address().port)
    })
    if (auth) assert.equal(result.frame.sequence,1)
    else assert.match(result.status,/Passphrase/)
  } finally { stop?.(); server.close() }
})

test('Stanton station lookup, fuel reserve and waypoint protection', async () => {
  const { loadSystemDump, resolve, fuelStop, useNavStore } = mod.exports
  const original = global.fetch
  const dump = createRequire(import.meta.url)('../public/data/systems/stanton.json')
  global.fetch = async () => ({ok:true,json:async () => dump})
  try { await loadSystemDump('stanton') } finally { global.fetch = original }
  const port = resolve({id:'unknown', name:'Port Tressler'})
  assert.equal(port.id,'microtech__port-tressler')
  assert.equal(resolve({id:port.id,name:'localized'}),port)
  assert.equal(resolve({id:'missing',name:'Port'}),undefined)
  const [x,y,z] = port.position
  const start = [x-100000000,y,z], end = [x+200000000,y,z]
  assert.equal(fuelStop(start,end,150000000,0.4)?.id,port.id)
  assert.equal(fuelStop(start,end,50000000,0.4),undefined)
  const store = useNavStore.getState()
  store.addWaypoint({ id:'test', name:'Test', position:start })
  store.setPlayer({ x:start[0], y,z,source:'telemetry', at:100 })
  assert.equal(useNavStore.getState().waypoints.length,1)
  store.setPlayer({ x:start[0], y,z,source:'clipboard', at:1000 })
  assert.equal(useNavStore.getState().waypoints.length,0)
})

test('render inspector, landing HUD and live QT countdown', () => {
  const require = createRequire(import.meta.url)
  const { createElement } = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const { TelemetryPanel, NavHud, useTelemetry } = mod.exports
  global.window = { scNav: { telemetry() {} } }
  const initial = useTelemetry.getInitialState()
  const previous = {...initial}
  try {
    Object.assign(initial,{active:true,frame:{...frame,qt:{...frame.qt,eta:45}},status:'Live'})
    const render = c => renderToStaticMarkup(createElement(c))
    assert.match(render(TelemetryPanel),/Disconnect/)
    assert.match(render(NavHud),/45s/)
    initial.frame = {...frame, qt:undefined, flight:{...frame.flight, gear:3, radar:10, climb:-10}}
    assert.match(render(NavHud),/CHECK DESCENT/)
    assert.match(render(NavHud),/LANDING/)
  } finally { Object.assign(initial,previous); delete initial.frame; delete global.window }
})

test('duplicate or missing telemetry freezes motion, expires the last point and cleans up',()=>{
  const sandbox={}
  const require=createRequire(import.meta.url)
  let tick, send, cleanup, cleared=false
  new Function('module','require',outputFiles[0].text)(sandbox,id=>id==='react'
    ? {...require(id),useEffect:fn=>{cleanup=fn()}} : require(id))
  const {useTelemetryBridge,useTelemetry,useNavStore}=sandbox.exports
  const previous=global.window
  const now=Date.now
  let clock=10000
  try {
    Date.now=()=>clock
    global.window={
      setInterval:fn=>{tick=fn;return 1},clearInterval:id=>{cleared=id===1},
      scNav:{onTelemetry:fn=>{send=fn;return ()=>{send=null}}}
    }
    useTelemetryBridge()
    const feed={active:true,status:'Live',frame:{...frame,at:clock,sequence:5,qt:undefined}}
    send(feed)
    const point={at:clock,global:[0,0,0],localKm:null,containerId:null}
    useNavStore.setState({player:{...fix,at:clock+50,source:'telemetry'},track:[point,{...point,at:clock+50}]})
    clock+=2000
    send({...feed,frame:{...feed.frame,at:clock}})
    tick()
    assert.equal(useNavStore.getState().player.label,'LAST KNOWN')
    assert.equal(estimateMotion(useNavStore.getState().track),null)
    assert.equal(useTelemetry.getState().frame,undefined)
    clock+=90000
    tick()
    assert.equal(useNavStore.getState().player,null)
  } finally {
    cleanup?.()
    Date.now=now
    if(previous===undefined)delete global.window
    else global.window=previous
  }
  assert(cleared && !send)
})
test('the map follows the player between star systems, but leaves browsing and planned routes alone', () => {
  const { SystemFollower } = mod.exports
  const f = new SystemFollower()
  const card = { inGame:true, hasRoute:false }, browsing = { inGame:false, hasRoute:false }
  // Mining in Pyro, a gap in the jump tunnel, then out in Stanton with a route left over.
  assert.equal(f.update('pyro',{map:'pyro',...card}),undefined)
  assert.equal(f.update(undefined,{map:'pyro',...card}),undefined)
  assert.equal(f.update('stanton',{map:'pyro',...card,hasRoute:true}),'stanton')
  assert.equal(f.update('stanton',{map:'stanton',...card}),undefined)
  // Looking at Nyx on the map stays put, until going back to the card.
  assert.equal(f.update('stanton',{map:'nyx',...browsing}),undefined)
  assert.equal(f.update('stanton',{map:'nyx',...card}),'stanton')
  // A route planned in Pyro is kept, also on arrival.
  assert.equal(f.update('stanton',{map:'pyro',...card,hasRoute:true}),undefined)
  assert.equal(f.update('pyro',{map:'pyro',...card,hasRoute:true}),undefined)
  // Starting the overlay with last night's map.
  assert.equal(new SystemFollower().update('stanton',{map:'pyro',...browsing}),'stanton')
})

test('standing in a city hangar is on foot, not aboard a ship', async () => {
  const { loadSystemDump, modeOf, currentWorld, currentStation } = mod.exports
  const original = global.fetch
  const dump = createRequire(import.meta.url)('../public/data/systems/stanton.json')
  global.fetch = async () => ({ok:true,json:async () => dump})
  try { await loadSystemDump('stanton') } finally { global.fetch = original }
  const indoors = {temperature:21,pressure:1,breathable:true,radiation:0,gravity:1}
  const at = (...names) => ({...frame,actor:true,vehicle:undefined,flight:undefined,qt:undefined,locomotion:1,air:indoors,
    locations:['Stanton System','Stanton',...names].map(name => ({id:'',name}))})
  for (const names of [['Hurston','Lorville'],['Hurston','Lorville','Hangar'],['Lorville','Hangar'],['Lorville']]) {
    assert.equal(modeOf(at(...names),false),'foot-planet',names.join())
    assert.equal(currentWorld(at(...names)).id,'hurston')
  }
  // Walking about in a ship in space still counts as aboard, and a station is not its planet.
  assert.equal(modeOf(at(),false),'foot-ship')
  assert.equal(currentWorld(at('Everus Harbor')),undefined)
  assert.equal(modeOf(at('Everus Harbor'),Boolean(currentStation(at('Everus Harbor')))),'foot-station')
})
