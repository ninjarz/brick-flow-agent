import type { WorldEntity } from '../types/world'
import { hostile, allied, type Diplomacy } from './worldCombatDiplomacy'
import { isActiveActor } from './worldActorStatus'

export const effects = ['stun','slow','ward','regen','burn','armor'] as const
export type Effect = typeof effects[number]
export type Buffs = Partial<Record<Effect, { until: number; power: number; source: string; tick: number }>>
export const icons = { stun:'✦', slow:'❄', ward:'⬡', regen:'✚', burn:'♨', armor:'◆' }
export function readBuffs(input: unknown, now: number) {
  const out: Buffs = {}
  if (input && typeof input === 'object') for (const key of effects) {
    const value = (input as Buffs)[key]
    if (value && Number.isFinite(value.until) && value.until > now && Number.isFinite(value.power)
      && value.power > 0 && Number.isFinite(value.tick) && typeof value.source === 'string') out[key] = { ...value }
  }
  return Object.keys(out).length ? out : undefined
}

export const techniques = {
  wall: ['盾墙','Shield wall',5,24,10],
  pierce: ['穿透箭','Piercing shot',16,18,7],
  frost: ['冰霜新星','Frost nova',6,14,9],
  barrier: ['圣光护盾','Holy shield',9,32,9],
  cloud: ['筋斗云','Cloud leap',5,0,6],
  quake: ['震地','Quake',5,22,8],
  defend: ['护法','Guard',7,28,8],
  cleanse: ['净化','Cleanse',9,0,6],
  rush: ['蛮牛冲撞','Bull rush',5,30,8],
  wind: ['芭蕉扇','Gale',9,12,7],
} as const
export type Technique = keyof typeof techniques
export const isTechnique = (id: string): id is Technique => Object.hasOwn(techniques, id)
export const friendly = (id: Technique) => ['wall','barrier','defend','cleanse','cloud'].includes(id)

export function selectTechnique(id: Technique, actor: WorldEntity, yaw: number, units: readonly WorldEntity[],
  world: Diplomacy, hidden: ReadonlySet<string>, now: number, visible: (target: WorldEntity) => boolean) {
  if (id === 'cloud') return [actor.id]
  const sin = Math.sin(yaw), cos = Math.cos(yaw)
  const help = friendly(id)
  const hits: string[] = []
  let best = Infinity
  for (const u of units) {
    if (!isActiveActor(u, hidden, now) || u.storylineId !== actor.storylineId) continue
    const x = u.transform.x - actor.transform.x, z = u.transform.z - actor.transform.z
    const d = Math.hypot(x,z), f = x*sin + z*cos
    if (d > techniques[id][2] || Math.abs(u.transform.y - actor.transform.y) > 3) continue
    if (help ? !allied(world, actor, u) : !hostile(world, actor, u)) continue
    if ((id === 'pierce' || id === 'rush') && (f < 0 || Math.abs(x*cos-z*sin) > 1.2)) continue
    if (id === 'wind' && f < d*.5 || id === 'wall' && f > .5) continue
    const b = u.combat.buffs
    if (id === 'cleanse' && !(b?.burn || b?.slow || b?.stun)) continue
    if (id === 'defend' && u.id === actor.id) continue
    if (u.id !== actor.id && !visible(u)) continue
    if (id === 'barrier' || id === 'defend') {
      const score = u.health/u.maxHealth + (b?.ward ? 2 : 0) + (u.id === actor.id ? .5 : 1 - f/Math.max(.1,d))
      if (score < best) { best = score; hits[0] = u.id }
    } else hits.push(u.id)
  }
  return hits
}

export function enchant(u: WorldEntity, actor: WorldEntity, id: Technique, now: number): WorldEntity {
  const buffs = { ...u.combat.buffs }
  const add = (key: Effect, duration: number, power = 1) => {
    const old = buffs[key]
    buffs[key] = { source: actor.id, power: Math.max(power, old?.power ?? 0),
      until: Math.max(now + duration, old?.until ?? 0), tick: old?.tick ?? now + 1 }
  }
  if (id === 'wall' || id === 'barrier' || id === 'defend') add('ward', 5, techniques[id][3])
  if (id === 'wall' || id === 'cloud' || id === 'defend') {
    add('armor', 2)
    delete buffs.stun
    delete buffs.slow
  }
  if (id === 'barrier') add('regen', 4, 3)
  if (id === 'cleanse') { delete buffs.stun; delete buffs.slow; delete buffs.burn }
  if (id === 'pierce') add('burn', 3, 2)
  if (!buffs.armor) {
    if (id === 'frost') add('slow', 3, .5)
    if (id === 'quake' || id === 'rush') add('stun', .7)
  }
  let physics = u.physics
  if (!buffs.armor && (id === 'quake' || id === 'wind' || id === 'rush') && u.definitionId !== 'catapult') {
    const yaw = Math.atan2(u.transform.x - actor.transform.x,u.transform.z - actor.transform.z)
    const force = id === 'wind' ? 13 : 9
    physics = { vx: Math.sin(yaw)*force, vz: Math.cos(yaw)*force, vy: id === 'rush' ? 6 : 3 }
  }
  return { ...u, physics, combat: { ...u.combat, buffs } }
}

export function absorb(u: WorldEntity, amount: number) {
  const ward = u.combat.buffs?.ward
  if (!ward) return { unit: u, damage: amount }
  const buffs = { ...u.combat.buffs }
  if (ward.power <= amount) delete buffs.ward
  else buffs.ward = { ...ward, power: ward.power - amount }
  return { unit: { ...u, combat: { ...u.combat, buffs } }, damage: Math.max(0, amount - ward.power) }
}
