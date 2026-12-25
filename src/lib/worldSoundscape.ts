import type { WorldState } from '../types/world'
import type { SceneWeatherMode } from './sceneAmbientLife'
import type { SceneGroundMode } from './sceneGround'
import type { SceneTimeOfDay } from './sceneLighting'
import { channel } from './audioMix'
import { soundOutput } from './soundEffects'

export type AtmosphereAudioState = {
  groundMode: SceneGroundMode
  timeOfDay: SceneTimeOfDay
  weather: SceneWeatherMode
  sunlit: boolean
}

export function resolveAtmosphereAudioProfile(state: AtmosphereAudioState): {
  breezeHz: number
  breezeGain: number
  rainGain: number
  crickets: boolean
} {
  if (!state.sunlit) return { breezeHz: 460, breezeGain: 0, rainGain: 0, crickets: false }
  const isRain = state.weather === 'rain'
  const isMeadow = state.groundMode === 'meadow'
  const isSand = state.groundMode === 'clay'
  const breezeHz = isSand ? 820 : isMeadow ? 560 : 480
  const breezeGain = isMeadow ? 0.016 : isSand ? 0.013 : state.weather === 'snow' || state.weather === 'petals' ? 0.011 : 0
  const rainGain = isRain ? 0.036 : 0
  const crickets = state.timeOfDay === 'night' && !isRain && state.weather !== 'snow' && (isMeadow || isSand)
  return { breezeHz, breezeGain, rainGain, crickets }
}

/**
 * Lightweight terrain + weather + four-season environment bed (meadow breeze,
 * desert air, gentle rain patter, sparse night crickets). Routed through the
 * shared `environment` audio bus and completely silent when muted/hidden/idle.
 */
export function createAtmosphereSoundscape() {
  let noise: AudioBuffer | undefined
  let breezeFilter: BiquadFilterNode | undefined
  let breezeGainNode: GainNode | undefined
  let rainFilter: BiquadFilterNode | undefined
  let rainGainNode: GainNode | undefined
  let cricketTimer: ReturnType<typeof setInterval> | undefined
  let currentProfile = { breezeHz: 480, breezeGain: 0, rainGain: 0, crickets: false }
  const sources = new Set<AudioScheduledSourceNode>()

  function stop() {
    if (cricketTimer !== undefined) {
      clearInterval(cricketTimer)
      cricketTimer = undefined
    }
    for (const source of sources) {
      try { source.stop() } catch { /* already stopped */ }
      source.disconnect()
    }
    sources.clear()
    breezeFilter = breezeGainNode = rainFilter = rainGainNode = undefined
  }

  function playCricketChirp(ctx: BaseAudioContext, bus: GainNode) {
    if (ctx.state !== 'running') return
    const now = ctx.currentTime
    const baseHz = 3650 + Math.random() * 520
    const pulses = 2 + Math.floor(Math.random() * 2)
    for (let i = 0; i < pulses; i += 1) {
      const t = now + i * 0.068
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(baseHz, t)
      osc.frequency.exponentialRampToValueAtTime(baseHz * 0.96, t + 0.042)
      g.gain.setValueAtTime(0.0001, t)
      g.gain.linearRampToValueAtTime(0.009, t + 0.008)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.046)
      osc.connect(g).connect(bus)
      osc.start(t)
      osc.stop(t + 0.05)
    }
  }

  function update(state: AtmosphereAudioState) {
    currentProfile = resolveAtmosphereAudioProfile(state)
    const active = currentProfile.breezeGain > 0 || currentProfile.rainGain > 0 || currentProfile.crickets
    if (!active) {
      stop()
      return
    }
    const output = soundOutput()
    if (!output) return
    const ctx = output.context
    const now = ctx.currentTime
    const env = channel('environment', output)
    if (!noise) {
      noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate)
      const data = noise.getChannelData(0)
      for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1
    }
    if (!breezeFilter || !breezeGainNode) {
      const src = ctx.createBufferSource()
      src.buffer = noise
      src.loop = true
      breezeFilter = ctx.createBiquadFilter()
      breezeFilter.type = 'lowpass'
      breezeFilter.frequency.value = currentProfile.breezeHz
      breezeGainNode = ctx.createGain()
      breezeGainNode.gain.value = 0.0001
      src.connect(breezeFilter).connect(breezeGainNode).connect(env)
      sources.add(src)
      src.start()
    }
    if (!rainFilter || !rainGainNode) {
      const src = ctx.createBufferSource()
      src.buffer = noise
      src.loop = true
      rainFilter = ctx.createBiquadFilter()
      rainFilter.type = 'bandpass'
      rainFilter.frequency.value = 1480
      rainFilter.Q.value = 0.65
      rainGainNode = ctx.createGain()
      rainGainNode.gain.value = 0.0001
      src.connect(rainFilter).connect(rainGainNode).connect(env)
      sources.add(src)
      src.start(0, 1.1)
    }
    breezeFilter.frequency.setTargetAtTime(currentProfile.breezeHz, now, 0.45)
    breezeGainNode.gain.setTargetAtTime(Math.max(0.0001, currentProfile.breezeGain), now, 0.55)
    rainGainNode.gain.setTargetAtTime(Math.max(0.0001, currentProfile.rainGain), now, 0.45)

    if (currentProfile.crickets && cricketTimer === undefined) {
      cricketTimer = setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) return
        if (currentProfile.crickets && Math.random() < 0.55) {
          playCricketChirp(ctx, env)
        }
      }, 2600)
    } else if (!currentProfile.crickets && cricketTimer !== undefined) {
      clearInterval(cricketTimer)
      cricketTimer = undefined
    }
  }

  return { update, stop }
}

