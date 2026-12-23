import { describe, expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { createDefaultWorldScenario } from '../data/worldScenarios'
import type { WorldScenarioRuntime, WorldEntityCommand, WorldState } from '../types/world'
import { createEmptyWorldState, createWorldEntity, parseStoredWorldState } from './worldEntity'
import { getFactionRelation, setWorldFactionRelation, upsertWorldFaction } from './worldFactions'
import { setFactionDiplomacy } from './worldCeasefire'
import { advanceWorldScenarios } from './worldScenarioRuntime'
import { scenarioGraph } from './worldScenarioGraphBuilder'

const def = worldEntityDefinitionById.get('knight')!
const command = (id: string): WorldEntityCommand => ({ type: 'attack', target: { kind: 'entity', id } })
const faction = { id: 'moyun', name: '摩云洞', color: '#b7791f' }
function fixture(): WorldState {
  const bull = createWorldEntity(def, { id:'bull', factionId:'moyun' }), jade = createWorldEntity(def,{ id:'jade', factionId:'moyun' }), hero = createWorldEntity(def,{ id:'hero',factionId:'blue' }), rival = createWorldEntity(def,{id:'rival',factionId:'red'})
  bull.activeCommand=command(hero.id); bull.combat.lastAttackerId=hero.id; jade.commandQueue=[command(hero.id)]; hero.activeCommand=command(bull.id); hero.combat.lastAttackerId=bull.id; rival.activeCommand=command(hero.id)
  return setWorldFactionRelation(upsertWorldFaction({...createEmptyWorldState('p'), entities:[bull,jade,hero,rival]},faction),'blue','moyun','hostile')
}

describe('faction diplomacy in the story runtime', () => {
  it('truce clears only cross-faction attack and retaliation without switching memberships',()=>{
    const world=fixture(); const rest=setFactionDiplomacy(world,'moyun','blue','neutral')
    const [bull,jade,hero,rival]=rest.entities
    expect(getFactionRelation(rest,'blue','moyun')).toBe('neutral')
    expect([bull.factionId,jade.factionId,hero.factionId,rival.factionId]).toEqual(['moyun','moyun','blue','red'])
    expect(bull.activeCommand).toBeUndefined();expect(bull.combat.lastAttackerId).toBeUndefined();expect(jade.commandQueue).toHaveLength(0);expect(hero.activeCommand).toBeUndefined()
    expect(rival.activeCommand).toEqual(command(hero.id));expect(getFactionRelation(world,'moyun','blue')).toBe('hostile')
  })
  it('executes a graph diplomacy action and preserves it on reload',()=>{
    const g=scenarioGraph(); g.chain(g.start(),g.act('truce',{type:'set-faction-relation',a:'moyun',b:'blue',relation:'allied'}),g.outcome('done','done'))
    const scenario: WorldScenarioRuntime={id:'diplomacy',assetId:'diplomacy',title:'外交',description:'',processedEventIds:[],graph:g.build()}
    const state=advanceWorldScenarios({...fixture(),scenarios:[scenario]},{enableAi:false})
    expect(state.scenarios[0].outcomeId).toBe('done');expect(getFactionRelation(state,'moyun','blue')).toBe('allied')
    const restored=parseStoredWorldState(JSON.parse(JSON.stringify(state)),state.planId)!
    expect(getFactionRelation(restored,'blue','moyun')).toBe('allied');expect(restored.entities[0].factionId).toBe('moyun')
  })
  it('assigns the Bull King and Jade to one actual Long Road household and declares a scripted feud',()=>{
    const asset=createDefaultWorldScenario('zh-CN','scenario-journey-west-long-road')!
    const [bull,jade]=['xy-bull-king','xy-yumian'].map(id=>asset.world.entities.find(e=>e.autonomy.decisionKey===id)!)
    expect(bull.factionId).toBe(jade.factionId);expect(bull.factionId).toBe('journey-moyun');expect(getFactionRelation(asset.world,bull.factionId,'blue')).toBe('neutral')
    const graph=asset.additionalScenarios!.find(s=>s.graph.nodes.some(n=>n.id==='xy-s5-2-hostile-1'))!.graph
    expect(graph.nodes.find(n=>n.id==='xy-s5-2-hostile-1')).toMatchObject({kind:'action',action:{type:'set-faction-relation',a:'journey-moyun',b:'blue',relation:'hostile'}})
  })
})
