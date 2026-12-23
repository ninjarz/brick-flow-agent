import { describe,expect,it } from 'vitest'
import { createDefaultWorldScenario } from '../data/worldScenarios'
import type { WorldScenarioGraph,WorldScenarioGraphNode,WorldScenarioRuntime } from '../types/world'
import { prepareNodeRehearsal } from './nodeRehearsalPreparation'
import { startWorldScenario } from './worldScenarioImport'
import { createEmptyWorldState } from './worldEntity'
import { getWorldStoryActions } from './worldStoryActions'
import { advanceWorldScenarios } from './worldScenarioRuntime'
import { getFactionRelation } from './worldFactions'
const edge=(from:string,port:string,to:string)=>({id:from+port+to,from:{nodeId:from,port},to})
const line=(id:string,graph:WorldScenarioGraph):WorldScenarioRuntime=>({id,title:id,assetId:'fixture',description:'',processedEventIds:[],graph})
const end:WorldScenarioGraphNode={id:'target',kind:'dialogue',lines:[]}
const start:WorldScenarioGraphNode={id:'start',kind:'start'}
const decision:WorldScenarioGraphNode={id:'route',kind:'wait',cases:[{id:'p',label:'和谈',trigger:{eventType:'interaction'}},{id:'q',label:'决斗',trigger:{eventType:'defeated'}}]}
const truce:WorldScenarioGraphNode={id:'truce',kind:'action',action:{type:'set-faction-relation',a:'red',b:'blue',relation:'allied'}}
const fork=line('fork',{nodes:[start,decision,truce,end],edges:[edge('start','out','route'),edge('route','p','truce'),edge('truce','out','target'),edge('route','q','target')]})
describe('authored prerequisite preparation for node rehearsal',()=>{
  it('recovers the hidden quarry and evidence through the real remapped Gray Raven script; fast action is offered at the wait',()=>{
    const built=startWorldScenario(createDefaultWorldScenario('zh-CN','scenario-border-tavern')!)!, world=built.world
    const saved=JSON.stringify(world), main=world.scenarios.find(s=>s.graph.nodes.some(n=>n.id==='scenario-border-tavern-search-quarry'))!
    const go=(id:string)=>prepareNodeRehearsal(world,main.id,id,{plan:built.plan})
    const at=go('scenario-border-tavern-search-quarry')
    expect(at.kind).toBe('ready');if(at.kind!=='ready')throw Error('missing prepare')
    const visibleActions=getWorldStoryActions(advanceWorldScenarios({...at.world,paused:false}),built.plan.structures)
    expect(visibleActions.map(a=>a.label)).toContain('前往采石场查证')
    const hero=at.world.entities.find(e=>e.controller==='player')!
    expect(at.world.narrative.cluesByEntityId[hero.id].map(c=>c.id)).toContain('gray-raven-broken-arrow')
    expect(at.world.narrative.cluesByEntityId[hero.id].map(c=>c.id)).not.toContain('gray-raven-cargo-seal')
    const later=go('scenario-border-tavern-confront')
    expect(later.kind).toBe('ready');if(later.kind!=='ready')throw Error('missing prepare')
    expect(later.world.narrative.cluesByEntityId[hero.id].map(c=>c.id)).toContain('gray-raven-cargo-seal')
    expect(JSON.stringify(world)).toBe(saved)
  })
  it('asks which prior outcome occurred, without granting both, and never forges gameplay kills',()=>{
    const world={...createEmptyWorldState('p'),scenarios:[fork]}
    const a=prepareNodeRehearsal(world,'fork','target')
    expect(a.kind).toBe('choose');if(a.kind!=='choose')throw Error()
    expect(a.options.map(o=>o.label)).toEqual(['和谈','决斗'])
    for(const choice of ['p','q']){
      const selected=prepareNodeRehearsal(world,'fork','target',{choices:{[a.key]:choice}})
      expect(selected.kind).toBe('ready');if(selected.kind!=='ready')throw Error()
      expect(getFactionRelation(selected.world,'blue','red')).toBe(choice==='p'?'allied':'hostile')
      expect(selected.world.events.some(e=>e.type==='defeated')).toBe(false)
    }
  })
  it('replays a unique external outcome prerequisite without adding an independent live lane',()=>{
    const side=line('side',{nodes:[start,truce,{id:'done',kind:'outcome',outcomeId:'signed'}],edges:[edge('start','out','truce'),edge('truce','out','done')]})
    const master=line('master',{nodes:[start,{id:'check',kind:'check',cases:[{id:'signed',conditions:{mode:'all',conditions:[{type:'scenario-outcome',scenarioId:'side',outcomeId:'signed'}]}}]},end],
      edges:[edge('start','out','check'),edge('check','signed','target')]})
    const w={...createEmptyWorldState('p'),scenarios:[master,side]}, r=prepareNodeRehearsal(w,'master','target')
    expect(r.kind).toBe('ready');if(r.kind!=='ready')throw Error()
    expect(r.world.scenarios[1]).toMatchObject({outcomeId:'signed',enabled:false})
    expect(getFactionRelation(r.world,'red','blue')).toBe('allied')
    expect(w.scenarios[1].outcomeId).toBeUndefined()
  })
})

it('restores all twelve real Long Road primary milestones and their legal quick actions, including dependent side quests',()=>{
  const built=startWorldScenario(createDefaultWorldScenario('zh-CN','scenario-journey-west-long-road')!)!
  const world=built.world, saved=JSON.stringify(world)
  const g=world.scenarios.find(s=>s.graph.nodes.some(n=>n.id==='xy-m12'))!
  const expected=['古寺启程','步入白虎岭','火眼揭穿村姑','火眼揭穿老妇','盘问老翁的红绳','击杀白骨夫人','抵达土地庙','一借芭蕉扇','携定风丹再借','火焰墙前试扇','化身牛王智取真扇','三扇熄火过山']
  for(let i=1;i<=12;i++){
    const choices:Record<string,string>={}
    const id='xy-m'+i
    let r=prepareNodeRehearsal(world,g.id,id,{plan:built.plan,choices})
    for(let j=0;j<12&&r.kind==='choose';j++){
      choices[r.key]=r.options[0].id
      r=prepareNodeRehearsal(world,g.id,id,{plan:built.plan,choices})
    }
    expect(r.kind,`${id}: ${r.kind==='blocked'?r.reason:''}`).toBe('ready')
    if(r.kind!=='ready')throw Error(id)
    const live=advanceWorldScenarios({...r.world,paused:false},{plan:built.plan})
    expect(getWorldStoryActions(live,built.plan.structures,{rehearsal:true}).map(a=>a.label),id).toContain(expected[i-1])
    if(i===9||i===12){
      const tang=live.entities.find(e=>e.autonomy.decisionKey==='xy-tang')!
      expect(live.narrative.cluesByEntityId[tang.id].map(c=>c.id)).toContain(i===9?'xy-clue-wind-pearl':'xy-clue-true-fan')
    }
    if(i===12){
      const side=live.scenarios.find(s=>s.graph.nodes.some(n=>n.id==='xy-s5-5'))!
      expect(side.graphState?.nodeRunCounts['xy-s5-5']).toBe(1)
      expect(live.events.some(e=>e.type==='defeated')).toBe(false)
    }
  }
  expect(JSON.stringify(world)).toBe(saved)
},60000)
