import type { Camera } from 'three'
import type { WorldEntity, WorldEvent, WorldScenarioDialogueLine } from '../types/world'
import type { TeleportPlayback } from './teleportPlayback'
import { getSpatialSoundGain, playActorTone } from './soundEffects'

type Point = { x: number; y: number; z: number }
export type Strike = 'staff' | 'rake' | 'blade' | 'pike' | 'heavy' | 'hit'
export function weaponContact(id?: string): Strike {
  switch (id) {
    case 'monkey-king': return 'staff'
    case 'rake-warrior': return 'rake'
    case 'pikeman': return 'pike'
    case 'bull-demon-king':
    case 'golem': return 'heavy'
    default: return id?.endsWith('knight') ? 'blade' : 'hit'
  }
}
type Sound = Strike | 'step' | 'click' | 'jump' | 'land' | 'rush' | 'arrive' | 'crack' | 'fall' | 'voice'
type Cue = { sound: Sound; gain: number; pan: number; pitch: number }

export function voicePitch(key: string) {
  switch (key) {
    case 'xy-wujing': return 127
    case 'xy-bull-king': return 87
    case 'xy-bajie': return 111
    case 'xy-tang': return 153
    case 'xy-wukong': return 205
    case 'xy-iron-fan': return 234
  }
  let hash = 0
  for (const c of key) hash = (Math.imul(hash, 31) + c.charCodeAt(0)) >>> 0
  return 118 + hash % 100
}

// Vowel resonance, tone and syllable spacing stay recognizable across languages.
export function voiceProfile(key: string): { vowel: number; wave: OscillatorType; interval: number } {
  switch (key) {
    case 'xy-wukong': return { vowel: 1080, wave: 'sawtooth', interval: .115 }
    case 'xy-bajie': return { vowel: 610, wave: 'square', interval: .21 }
    case 'xy-tang': return { vowel: 760, wave: 'triangle', interval: .23 }
    case 'xy-wujing': return { vowel: 520, wave: 'triangle', interval: .18 }
    case 'xy-iron-fan': return { vowel: 1250, wave: 'sawtooth', interval: .15 }
    case 'xy-bull-king': return { vowel: 410, wave: 'square', interval: .25 }
    default: return { vowel: 320 + voicePitch(key) * 2.4, wave: 'sawtooth', interval: .17 }
  }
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
    const queue = (sound: Sound, point: Point, pitch = 1, level = 1) => {
      const step = sound === 'step' || sound === 'click'
      const pos = locateSound(camera, point, step ? 52 : 210)
      if (pos.gain > .015) cues.push({ sound, ...pos, gain: pos.gain * level, pitch })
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
      const identity = speaker.autonomy.decisionKey || speaker.name
      const pitch = voicePitch(identity)
      const profile = voiceProfile(identity)
      const pos = locateSound(camera, speaker.transform)
      silence?.()
      silence = play('voice', Math.max(.19, pos.gain), pos.pan,
        pitch * (strong ? 1.13 : 1) * (rising ? 1 + syllable * .04 : 1), profile)
      syllable++
      const pause = /…|\.\.\./.test(line.text) ? .56 : .33
      next += syllable % 3 === 0 ? pause : profile.interval * (strong ? .8 : 1)
      next = Math.max(time + .085, next)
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
    const byId = new Map<string, WorldEntity>()
    for (const a of actors) {
      byId.set(a.id, a)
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
          const running = a.stamina?.running
          const length = running ? 1.34 : 1.12
          if (stride >= length) {
            stride %= length
            queue(p.y > .05 ? 'click' : 'step', p, a.definitionId === 'golem' ? .62 : running ? .92 : 1, running ? 1.16 : 1)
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
          ? 'crack' : e.type === 'damage' && !e.blocked && !e.projectileKind
            ? weaponContact(byId.get(e.actorId)?.definitionId) : undefined
        if (!kind) continue
        const point = e.impactPoint ?? (e.targetId ? byId.get(e.targetId)?.transform : undefined) ?? e.origin
        if (point) {
          const heavy = e.type === 'damage' && (e.amount ?? 0) >= 20
          queue(kind, point, heavy ? .86 : 1, heavy ? 1.18 : 1)
        }
      }
    }
    let steps = 0, impacts = 0, moves = 0
    for (const cue of cues.sort((a, b) => b.gain - a.gain)) {
      if (cue.sound === 'step' || cue.sound === 'click') {
        if (time - lastStep < .145 || ++steps > 2) continue
      } else if (cue.sound === 'jump' || cue.sound === 'land' || cue.sound === 'rush' || cue.sound === 'arrive') {
        if (++moves > 1) continue
      } else {
        if (++impacts > 1) continue
        lastHit = time
      }
      play(cue.sound, cue.gain * (speaker ? .45 : 1), cue.pan, cue.pitch)
    }
    if (steps) lastStep = time
  }
  return { update, reset }
}
