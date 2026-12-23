import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import {buildSync} from 'esbuild'
const [flightFile,gridFile] = process.argv.slice(2)
if (!flightFile) throw Error('Usage: node scripts/replay-flight.mjs flight.json [grid.json]')
const flight=JSON.parse(readFileSync(flightFile,'utf8'))
if (flight.version!==1 || !['stanton','pyro','nyx'].includes(flight.system) ||
    !Array.isArray(flight.samples) || flight.samples.length>36000) throw Error('Invalid flight export')
const root=fileURLToPath(new URL('..',import.meta.url))
const mod={}
const code=buildSync({stdin:{contents:['data/stanton','nav/flightLab','nav/terrainMatch'].map(n=>"export * from './src/"+n+"'").join('\n'),resolveDir:root},packages:'external',bundle:true,platform:'node',write:false}).outputFiles[0].text
new Function('module','require',code)(mod,createRequire(import.meta.url))
global.fetch=async () => ({ok:true,json:async()=>JSON.parse(readFileSync(root+'public/data/systems/'+flight.system+'.json','utf8'))})
await mod.exports.loadSystemDump(flight.system)
const grid=gridFile ? mod.exports.parseGrid(JSON.parse(readFileSync(gridFile,'utf8'))) : undefined
if(grid && (grid.system!==flight.system || !mod.exports.getBody(grid.body))) throw Error('Wrong grid for recording')
console.log('Errors in metres, alternate fixes withheld')
console.table(mod.exports.replay(flight.samples,grid))
