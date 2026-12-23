import { expect, it } from 'vitest'
import { issueWorldEntityCommand, joinWorldParty, parseStoredWorldState } from '../lib/worldEntity'
import { createScenarioGraphState } from '../lib/worldScenarioGraph'
import { startWorldScenario } from '../lib/worldScenarioImport'
import { advanceWorldScenarioDialogue } from '../lib/worldScenarioRuntime'
import { advanceWorldSimulationSteps } from '../lib/worldSimulationRuntime'
import { getWorldStoryActions } from '../lib/worldStoryActions'
import type { WorldState } from '../types/world'
import { createDefaultWorldScenario } from './worldScenarios'
import { JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'
import { LONG_ROAD_ID } from './journeyWestLongRoad'
import { longRoadCoreX } from './journeyWestTravelLayout'

it.each([false, true])('waits at the actual west road for each able pilgrim (redeemed: %s)', redeemed => {
  const asset = createDefaultWorldScenario('zh-CN', LONG_ROAD_ID)!
  let seq = 0
  const { world, plan } = startWorldScenario(asset, p => p + (++seq))!
  const dx = plan.bricks[0].pose.xStud - asset.plan.bricks[0].pose.xStud
  const dz = plan.bricks[0].pose.zStud - asset.plan.bricks[0].pose.zStud
  const keys = [E.wukong, E.tang, E.bajie, E.wujing, E.whiteHorse]
  const ids = keys.map(k => world.entities.find(e=>e.autonomy.decisionKey === k)!.id)
  const [main] = world.scenarios
  const bull = world.scenarios.find(s=>s.graph.nodes.some(n=>n.id==='xy-s5-5'))!
  let state: WorldState = { ...world, paused:false, scenarios:[
    { ...main, graphState: { ...createScenarioGraphState(main.graph,0), tokens:[{id:'p',nodeId:'xy-m12',status:'waiting',activatedAtSeconds:0}] } },
    { ...bull,outcomeId:redeemed?'xy-bull-redeemed':undefined, graphState:{ ...createScenarioGraphState(bull.graph,0),tokens:[],ended:true,nodeRunCounts:{'xy-s5-5':1} } },
  ], entities: world.entities.filter(e=>ids.includes(e.id)), narrative: { ...world.narrative, cluesByEntityId:{ [ids[1]]:[{id:'xy-clue-true-fan',holderId:ids[1],text:'真扇',kind:'fact',confidence:1,tags:[],learnedAtSeconds:0}] } } }
  for(const id of ids.slice(1)) state = joinWorldParty(state,id,ids[0])
  const actor = (i:number) => state.entities.find(e=>e.id===ids[i])!
  // Two have reached the shrine. The horse starts at the real temple spawn,
  // not in a hand-built miniature or on the other side of the fire wall.
  for(const [i,x,z] of [[0,7,0],[1,10,0],[2,11,4],[3,15,-3]]) {
    actor(i).transform = {...actor(i).transform,x:dx+longRoadCoreX(x),y:.4,z:dz+z}
  }
  const action=getWorldStoryActions(state,plan.structures).find(a=>a.label==='三扇熄火过山')!
  state=issueWorldEntityCommand(state,action.actorId,action.command,()=>true,'replace').world
  const opts={enableAi:false,directorSimulationStarted:false,directorPlaybackActive:false}
  let sawWait=false
  for(let n=0;n<1250&&!state.scenarios[0].outcomeId;n++){
    const before=state.entities.map(e=>e.transform)
    state=advanceWorldSimulationSteps(state,plan,1,opts)
    if(state.scenarios[0].graphState?.tokens.some(t=>t.status==='dialogue'))
      state=advanceWorldScenarioDialogue(state,main.id,{enableAi:false,plan})
    if(state.scenarios[0].graphState?.tokens.some(t=>t.nodeId.endsWith('-party-arrives'))&&!sawWait){
      sawWait=true
      state=parseStoredWorldState(JSON.parse(JSON.stringify(state)),plan.id)!
      state={...state,paused:false}
    }
    state.entities.forEach((e,i)=>expect(Math.hypot(e.transform.x-before[i].x,e.transform.z-before[i].z)).toBeLessThan(1.6))
  }
  expect(sawWait).toBe(true)
  expect(state.scenarios[0].outcomeId,JSON.stringify(state.entities.map(e=>[e.autonomy.decisionKey,e.transform.x-dx,e.transform.z-dz,e.navigation.status,e.activeCommand?.type,e.commandQueue]))).toBe(redeemed?'xy-ending-root-extinguished':'xy-ending-united')
  for(const id of ids) expect(state.entities.find(e=>e.id===id)!.areaIds).toContain('xy-area-west-road')
},60000)

it('walks around the stationary Jade Princess from a valid off-grid shoulder at the shrine', () => {
  const asset = createDefaultWorldScenario('zh-CN', LONG_ROAD_ID)!
  let seq = 0
  const { world, plan } = startWorldScenario(asset, p => p + (++seq))!
  const dx = plan.bricks[0].pose.xStud - asset.plan.bricks[0].pose.xStud
  const dz = plan.bricks[0].pose.zStud - asset.plan.bricks[0].pose.zStud
  const original = (key: string) => world.entities.find(e => e.autonomy.decisionKey === key)!
  const at = (key: string, x: number, z: number) => ({
    ...original(key), transform: {x: dx + x, y: .4, z: dz + z, rotationRadians: -Math.PI / 2},
  })
  const walker = at(E.bajie, -12.8913038321672, 0)
  const jade = at(E.yumian, -14, -1)
  const leader = at(E.wukong, -75, -4)
  const wall = plan.structures!.find(s => s.name === '火焰墙')!
  const dest = { kind: 'waypoint' as const, id: `point:${dx-65},0.4,${dz-2}` }
  let state: WorldState = { ...world, entities:[walker,jade,leader], paused:false, scenarios:[],
    hiddenTargets: [{kind:'structure',id:wall.id}] }
  state = joinWorldParty(state, walker.id, leader.id)
  state = issueWorldEntityCommand(state, walker.id, { type:'move', procession:true, target:dest }, ()=>true, 'replace').world
  // Resume exactly where a previous march collided with the NPC. The
  // next retry has to find a passable entry, not snap through Jade.
  state = { ...state, entities: state.entities.map(e => e.id !== walker.id ? e : ({
    ...e, activeCommand:e.commandQueue[0], commandQueue:[], navigation:{ status:'blocked', target:dest, path:[], pathIndex:0 },
  })) }
  const who = (id: string) => state.entities.find(e => e.id === id)!
  for (let i=0;i<500;i++) {
    const before = who(walker.id).transform
    state = advanceWorldSimulationSteps(state,plan,1,{enableAi:false,suspendAutomaticControllers:true,directorPlaybackActive:false,directorSimulationStarted:false})
    const after = who(walker.id).transform
    expect(Math.hypot(after.x-before.x,after.z-before.z)).toBeLessThan(1.1)
    expect(Math.hypot(after.x-jade.transform.x,after.z-jade.transform.z)).toBeGreaterThan(1.35)
    if (!who(walker.id).activeCommand && !who(walker.id).commandQueue.length) break
  }
  expect(who(jade.id).transform).toMatchObject({x:jade.transform.x,z:jade.transform.z})
  expect(Math.hypot(who(walker.id).transform.x-(dx-65), who(walker.id).transform.z-(dz-2))).toBeLessThan(.36)
}, 30_000)
