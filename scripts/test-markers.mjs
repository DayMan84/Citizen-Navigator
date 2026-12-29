import { build } from 'esbuild'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { Ray,Vector2,Vector3,Group,PerspectiveCamera } from 'three'

const require = createRequire(import.meta.url)
const { outputFiles } = await build({
  stdin:{contents:['store/markerStore','store/systemStore','store/navStore','data/stanton','nav/frames',
    'nav/liveNav','map/PersonalPins','map/localView','map/detailRange','map/sceneOrigin','store/overlayStore','components/PersonalMarkers','components/ReportItems'].map(n=>"export * from './src/"+n+"'").join('\n'),resolveDir:process.cwd()},
  jsx:'automatic', loader:{'.css':'empty'}, packages:'external', bundle:true, platform:'node',format:'cjs',write:false,
})
const db = new Map()
Object.defineProperty(global,'localStorage',{value:{getItem:k=>db.get(k) ?? null,setItem:(k,v)=>db.set(k,v)}})
global.fetch = async url => ({ok:true,json:async()=>require('../public'+url.split('?')[0])})
async function boot() {
  const mod = {}
  new Function('module','require',outputFiles[0].text)(mod,require)
  await mod.exports.loadSystemDump('stanton')
  return mod.exports
}
const m = await boot()
const world = m.getBody('hurston')
const at = Date.now()
const xyz = world.position.map((v,k)=>v+(k===2?world.radiusKm*1000:0))

