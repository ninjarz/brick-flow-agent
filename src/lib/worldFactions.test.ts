import { describe, expect, it } from 'vitest'
import { createDefaultWorldScenario } from '../data/worldScenarios'
import { getFactionRelation, getWorldFactions, normalizeFactionRelations, normalizeWorldFactions, setWorldFactionRelation, upsertWorldFaction } from './worldFactions'
import { addWorldScenario, startWorldScenario } from './worldScenarioImport'
import { createEmptyWorldState } from './worldEntity'
import { parseStoredWorldState } from './worldStateStorage'
import { createWorldDirectorCheckpoint, restoreWorldDirectorCheckpoint } from './worldDirectorReplay'
import { createWorkspaceSerializer } from './workspaceSerialization'
import { parseImportedProject } from './planFileIO'
import { createWorkspaceSession } from './workspaceSession'

const guild = { id: 'river-guild', name: '渡口商会', color: '#356734' }
const parsed = (world: ReturnType<typeof createEmptyWorldState>) => parseStoredWorldState(JSON.parse(JSON.stringify(world)), world.planId)!
describe('world faction model and persistence', () => {
  it('keeps old saves sparse, and handles symmetric defaults, overrides and unregistered actor IDs', () => {
    const world = parsed(createEmptyWorldState('legacy'))
    expect(world.factions).toBeUndefined()
    expect(world.factionRelations).toBeUndefined()
    expect(getWorldFactions(world, 'zh-CN').map(f => f.name)).toEqual(['蓝方', '红方', '中立'])
    expect(getFactionRelation(world,'red','blue')).toBe('hostile')
    expect(getFactionRelation(world,'neutral','neutral')).toBe('neutral')
    expect(getFactionRelation(world,'legacy','legacy')).toBe('allied')
    expect(getFactionRelation(world,'legacy','other')).toBe('neutral')
    const registered = upsertWorldFaction(world,guild)
    const allied = setWorldFactionRelation(registered,'blue',guild.id,'allied')
    const changed = setWorldFactionRelation(allied,guild.id,'blue','hostile')
    expect(changed.factionRelations).toHaveLength(1)
    expect(getFactionRelation(changed,'blue',guild.id)).toBe('hostile')
    expect(getFactionRelation(allied,guild.id,'blue')).toBe('allied')
    expect(normalizeWorldFactions([{ ...guild, id: 'red' }, { ...guild, color: 'url(css)' }, guild])).toEqual([guild])
    expect(normalizeFactionRelations([{ a: 'red', b: 'red', relation: 'hostile' }])).toEqual([])
  })
  it('imports/remaps actors while retaining faction IDs, serializes director checkpoints, and restores authored state', () => {
    const template = createDefaultWorldScenario('zh-CN','scenario-border-tavern')!
    template.scenario!.graph.nodes.push({id:'faction-action',kind:'action',action:{type:'set-faction-relation',a:guild.id,b:'blue',relation:'allied',delaySeconds:2}})
    const authored = setWorldFactionRelation(upsertWorldFaction(template.world,guild),guild.id,'blue','allied')
    const source = { ...template, world: { ...authored, entities: authored.entities.map((e,i) => ({...e, factionId: i===0 ? guild.id : i===1 ? 'legacy-guard' : e.factionId})) } }
    const imported = startWorldScenario(source)!
    const {serialized} = createWorkspaceSerializer()(imported.plan, 'faction demo', imported.world, Number.MAX_SAFE_INTEGER)
    const world = parseImportedProject(JSON.parse(serialized!))!.world!
    expect(world.factionRelations).toEqual(imported.world.factionRelations)
    expect(world.scenarios[0].graph.nodes.find(n=>n.id==='faction-action')).toMatchObject({action:{type:'set-faction-relation',a:'blue',b:guild.id,relation:'allied',delaySeconds:2}})
    expect(world.entities[0].id).not.toBe(source.world.entities[0].id)
    expect(world.entities[0].factionId).toBe(guild.id)
    expect(getWorldFactions(world,'en-US')).toContainEqual({ id:'legacy-guard', name:'legacy-guard', color:'#64748b' })
    expect(world.factions).toEqual([guild])
    expect(getFactionRelation(world,'blue',guild.id)).toBe('allied')
    const checkpoint = createWorldDirectorCheckpoint(world)
    const altered = setWorldFactionRelation(world,'blue',guild.id,'neutral')
    const stored = parsed({ ...altered, narrative: { ...altered.narrative, directorTurns: [{id:'test-turn',playerText:'advance',createdAtSeconds:1,status:'completed',entries:[],checkpoint}] } })
    const restored = restoreWorldDirectorCheckpoint(stored, stored.narrative.directorTurns[0].checkpoint!)
    expect(getFactionRelation(restored,guild.id,'blue')).toBe('allied')
    const session = createWorkspaceSession({world,plan:imported.plan,prompt:''})
    session.beginPlaytest(altered)
    session.restartPlaytest({world:altered,plan:imported.plan,prompt:''})
    session.restorePlaytest()
    expect(session.getPersistentSnapshot().world.factionRelations).toEqual(world.factionRelations)
    const added = addWorldScenario(imported.plan, altered, source)!
    expect(added.world.factions).toEqual([guild])
    expect(getFactionRelation(added.world,guild.id,'blue')).toBe('neutral')
  })
})
