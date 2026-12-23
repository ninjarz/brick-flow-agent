import { describe, expect, it } from 'vitest'
import { activePersonalScene, makePersonalSceneLibrary } from './personalSceneLibrary'
import type { PlayRunStore } from './playRunDatabase'
import { createWorkspaceSession, type WorkspaceSnapshot } from './workspaceSession'
import { createEmptyWorldState, createWorldEntity } from './worldEntity'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { makeBrick } from './planUtils'

function fixture() {
  const rows = new Map<string,unknown>()
  const library = makePersonalSceneLibrary(async <T>(mode:'readonly'|'readwrite', execute:(store:PlayRunStore)=>Promise<T>)=>{
    const draft=new Map(rows)
    const result=await execute({get:async k=>structuredClone(draft.get(k)),put:(k,v)=>{draft.set(k,structuredClone(v))},
      remove:k=>{draft.delete(k)},has:async k=>draft.has(k),keys:async p=>[...draft.keys()].filter(k=>k.startsWith(p))})
    if(mode==='readwrite') {rows.clear(); for(const item of draft) rows.set(...item)}
    return result
  })
  const world=createEmptyWorldState('initial')
  world.entities.push(createWorldEntity(worldEntityDefinitionById.get('knight')!))
  world.hiddenTargets.push({kind:'entity',id:world.entities[0].id})
  world.scenarios.push({id:'story',assetId:'personal',title:'story',description:'',processedEventIds:[],graph:{nodes:[{kind:'start',id:'start'}],edges:[]}})
  const work:WorkspaceSnapshot={world,prompt:'my prompt',plan:{id:'initial',title:'test',source:'template-local',prompt:'test',bricks:[makeBrick('minecraft-chest','brown',0,0,0)],steps:[]}}
  return {rows,library,work}
}
describe('v44 personal scene storage',()=>{
  it('loads an original snapshot and preserves authored state, ignoring temporary play changes',async()=>{
    const {rows,library,work}=fixture()
    const old={id:'old',revision:4,name:'old',planId:'initial',partCount:1,storylineCount:1,characterCount:1,savedAt:1}
    rows.set('personal-scene-library:index:v1',[old]);rows.set('personal-scene-library:content:v1:old',work)
    rows.set('play-run-meta:v1:unrelated','untouched')
    const {snapshot,entry}=await library.read('old')
    expect(activePersonalScene({planId:'initial',projectId:'first',entry},'initial','second')).toBeUndefined()
    expect(activePersonalScene({planId:'initial',projectId:'first',entry},'initial','first')).toBe(entry)
    const session=createWorkspaceSession(snapshot)
    session.beginPlaytest({...snapshot.world,hiddenTargets:[],entities:[],events:[],elapsedSeconds:88})
    const updated=await library.save(session.getPersistentSnapshot(),'new title',entry)
    const saved=await library.read(updated.id)
    expect(saved.snapshot).toEqual({...work,plan:{...work.plan,title:'new title'},world:{...work.world,paused:true}})
    expect(updated.revision).toBe(5)
    await expect(library.save(work,'stale',old)).rejects.toThrow('SCENE_CONFLICT')
    const copy=await library.save(work,'copy')
    expect(copy.id).not.toBe(old.id)
    expect((await library.list()).map(e=>e.name)).toEqual(['copy','new title'])
    expect(rows.get('play-run-meta:v1:unrelated')).toEqual('untouched')
  })
  it('fails closed on a damaged index without replacing it',async()=>{
    const {rows,library,work}=fixture()
    rows.set('personal-scene-library:index:v1',{bad:true})
    await expect(library.save(work,'new')).rejects.toThrow('SCENE_INDEX_INVALID')
    expect(rows.size).toBe(1)
  })
})

it('retains three prior snapshots and preserves unrelated malformed index rows', async () => {
  const { library, rows, work } = fixture()
  const key = 'personal-scene-library:index:v1'
  rows.set(key, [null, { id: 'broken' }])
  let entry = await library.save(work, 'first')
  for (let i = 2; i <= 5; i++) entry = await library.save(work, 'version '+i, entry)
  expect(entry.history).toEqual([4, 3, 2])
  expect((await library.read(entry.id, 2)).snapshot.plan.title).toBe('version 2')
  expect((await library.read(entry.id)).snapshot.plan.title).toBe('version 5')
  await expect(library.read(entry.id, 1)).rejects.toThrow('SCENE_CONTENT_INVALID')
  let skipped = 0
  expect(await library.list(n => { skipped = n })).toEqual([entry])
  expect(skipped).toBe(2)
  expect(rows.get(key)).toEqual([entry, null, { id: 'broken' }])
})

it('reopens editable custom factions from the authored personal scene, not its temporary playtest', async () => {
  const {library,work}=fixture()
  work.world.factions=[{id:'gate',name:'守门人',color:'#118866'}]
  work.world.factionRelations=[{a:'blue',b:'gate',relation:'allied'}]
  work.world.entities[0].factionId='gate'
  const session=createWorkspaceSession(work)
  session.beginPlaytest({...work.world,factions:[],factionRelations:[]})
  const entry=await library.save(session.getPersistentSnapshot(),'阵营场景')
  const reopened=(await library.read(entry.id)).snapshot.world
  expect(reopened.factions).toEqual(work.world.factions)
  expect(reopened.factionRelations).toEqual(work.world.factionRelations)
  expect(reopened.entities[0].factionId).toBe('gate')
})