// Scene direction for a body-frame offset at a moment in time, as the map draws it.
const sceneAt = (km,body,when) => {
  const g = m.localKmToGlobal(km,body,when)
  return new Vector3((g[0]-body.position[0])/1000,(g[2]-body.position[2])/1000,-(g[1]-body.position[1])/1000)
}
test('a marker set from telemetry can not be reported to other players, one from /showlocation can',()=>{
  const { renderToStaticMarkup } = require('react-dom/server'), { createElement } = require('react')
  const fix = {x:xyz[0],y:xyz[1],z:xyz[2],at}
  const menu = (place,surface) => renderToStaticMarkup(createElement(m.ReportItems,{place,surface,onPickOre(){},run:f=>f}))
  const guess = {...m.fromFix({...fix,source:'telemetry',label:'TRACKING'}),name:'Recovery'}
  const real = {...m.fromFix({...fix,source:'clipboard',label:'/showlocation'}),name:'Cave'}
  assert.equal(menu(guess).match(/disabled/g).length,2)
  assert.match(menu(guess),/from telemetry/)
  assert.doesNotMatch(menu(real),/disabled/)
  assert.match(menu(guess,{bodyId:'hurston',localKm:[1000,0,0],at,accuracyM:10}),/Report PvP here/)
})
test('surface pick uses the drawn sphere and ignores the oversized click target',()=>{
  const center = new Vector3(5,0,0)
  const ray = new Ray(new Vector3(5,20,0),new Vector3(0,-1,0))
  const pick = m.surfacePick(world,center,2,ray,at,0.001)
  assert(m.distanceMeters(m.localKmToGlobal(pick.localKm,world,at),xyz)<0.001)
  // 18 units away, 0.001 units per pixel per unit, 500 km per unit.
  assert(Math.abs(pick.accuracyM-9000)<1)
  ray.origin.x=7.2
  assert.equal(m.surfacePick(world,center,2,ray,at,0.001),undefined)
})
test('a surface marker stays on the clicked ground however long the menu and editor are open',async()=>{
  const data = await boot()
  for (const id of ['stanton','pyro','nyx']) {
    await data.loadSystemDump(id)
    data.useSystemStore.setState({systemId:id})
    for (const body of data.getBodies().filter(b=>['planet','moon'].includes(b.kind) && b.radiusKm)) {
      const km = new Vector3(0.48,-0.6,0.64).multiplyScalar(body.radiusKm).toArray()
      const center = new Vector3(3,-2,7)
      const out = sceneAt(km,body,at).normalize()
      const ray = new Ray(center.clone().addScaledVector(out,9),out.clone().negate())
      const pick = data.surfacePick(body,center,2,ray,at,0.001)
      // Sixty seconds in the menu used to move a Hurston marker by about 42 km.
      const realNow = Date.now
      Date.now = () => at+60000
      try { data.markSurface(pick) } finally { Date.now = realNow }
      const pin = data.useMarkers.getState().draft
      assert.equal(pin.containerId,body.id)
      assert(Math.hypot(...pin.localKm.map((v,i)=>v-km[i]))*1000<0.01,body.id)
      const later = at+7200000
      assert(data.distanceMeters(data.currentGlobalPosition(pin,later),data.localKmToGlobal(km,body,later))<0.01,body.id)
    }
  }
  data.editMarker(null)
})
test('surface markers are drawn over the picked ground',()=>{
  const km = [600,-480,640]
  const pin = {...m.makePin(m.localKmToGlobal(km,world,at),at,'Map surface','Spot',world),localKm:km}
  {
    const center = new Vector3(...m.displayPos(world))
    const drawn = new Vector3(...m.projectLocalKm(pin.localKm,world,at)).sub(center)
    assert(drawn.length()/m.displayRadius(world)-1<0.001)
    assert(drawn.normalize().distanceTo(sceneAt(km,world,at).normalize())<1e-6)
  }
})
test('a marker on any mapped place is drawn and routed exactly there',()=>{
  const ids = ['hurston__lorville','yela__grim-hex','jump-pyro__pyro-gateway','hurston__everus-harbor']
  ids.push(m.getPois().find(p=>p.poiType==='RestStop' && p.containerId==='hur-l2').id)
  for (const id of ids) {
    const place = m.getBody(id)
    m.markPlace(place)
    const pin = m.useMarkers.getState().draft
    const later = at+5400000
    assert(m.distanceMeters(m.currentGlobalPosition(pin,later),m.currentGlobalPosition(place,later))<0.01,id)
    const realNow = Date.now
    Date.now = () => later
    try { assert.deepEqual(m.projectPlace(pin),m.projectPlace(place),id) } finally { Date.now = realNow }
  }
  m.editMarker(null)
})
test('a marker on an estimated position stays known as one from telemetry',()=>{
  const place = m.getBody('hurston__lorville')
  m.markPlace({...place,id:'pin:guide:1:2',source:'Estimated · field guide'})
  assert.equal(m.fromTelemetry(m.useMarkers.getState().draft),true)
  m.markPlace(place)
  assert.equal(m.useMarkers.getState().draft.source,'Map location')
  m.editMarker(null)
})
test('surface markers rotate and stay in range while space markers retain XYZ',()=>{
  const pos = m.localKmToGlobal([world.radiusKm,0,0],world,at)
  const pin = m.makePin(pos,at,'test','Camp')
  const later = at+3600000
  const now = m.currentGlobalPosition(pin,later)
  assert(m.distanceMeters(pos,now)>100000)
  assert(m.distanceToPlace(m.trackPointFor(now,later),pin,pos)<0.001)
  assert.equal(m.arrivalRadiusM(pin),50)
  const space = m.makePin([1,2,3],at,'test','Ship')
  assert.deepEqual(m.currentGlobalPosition(space,later),[1,2,3])
})
test('weather markers fade on their own clock and survive a reload until cleared',async()=>{
  const now = Date.now()
  const storm = {...m.makePin(m.localKmToGlobal([600,-480,640],world,now),now,'Map surface','Storm',world),icon:'Storm',seenAt:now,lastsMin:60}
  const ship = m.makePin([1,2,3],now-9e8,'test','Ship')
  assert.equal(m.freshness(storm,now),1)
  assert.equal(m.freshness(storm,now+30*60000),0.5)
  assert.equal(m.freshness(storm,now+61*60000),0)
  assert.equal(m.freshness({...storm,seenAt:now+50*60000},now+80*60000),0.5)
  assert.equal(m.freshness({...storm,lastsMin:0},now+9e9),1)
  assert.equal(m.freshness(ship,now),1)
  assert.equal(m.weatherAge(ship,now),'')
  assert.match(m.weatherAge(storm,now+61*60000),/1 h ago · faded/)
  const old = {...storm,id:'pin:old',seenAt:now-2*3600000}
  for (const p of [storm,ship,old]) assert(m.savePin({...p,name:p.name||'x'}))
  const fresh = await boot()
  assert.deepEqual(fresh.useMarkers.getState().pins.map(p=>p.id).sort(),[storm.id,ship.id,old.id].sort())
  m.clearFadedWeather()
  assert(!m.getBody(old.id) && m.getBody(storm.id) && m.getBody(ship.id))
  m.deletePin(storm.id)
  m.deletePin(ship.id)
})
test('save, reload, edit active destination, system isolation and delete',async()=>{
  // Off-axis coordinates exercise real rotation without signed zero at the pole.
  const dock = m.localKmToGlobal([600,800,0],world,at)
  const p = {...m.makePin(dock,at,'test','Ship'),icon:'Freighter',note:'Ramp open',visible:false}
  assert(m.savePin(p))
  const reloaded = await boot()
  assert.deepEqual(reloaded.getBody(p.id),p)
  const nav = m.useNavStore.getState()
  nav.setDestinationFromPlace(p)
  m.savePin({...p,name:'Hauler'})
  assert.equal(m.useNavStore.getState().destination.name,'Hauler')
  m.useSystemStore.setState({systemId:'pyro'})
  assert.equal(m.getBody(p.id),undefined)
  m.useSystemStore.setState({systemId:'stanton'})
  m.deletePin(p.id)
  assert.equal(m.useNavStore.getState().destination,null)
  assert.equal(m.getBody(p.id),undefined)
})
test('death recovery requires opt-in and a recent usable fix, ignores duplicate events',()=>{
  const fix = {x:xyz[0],y:xyz[1],z:xyz[2],source:'clipboard',at}
  const pins = ()=>m.useMarkers.getState().pins
  m.recordDeath(fix,at)
  assert.equal(pins().length,0)
  m.setDeath(true)
  m.recordDeath(fix,at+16000)
  m.recordDeath({...fix,source:'log'},at)
  m.recordDeath({...fix,source:'telemetry',label:'APPROXIMATE'},at)
  assert.equal(pins().length,0)
  m.recordDeath(fix,at+1000)
  m.recordDeath(fix,at+1100)
  assert.equal(pins().length,1)
  assert.equal(pins()[0].icon,'Corpse')
  assert.match(pins()[0].note,/1.0 s/)
})
test('marker panel and editor render every icon choice distinctly',()=>{
  const {createElement} = require('react')
  const {renderToStaticMarkup} = require('react-dom/server')
  const panel = renderToStaticMarkup(createElement(m.PersonalMarkers))
  assert.match(panel,/Mark my position/)
  const initial = m.useMarkers.getInitialState()
  initial.draft=m.makePin(xyz,at,'test','Cache')
  const editor=renderToStaticMarkup(createElement(m.MarkerEditor))
  assert.match(editor,/Marker notes/)
  for (const kind of m.kinds) assert(editor.includes(kind))
  assert.equal(new Set(m.kinds.map(icon=>renderToStaticMarkup(createElement(m.PinIcon,{icon})))).size,m.kinds.length)
})

