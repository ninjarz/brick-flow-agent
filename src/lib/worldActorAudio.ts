import type { Camera } from 'three'
import type { WorldEntity, WorldEvent, WorldScenarioDialogueLine } from '../types/world'
import type { TeleportPlayback } from './teleportPlayback'
import { getSpatialSoundGain, playActorTone } from './soundEffects'

type Point = { x: number; y: number; z: number }
type Sound = 'step' | 'click' | 'jump' | 'land' | 'rush' | 'arrive' | 'hit' | 'crack' | 'fall' | 'voice'
type Cue = { sound: Sound; gain: number; pan: number; pitch: number }

export function voicePitch(key: string) {
  switch (key) {
    case 'xy-bajie': return 111
    case 'xy-tang': return 153
    case 'xy-wukong': return 205
    case 'xy-iron-fan': return 234
  }
  let hash = 0
  for (const c of key) hash = (Math.imul(hash, 31) + c.charCodeAt(0)) >>> 0
  return 118 + hash % 100
}

export function locateSound(camera: Camera, p: Point, range = 110) {
  const x = p.x - camera.position.x, y = p.y - camera.position.y, z = p.z - camera.position.z
  const d = Math.hypot(x, y, z)
  const m = camera.matrixWorld.elements
  const pan = (x * m[0] + y * m[1] + z * m[2]) / Math.max(1, d)
  return { gain: getSpatialSoundGain(d, range), pan: Math.max(-.85, Math.min(.85, pan * 1.6)) }
}

// One sample per simulation snapshot. Never replay the backlog after a pause.
export function createActorAudio(play: typeof playActorTone = playActorTone) {
  const tracks = new Map<string, Point & { stride: number; airborne: boolean; time: number }>()
  let last = -1, lastStep = -1, lastHit = -1, lineId = '', travel = '', arrived = false
  let syllable = 0, next = 0
  let silence: (() => void) | undefined
  function reset() {
    tracks.clear()
    silence?.()
    silence = undefined
    last = lastStep = lastHit = -1
    travel = lineId = ''
  }
  function update(camera: Camera, time: number, actors: WorldEntity[], events: WorldEvent[],
    line?: WorldScenarioDialogueLine, controlled?: string, teleport?: TeleportPlayback) {
    if (time === last) return
    if (time < last || time - last > .6) reset()
    const previous = last
    last = time
    const cues: Cue[] = []
    const queue = (sound: Sound, point: Point, pitch = 1) => {
      const step = sound === 'step' || sound === 'click'
      const pos = locateSound(camera, point, step ? 52 : 210)
      if (pos.gain > .015) cues.push({ sound, ...pos, pitch })
    }
    const speaker = line && actors.find(a => a.id === line.speakerId && a.health > 0)
    const key = speaker && line ? line.speakerId + ':' + line.id : ''
    if (key !== lineId) {
      silence?.()
      lineId = key
      syllable = 0
      next = time
    }
    if (speaker && line && time >= next && syllable < Math.min(9, Math.ceil(line.text.length / 3) + 1)) {
      const strong = /[！!]/.test(line.text)
      const rising = /[？?]/.test(line.text)
      const pitch = voicePitch(speaker.autonomy.decisionKey || speaker.name)
      const pos = locateSound(camera, speaker.transform)
      silence = play('voice', Math.max(.19, pos.gain), pos.pan,
        pitch * (strong ? 1.13 : 1) * (rising ? 1 + syllable * .04 : 1))
      syllable++
      next = time + (syllable % 3 === 0 ? .36 : strong ? .1 : .16)
    }
    if (teleport && actors.some(a => a.id === teleport.entityId)) {
      if (travel !== teleport.cue.id) {
        travel = teleport.cue.id
        arrived = false
        queue('rush', teleport.cue.from)
      }
      if (!arrived && teleport.progress >= (teleport.instant ? .5 : .85)) {
        arrived = true
        queue('arrive', teleport.cue.to)
      }
    }
    for (const a of actors) {
      if (a.kind !== 'actor' || a.health <= 0 || a.id === controlled || a.id === teleport?.entityId) continue
      const p = a.transform
      const old = tracks.get(a.id)
      const airborne = Boolean(a.physics?.combatJump || Math.abs(a.physics?.vy ?? 0) > .2)
      let stride = 0
      if (old) {
        const moved = Math.hypot(p.x - old.x, p.z - old.z)
        if (airborne !== old.airborne) queue(airborne ? 'jump' : 'land', p)
        else if (airborne && moved > 1) {
          if (old.stride === 0) queue('rush', p)
          stride = 1
        } else if (!airborne && a.behaviorState === 'moving' && moved < 3) {
          stride = old.stride + moved
          if (stride >= 1.12) {
            stride %= 1.12
            queue(p.y > .05 ? 'click' : 'step', p, a.definitionId === 'golem' ? .62 : 1)
          }
        }
      }
      tracks.set(a.id, { x: p.x, y: p.y, z: p.z, stride, airborne, time })
    }
    for (const [id, track] of tracks) if (track.time !== time) tracks.delete(id)
    if (previous >= 0 && time - lastHit >= .145) {
      for (let i = events.length - 1; i >= 0; i--) {
        const e = events[i]
        if (e.timeSeconds <= previous) break
        const kind = e.type === 'defeated' ? 'fall' : e.type === 'brick-hit' || e.type === 'structure-hit'
          ? 'crack' : e.type === 'damage' && !e.blocked && !e.projectileKind ? 'hit' : undefined
        if (!kind) continue
        const point = e.impactPoint ?? actors.find(a => a.id === e.targetId)?.transform ?? e.origin
        if (point) queue(kind, point)
      }
    }
    let steps = 0, impacts = 0, moves = 0
    for (const cue of cues.sort((a, b) => b.gain - a.gain)) {
      if (cue.sound === 'step' || cue.sound === 'click') {
        if (time - lastStep < .145 || ++steps > 2) continue
      } else if (cue.sound === 'hit' || cue.sound === 'crack' || cue.sound === 'fall') {
        if (++impacts > 1) continue
        lastHit = time
      } else if (++moves > 1) continue
      play(cue.sound, cue.gain * (speaker ? .45 : 1), cue.pan, cue.pitch)
    }
    if (steps) lastStep = time
  }
  return { update, reset }
}
