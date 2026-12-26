import { describe, expect, it } from 'vitest'
import { Euler, Object3D } from 'three'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { createMeleeRibbon, sampleMeleeRibbon } from '../components/scene/meleeTrail'
import { createBattleAudioMixer } from './worldBattleAudio'
import { getWorldImpactAge, getWorldKnockdownPose, type WorldImpactPlayback } from './worldCombatPresentation'
import { createEmptyWorldState, createWorldEntity } from './worldEntity'
import { getMeleeArmPose, getMeleeContact, meleeStyles } from './worldMeleePresentation'
import { stepWorldSimulation } from './worldSimulation'
import { essentialDownedSeconds } from './worldScenarioSimulation'

const def = (id: string) => worldEntityDefinitionById.get(id)!
const point = (z: number) => ({ x: 0, y: 0, z, rotationRadians: 0 })

describe('character melee feedback', () => {
  it.each([
    ['monkey-king', 'staff', 'sword', 26],
    ['rake-warrior', 'rake', 'slam', 21],
  ] as const)('starts %s motion, impact, damage and story fall on the same hit', (role, style, sound, damage) => {
    const actor = createWorldEntity(def(role), { id: 'import-remapped', factionId: 'blue', transform: point(0) })
    actor.activeCommand = { type: 'attack', target: { kind: 'entity', id: 'essential' } }
    const target = createWorldEntity(def('knight'), { id: 'essential', factionId: 'red', transform: point(2.2) })
    target.controller = 'player'
    target.essential = true
    target.health = 5
    let world = { ...createEmptyWorldState('melee'), entities: [actor, target] }
    for (let i = 0; i < 15 && !world.events.some(ev => ev.type === 'attack'); i++) {
      expect(world.entities[1].health).toBe(5)
      world = stepWorldSimulation(world, [], .1)
    }
    const hit = world.events.find(ev => ev.type === 'attack')!
    const victim = world.entities[1]
    expect(hit).toMatchObject({ actorId: actor.id, targetId: target.id, timeSeconds: world.elapsedSeconds })
    expect(world.events.filter(ev => ev.type === 'damage' || ev.type === 'downed').map(ev => [ev.type, ev.timeSeconds]))
      .toEqual([['damage', hit.timeSeconds], ['downed', hit.timeSeconds]])
    expect(victim.combat.numbers).toMatchObject([{ kind: 'damage', amount: damage, timeSeconds: hit.timeSeconds }])
    expect(victim.health).toBe(1)
    const until = hit.timeSeconds + essentialDownedSeconds
    expect(victim.combat.downedUntilSeconds).toBe(until)
    const fx = getMeleeContact(def(role), hit.origin!, hit.impactPoint!, target.transform.y)!
    expect(fx).toMatchObject({ ...hit.impactPoint, melee: { style, groundY: 0 }, sound })
    expect(getMeleeArmPose(def(role), world.entities[0].combat.cooldownRemainingSeconds).contact).toBe(true)
    expect(getWorldKnockdownPose(victim, hit.timeSeconds)?.amount).toBe(0)
    expect(getWorldKnockdownPose(victim, hit.timeSeconds + .13)?.amount).toBeCloseTo(.5)
    expect(getWorldKnockdownPose(victim, hit.timeSeconds + 2)?.amount).toBe(1)
    expect(getWorldKnockdownPose(victim, until - .19)?.amount).toBeCloseTo(.5)
    expect(getWorldKnockdownPose(victim, until)).toBeUndefined()
    const mixer = createBattleAudioMixer()
    const cue = { id: hit.id, kind: fx.sound, gain: .25 }
    expect(mixer(hit.timeSeconds, [cue])?.selected?.kind).toBe(sound)
    expect(mixer(hit.timeSeconds + .05, [cue])).toBeUndefined()
  })

  it('never anticipates an impact or restarts its tail after pausing / loading history', () => {
    const seen: WorldImpactPlayback = new Map()
    expect(getWorldImpactAge(seen, 'swing', 2, 1.9, .05)).toBe(-1)
    expect(getWorldImpactAge(seen, 'swing', 2, 2.2, .05)).toBe(0)
    expect(getWorldImpactAge(seen, 'swing', 2, 2.2, .05)).toBe(.05)
    expect(getWorldImpactAge(seen, 'swing', 2, 2.2, 0)).toBe(.05)
    expect(getWorldImpactAge(seen, 'swing', 2, 2.3, .05)).toBe(.1)
    expect(getWorldImpactAge(seen, 'old', 1, 2.3, .05)).toBe(-1)
    expect(seen.size).toBe(1)
  })

  it('keeps a free first-person swing light, without a ground strike, and leaves knights unchanged', () => {
    const missed = getMeleeContact(def('rake-warrior'), point(0), point(3))!
    expect(missed.melee.groundY).toBeUndefined()
    expect(missed.sound).toBe('sword')
    expect(getMeleeContact(def('knight'), point(0), point(3))).toBeUndefined()
  })

  it.each([-.9, 0, .7])('keeps the first-person staff sweep below the aim point at pitch %s', pitch => {
    const contact = getMeleeContact(def('monkey-king'), point(0), point(2.5))!
    const ribbon = new Object3D()
    const rotation = new Euler(0, 0, 0, 'YXZ')
    for (const age of [0, .09, .18]) {
      for (const lane of [0, 1]) {
        const fx = { ...contact, id: 1, kind: 'cleave' as const, yaw: 0, pitch, age }
        sampleMeleeRibbon(fx, { ...contact.melee, firstPerson: true }, lane, ribbon, rotation)
        const up = (ribbon.position.y - fx.y) * Math.cos(pitch) - (ribbon.position.z - fx.z) * Math.sin(pitch)
        expect(up).toBeLessThan(0)
        expect(up).toBeGreaterThan(-.3)
      }
    }
  })

  it('shares one tapered mesh with distinct lateral and descending sweeps', () => {
    const geometry = createMeleeRibbon()
    expect(geometry.index!.count / 3).toBe(32)
    const ribbon = new Object3D()
    const rotation = new Euler(0, 0, 0, 'YXZ')
    for (const role of ['monkey-king', 'rake-warrior']) {
      const contact = getMeleeContact(def(role), point(0), point(2.5), 0)!
      const fx = { ...contact, id: 1, kind: 'cleave' as const, yaw: 0, age: 0 }
      const style = meleeStyles[contact.melee.style]
      expect(sampleMeleeRibbon(fx, contact.melee, 1, ribbon, rotation)).toBeGreaterThan(.8)
      const start = ribbon.position.clone()
      fx.age = style.trailSeconds / 2
      sampleMeleeRibbon(fx, contact.melee, 1, ribbon, rotation)
      if (role === 'monkey-king') expect(ribbon.position.x - start.x).toBeGreaterThan(1)
      else expect(ribbon.position.y - start.y).toBeLessThan(-.6)
      fx.age = style.trailSeconds
      expect(sampleMeleeRibbon(fx, contact.melee, 1, ribbon, rotation)).toBe(0)
    }
    geometry.dispose()
  })
})
