import type { BrickStructure, PlacedBrick } from '../types/bricks'
import type { Locale } from '../types/locale'
import type { WorldEntity, WorldEntityCommand } from '../types/world'
import { getBrickBounds } from './planUtils'
import type { SceneWeatherMode } from './sceneAmbientLife'
import type { SceneTimeOfDay } from './sceneLighting'
import type { NightLightSource } from './sceneNightLights'

export type NpcAtmosphereReaction = {
  entityId: string
  command: WorldEntityCommand
  speech?: string
}

/**
 * Computes gentle, non-intrusive idle NPC reactions to weather and time of day:
 * - During rain: nearby idle NPCs seek shelter under covered roofed structures (pavilions/eaves).
 * - At night: nearby idle NPCs stroll gently toward the closest glowing lantern.
 * Never interrupts active commands, queued commands, combat, or the player-controlled entity.
 */
export function planAtmosphereNpcReactions({
  entities,
  bricks,
  structures = [],
  nightLights = [],
  weather,
  timeOfDay,
  controlledEntityId,
  locale = 'zh-CN',
}: {
  entities: readonly WorldEntity[]
  bricks: readonly PlacedBrick[]
  structures?: readonly BrickStructure[]
  nightLights?: readonly NightLightSource[]
  weather: SceneWeatherMode
  timeOfDay: SceneTimeOfDay
  controlledEntityId?: string
  locale?: Locale
}): NpcAtmosphereReaction[] {
  if (weather !== 'rain' && timeOfDay !== 'night') return []
  const idleActors = entities.filter(e =>
    e.health > 0
    && !e.autonomy.holdPositionWhenIdle
    && e.id !== controlledEntityId
    && !e.activeCommand
    && e.commandQueue.length === 0
    && e.behaviorState === 'idle',
  )
  if (idleActors.length === 0) return []

  const reactions: NpcAtmosphereReaction[] = []

  if (weather === 'rain') {
    const brickByIdMap = new Map(bricks.map(b => [b.id, b]))
    const shelters: Array<{ x: number; z: number; y: number }> = []
    for (const s of structures) {
      if (!s.roofBrickIds?.length) continue
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, minY = Infinity
      for (const id of s.roofBrickIds) {
        const brick = brickByIdMap.get(id)
        if (!brick) continue
        const b = getBrickBounds(brick)
        if (!b) continue
        minX = Math.min(minX, b.minX)
        maxX = Math.max(maxX, b.maxX)
        minZ = Math.min(minZ, b.minZ)
        maxZ = Math.max(maxZ, b.maxZ)
        minY = Math.min(minY, b.minY)
      }
      if (Number.isFinite(minX) && minY >= 3.0) {
        shelters.push({ x: (minX + maxX) * 0.5, z: (minZ + maxZ) * 0.5, y: 0 })
      }
    }
    if (shelters.length === 0) return []
    const maxRainMovers = Math.min(4, idleActors.length)
    for (let i = 0; i < idleActors.length && reactions.length < maxRainMovers; i += 1) {
      const actor = idleActors[i]
      let best: { x: number; z: number; dist: number } | undefined
      for (const sh of shelters) {
        const dist = Math.hypot(sh.x - actor.transform.x, sh.z - actor.transform.z)
        if (dist >= 3 && dist <= 34 && (!best || dist < best.dist)) {
          best = { x: sh.x, z: sh.z, dist }
        }
      }
      if (!best) continue
      const jitterAngle = (i * 2.39996) % (Math.PI * 2)
      const tx = Number((best.x + Math.cos(jitterAngle) * 1.4).toFixed(2))
      const tz = Number((best.z + Math.sin(jitterAngle) * 1.4).toFixed(2))
      reactions.push({
        entityId: actor.id,
        command: {
          type: 'move',
          target: { kind: 'waypoint', id: `point:${tx},${Number(actor.transform.y.toFixed(2))},${tz}` },
        },
        speech: reactions.length === 0
          ? (locale === 'zh-CN' ? '下雨了，先到檐下避避。' : 'Rain is starting — let us step under the eaves.')
          : undefined,
      })
    }
    return reactions
  }

  if (timeOfDay === 'night' && nightLights.length > 0) {
    const maxNightMovers = Math.min(3, idleActors.length)
    for (let i = 0; i < idleActors.length && reactions.length < maxNightMovers; i += 1) {
      const actor = idleActors[i]
      let best: { x: number; z: number; dist: number } | undefined
      for (const lamp of nightLights) {
        const dist = Math.hypot(lamp.x - actor.transform.x, lamp.z - actor.transform.z)
        if (dist >= 4 && dist <= 26 && (!best || dist < best.dist)) {
          best = { x: lamp.x, z: lamp.z, dist }
        }
      }
      if (!best) continue
      const angle = (i * 2.1 + 0.5) % (Math.PI * 2)
      const tx = Number((best.x + Math.cos(angle) * 2.2).toFixed(2))
      const tz = Number((best.z + Math.sin(angle) * 2.2).toFixed(2))
      reactions.push({
        entityId: actor.id,
        command: {
          type: 'move',
          target: { kind: 'waypoint', id: `point:${tx},${Number(actor.transform.y.toFixed(2))},${tz}` },
        },
        speech: reactions.length === 0
          ? (locale === 'zh-CN' ? '华灯初上，夜色正好。' : 'The lanterns are aglow tonight.')
          : undefined,
      })
    }
  }

  return reactions
}