const regions = {
  temple: [370, .028, 523], forest: [1050, .034, 1480],
  cave: [180, .053, 392], fire: [270, .09, 0], wind: [590, .036, 0],
}
export function regionFor(ids: string[], quenched: boolean) {
  const areas = ids.join(' ')
  if (!quenched && /fire-front|flaming-mountain/.test(areas)) return 'fire'
  if (/temple|shrine|chapel/.test(areas)) return 'temple'
  if (/pine|grove|forest|huaguo/.test(areas)) return 'forest'
  if (/cave|dungeon|banana-inner|moyun|bowl-cell/.test(areas)) return 'cave'
  return 'wind'
}
export const storyNodes = {
  fan: 'xy-m8-blow-1', gift: 'xy-m9-act-4', quench: 'xy-m12-hide-fire',
  exile: 'xy-m6-exile-truce', depart: 'xy-m1-act-1',
}
type Cue = keyof typeof storyNodes
const cues = Object.keys(storyNodes) as Cue[]
export function storyCounts(world: Pick<WorldState, 'scenarios'>) {
  const counts = { fan: 0, gift: 0, quench: 0, exile: 0, depart: 0 }
  for (const s of world.scenarios) {
    if (!s.graphState) continue
    for (const key of cues) counts[key] += s.graphState.nodeRunCounts[storyNodes[key]] ?? 0
  }
  return counts
}

export function changedCues(before: ReturnType<typeof storyCounts> | undefined, after: ReturnType<typeof storyCounts>) {
  return before ? cues.filter(key => after[key] > before[key]) : []
}

export function createSoundscape() {
  let last = -1, accent = 0, region = ''
  let counts: ReturnType<typeof storyCounts> | undefined
  let noise: AudioBuffer | undefined
  let wind: BiquadFilterNode | undefined, level: GainNode | undefined
  const sources = new Set<AudioScheduledSourceNode>()
  function track(source: AudioScheduledSourceNode) {
    sources.add(source)
    source.onended = () => { sources.delete(source); source.disconnect() }
  }
  function stop() {
    for (const source of sources) source.stop()
    sources.clear()
    wind = level = undefined
    region = ''
    last = -1
  }
  function update(world: WorldState, focus?: string) {
    const time = world.elapsedSeconds
    if (time === last) return
    if (time < last) stop()
    const before = counts, fresh = last < 0 || time - last > 1
    last = time
    counts = storyCounts(world)
    const output = soundOutput()
    if (!output) return
    const ctx = output.context
    const now = ctx.currentTime
    const env = channel('environment', output), story = channel('story', output)
    if (!noise) {
      noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate)
      const data = noise.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    }
    if (!wind || !level) {
      const source = ctx.createBufferSource()
      source.buffer = noise
      source.loop = true
      wind = ctx.createBiquadFilter()
      wind.type = 'lowpass'
      level = ctx.createGain()
      level.gain.value = 0
      source.connect(wind).connect(level).connect(env)
      track(source)
      source.start()
    }
    function note(bus: GainNode, hz: number, duration: number, delay: number, gain: number, end = hz) {
      const osc = ctx.createOscillator(), g = ctx.createGain(), t = now + delay
      osc.frequency.setValueAtTime(hz, t)
      osc.frequency.exponentialRampToValueAtTime(end, t + duration)
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(gain, t + .015)
      g.gain.exponentialRampToValueAtTime(.0001, t + duration)
      osc.connect(g).connect(bus)
      track(osc)
      osc.start(t)
      osc.stop(t + duration)
    }
    const actor = (focus && world.entities.find(a => a.id === focus))
      || world.entities.find(a => a.autonomy.decisionKey === 'xy-wukong')
      || world.entities.find(a => a.health > 0 && a.areaIds?.length)
    const area = regionFor(actor?.areaIds ?? [], Boolean(counts.quench))
    const [hz, gain, bell] = regions[area]
    if (region !== area) {
      region = area
      wind.frequency.setTargetAtTime(hz, now, .65)
      level.gain.setTargetAtTime(gain, now, .65)
      accent = time + 1
    }
    if (time >= accent) {
      accent = time + 6 + Math.random() * 7
      if (area === 'forest') {
        note(env, bell, .19, 0, .032, 2040)
        note(env, 1790, .18, .23, .024, 1240)
      } else if (bell) {
        note(env, bell, 2.4, 0, .045)
        note(env, bell * 2.01, 1.1, 0, .018)
      }
    }
    if (fresh) return
    for (const cue of changedCues(before, counts)) {
      if (cue === 'fan' || cue === 'quench') {
        const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), g = ctx.createGain()
        src.buffer = noise
        filter.type = 'bandpass'
        filter.frequency.setValueAtTime(cue === 'fan' ? 280 : 2000, now)
        filter.frequency.exponentialRampToValueAtTime(cue === 'fan' ? 1600 : 240, now + .7)
        g.gain.setValueAtTime(0, now)
        g.gain.linearRampToValueAtTime(.42, now + .23)
        g.gain.exponentialRampToValueAtTime(.0001, now + 2.4)
        src.connect(filter).connect(g).connect(story)
        track(src)
        src.start(now, 0, 2.4)
        if (cue === 'fan') continue
      }
      const notes = cue === 'exile' ? [392, 330, 220] : cue === 'gift' ? [660, 880] : [392, 494, 587]
      notes.forEach((freq, j) => note(story, freq, .85, j * .14, .085))
    }
  }
  return { update, stop }
}