test('Grim HEX, personal marker, route and stationary player stay together across Yela rotation',()=>{
  const grim = m.getBody('yela__grim-hex')
  const yela = m.getBody('yela')
  const later = at + yela.rotationSpeedHours * 900000
  m.markPlace(grim)
  const pin = m.useMarkers.getState().draft
  const stationary = m.trackPointFor(pin.position, at)
  assert(m.distanceMeters(pin.position,grim.position)<0.01)
  assert.deepEqual(m.extrapolate(stationary,null,later),pin.position)
  assert(m.distanceToPlace(m.trackPointFor(pin.position,later),grim,grim.position)<0.01)
  {
    m.setSceneOriginMeters(grim.position)
    const station = m.projectPlace(grim)
    for (const time of [at,later]) {
      const pos = m.projectWorldPoint(pin.position,time)
      assert(m.distanceMeters(pos,station)<1e-9)
    }
    const radial = m.distanceMeters(station,m.displayPos(yela))/m.displayRadius(yela)
    assert(radial > m.YELA_BELT_INNER && radial < m.YELA_BELT_OUTER)
  }
  m.setSceneOriginMeters(null)
})
test('legacy map pin repair preserves custom details and unrelated XYZ pins',async()=>{
  const grim=m.getBody('yela__grim-hex')
  const old=m.localKmToGlobal(grim.localKm,m.getBody('yela'),at)
  const pin={...m.makePin(old,at,'Map location','Ship Death'),icon:'Corpse',note:'gear'}
  const other=m.makePin(old,at,'/showlocation','My ship')
  m.savePin(pin)
  m.savePin(other)
  m.repairOrbitalPins()
  m.repairOrbitalPins()
  const fresh=await boot()
  const fixed=fresh.getBody(pin.id)
  assert.equal(fixed.anchorId,grim.id)
  assert.equal(fixed.name,'Ship Death')
  assert.equal(fixed.note,'gear')
  assert.equal(fixed.icon,'Corpse')
  assert(m.distanceMeters(fixed.position,grim.position)<0.01)
  assert.deepEqual(fresh.getBody(other.id).position,old)
})
test('station zoom hides distant labels and leaves neighboring icons available',()=>{
  const station=m.getBody('yela__grim-hex')
  const target=new Vector3(...m.projectPlace(station))
  const camera={position:target.clone().add(new Vector3(0,0,0.0002))}
  const neighbor=m.getPois().find(p=>p.name==='Asteroid Arena Scramble Race 1' && p.containerId==='yela')
  const point=new Vector3(...m.projectPlace(neighbor))
  assert(m.inDetailRange(target,camera,{target}))
  assert(m.inDetailRange(point,camera,{target}))
  assert(!m.showLocationName(false,false))
  assert(!m.inDetailRange(new Vector3(),camera,{target}))
  camera.position.z+=50
  assert(m.inDetailRange(new Vector3(),camera,{target}))
})

