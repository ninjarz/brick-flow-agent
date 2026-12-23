import { describe, expect, it, vi } from 'vitest'
import { createElement, isValidElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createDefaultWorldScenario } from '../data/worldScenarios'
import { startWorldScenario } from './worldScenarioImport'
import { AnnotatedText } from '../components/NarrativeText'
import { buildNarrativeReferences, resolveNarrativeSelection, type NarrativeTarget } from './narrativeReference'

const source = createDefaultWorldScenario('zh-CN', 'scenario-journey-west-long-road')!
let serial=0
const {world: initialWorld, plan} = startWorldScenario(source, tag => `${tag}-${++serial}`)!
const cave = plan.structures!.find(s=>s.name === '翠云山芭蕉洞')!
const princess = initialWorld.entities.find(e=>e.name === '罗刹女')!
const targets: NarrativeTarget[] = [{kind:'structure',id:cave.id}, {kind:'entity',id:princess.id}]
// The two named objects are present at this point in the published dialogue.
const world = {...initialWorld, hiddenTargets: initialWorld.hiddenTargets.filter(t => t.id !== cave.id && t.id !== princess.id)}
const text='唯有向南边翠云山芭蕉洞罗刹女借来芭蕉扇，方可熄火过山。'

describe('story narrative links on actual Long Road map',()=>{
  it('renders actual buttons, responds to both clicks, and shows selected state',()=>{
    const callback=vi.fn()
    const references=buildNarrativeReferences(world,plan.structures!,'zh-CN',targets[0])
    const html=renderToStaticMarkup(createElement(AnnotatedText,{text,references,onSelectReference:callback}))
    expect(html).toContain('class="narrative-reference structure" aria-pressed="true"')
    expect(html).toContain('class="narrative-reference entity" aria-pressed="false"')
    const nodes=AnnotatedText({text,references,onSelectReference:callback})
    expect(Array.isArray(nodes)).toBe(true)
    if (!Array.isArray(nodes)) throw new Error('expected rendered tokens')
    const buttons=nodes.filter(isValidElement) as ReactElement<{onClick:()=>void}>[]
    expect(buttons.length).toBe(2)
    buttons.forEach(button=>button.props.onClick())
    expect(callback.mock.calls).toEqual(targets.map(target=>[target]))
  })
  it('locates both live remapped IDs and frames the full structure without mutating state',()=>{
    const snapshot=JSON.stringify({world,plan})
    const place=resolveNarrativeSelection(plan,world,targets[0])!
    const actor=resolveNarrativeSelection(plan,world,targets[1])!
    expect(place.brickIds).toEqual(cave.brickIds)
    expect(place.shot.radius).toBeGreaterThan(10)
    expect(actor.shot).toMatchObject({x:princess.transform.x,z:princess.transform.z})
    expect(JSON.stringify({world,plan})).toBe(snapshot)
  })
  it('never exposes hidden objects or resolves stale targets and does not guess duplicate names',()=>{
    const hiddenWorld={...world,hiddenTargets:[...world.hiddenTargets,...targets]}
    expect(buildNarrativeReferences(hiddenWorld,plan.structures!,'zh-CN').map(r=>r.target)).not.toContainEqual(targets[0])
    for (const target of targets) expect(resolveNarrativeSelection(plan,hiddenWorld,target)).toBeUndefined()
    expect(resolveNarrativeSelection(plan,world,{kind:'entity',id:'stale'})).toBeUndefined()
    expect(buildNarrativeReferences(world,[...plan.structures!,{...cave,id:'duplicate'}],'zh-CN').some(r=>r.name===cave.name)).toBe(false)
  })
})