test('Yela names follow selection and hover independently of zoom and overview labels',()=>{
  const markers=m.getPois().filter(p=>p.containerId==='yela')
  const names=(selected,hovered)=>markers.filter(p=>m.showLocationName(p.id===selected,p.id===hovered)).map(p=>p.name).sort()
  const grim='yela__grim-hex'
  const neighbor=markers.find(p=>p.name==='Asteroid Arena Scramble Race 1')
  assert(markers.length>20)
  {
    for (const showLabels of [false,true]) {
      m.useOverlayStore.setState({showLabels})
      assert.deepEqual(names(),[])
      assert.deepEqual(names(null,neighbor.id),[neighbor.name])
      assert.deepEqual(names(grim,neighbor.id),[neighbor.name,'Grim HEX'])
      assert.deepEqual(names(grim,grim),['Grim HEX'])
      assert.deepEqual(names(grim),['Grim HEX'])
    }
  }
})

function projection(view, target, distance) {
  const camera = new PerspectiveCamera(48,view.width/view.height,1e-7,1e6)
  const center = new Vector3(...target)
  camera.position.copy(new Vector3(0.12,0.95,0.38).setLength(distance)).add(center)
  camera.lookAt(center)
  camera.updateMatrixWorld()
  const pointer = pos => {
    const {x,y} = new Vector3(...pos).project(camera)
    return new Vector2(x,y)
  }
  return {camera,pointer}
}

test('overlapping Hurston, Aberdeen, station and mining site resolve to the same double-click target',()=>{
  const view={width:810,height:675}
  const {camera,pointer}=projection(view,[0,0,0],80)
  for (const id of ['hurston','aberdeen','hurston__everus-harbor','aberdeen__hdms-anderson']) {
    const xy=pointer(m.projectPlace(m.getBody(id)))
    assert.equal(m.overviewPlanetAt(xy,camera,view,80),'hurston',id)
  }
  const here=pointer(m.displayPos(world))
  assert.equal(m.overviewPlanetAt(here.clone().add(new Vector2(50/view.width,0)),camera,view,80),null)
  assert.equal(m.overviewPlanetAt(here,camera,view,m.trueScaleViewDistance(world)),null)
})

test('all three systems prioritize planets at overview and release individual targets at family zoom',async()=>{
  const data=await boot()
  for (const id of ['stanton','pyro','nyx']) {
    await data.loadSystemDump(id)
    const planets=data.getBodies().filter(p=>p.kind==='planet')
    assert(planets.length>0)
    {
      for (const p of planets) {
        const view={width:1500,height:900}
        const center=data.displayPos(p)
        const {camera,pointer}=projection(view,[0,0,0],150)
        const xy=pointer(center)
        assert.equal(data.overviewPlanetAt(xy,camera,view,150),p.id)
        assert.equal(data.overviewPlanetAt(xy,camera,view,0),null)
        for (const width of [1500,650]) {
          const size={width,height:900}
          const distance=data.trueScaleViewDistance(p,48,width/900)
          const local=projection(size,center,distance)
          assert.equal(data.overviewPlanetAt(local.pointer(center),local.camera,size,distance),null)
          for (const moon of data.moonsOf(p.id)) {
            const pos=local.pointer(data.displayPos(moon))
            assert(Math.max(Math.abs(pos.x),Math.abs(pos.y))<1,moon.id)
            assert.equal(data.overviewPlanetAt(pos,local.camera,size,distance),null,moon.id)
          }
          if (p.id==='pyro-v') assert(distance<1)
        }
      }
    }
  }
})
