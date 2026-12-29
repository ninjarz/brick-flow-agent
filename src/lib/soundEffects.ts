import { channel, muteMix, type Channel } from './audioMix'
/**
 * Hybrid Web Audio engine for tactile LEGO & medieval siege SFX.
 * - Prefers decoded AudioBuffer samples from `public/sfx/` (listed in `public/sfx/manifest.json`)
 *   with random non-repeating variant selection and subtle playbackRate jitter.
 * - Seamlessly falls back to a warm procedural synthesizer for any category without samples.
 * - Zero 404 console spam; safely no-ops in headless / non-AudioContext environments.
 */

let audioCtx: AudioContext | null = null
let masterBus: AudioNode | null = null
let muted = false
let unlockListenersAttached = false

export type SfxCategory =
  | 'brick-place'
  | 'brick-break'
  | 'catapult'
  | 'explosion'
  | 'arrow'
  | 'spell'
  | 'sword'
  | 'heal'
  | 'shield'

const lastDirectCategoryPlay = new Map<SfxCategory, number>()
let activeSpatialVoices = 0
const maxSpatialSampleVoices = 3
let lastBattleBedPulseMs = -Infinity

let battleBedGain: GainNode | null = null
let battleBedFadeTimer: ReturnType<typeof setTimeout> | null = null

const ensureBattleAmbienceBed = (ctx: AudioContext): GainNode => {
  if (battleBedGain) return battleBedGain
  // Warm 2.4s seamless looping low-frequency pink-noise murmur for dense RTS clashes.
  const duration = 2.4
  const length = Math.max(1, Math.floor(ctx.sampleRate * duration))
  const buf = ctx.createBuffer(1, length, ctx.sampleRate)
  const data = buf.getChannelData(0)
  let b0 = 0; let b1 = 0; let b2 = 0
  for (let i = 0; i < length; i += 1) {
    const w = Math.random() * 2 - 1
    b0 = 0.997 * b0 + w * 0.029
    b1 = 0.985 * b1 + w * 0.032
    b2 = 0.95 * b2 + w * 0.048
    data[i] = (b0 + b1 + b2) * 0.45
  }
  // Crossfade loop ends cleanly
  const fade = Math.min(2048, Math.floor(length * 0.1))
  for (let i = 0; i < fade; i += 1) {
    const t = i / fade
    data[i] = data[i] * t + data[length - fade + i] * (1 - t)
  }

  const src = ctx.createBufferSource()
  src.buffer = buf
  src.loop = true

  const filter = ctx.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.value = 230
  filter.Q.value = 0.7

  const gain = ctx.createGain()
  gain.gain.value = 0.0001

  src.connect(filter)
  filter.connect(gain)
  gain.connect(getMasterOutput(ctx))
  src.start()
  battleBedGain = gain
  return gain
}

const pulseBattleAmbienceBed = (ctx: AudioContext, intensity: number) => {
  const bed = ensureBattleAmbienceBed(ctx)
  const target = 0.0001 + intensity * 0.023
  const t = ctx.currentTime
  bed.gain.cancelScheduledValues(t)
  bed.gain.setTargetAtTime(target, t, 0.35)
  if (battleBedFadeTimer) clearTimeout(battleBedFadeTimer)
  battleBedFadeTimer = setTimeout(() => {
    if (!battleBedGain || !audioCtx) return
    const nowT = audioCtx.currentTime
    battleBedGain.gain.cancelScheduledValues(nowT)
    battleBedGain.gain.setTargetAtTime(0.0001, nowT, 0.55)
  }, 900)
}

type SfxSampleBank = {
  buffers: AudioBuffer[]
  lastIndex: number
}
const sampleBanks = new Map<SfxCategory, SfxSampleBank>()
let sampleLoadStarted = false

const createCourtyardImpulse = (ctx: AudioContext): AudioBuffer => {
  const duration = 0.34
  const length = Math.max(1, Math.floor(ctx.sampleRate * duration))
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate)
  for (let ch = 0; ch < 2; ch += 1) {
    const data = impulse.getChannelData(ch)
    for (let i = 0; i < length; i += 1) {
      const decay = Math.pow(1 - i / length, 2.8)
      data[i] = (Math.random() * 2 - 1) * decay * 0.45
    }
  }
  return impulse
}

const getMasterOutput = (ctx: AudioContext, group: Channel = 'combat') => channel(group, masterInput(ctx))
export const soundOutput = () => {
  const ctx = getAudioContext()
  return ctx ? masterInput(ctx) : undefined
}
const masterInput = (ctx: AudioContext): AudioNode => {
  if (masterBus) return masterBus
  // Warm low-pass + subtle courtyard reverb + soft limiter prevents harsh highs & clipping.
  const warmth = ctx.createBiquadFilter()
  warmth.type = 'lowpass'
  warmth.frequency.value = 2400
  warmth.Q.value = 0.5

  const dryGain = ctx.createGain()
  dryGain.gain.value = 0.86

  const wetGain = ctx.createGain()
  wetGain.gain.value = 0.18

  const reverb = ctx.createConvolver()
  reverb.buffer = createCourtyardImpulse(ctx)

  const limiter = ctx.createDynamicsCompressor()
  limiter.threshold.value = -20
  limiter.knee.value = 18
  limiter.ratio.value = 6
  limiter.attack.value = 0.005
  limiter.release.value = 0.14

  const masterGain = ctx.createGain()
  masterGain.gain.value = 0.6

  warmth.connect(dryGain)
  warmth.connect(reverb)
  reverb.connect(wetGain)
  dryGain.connect(limiter)
  wetGain.connect(limiter)
  limiter.connect(masterGain)
  masterGain.connect(channel('master', ctx.destination))
  masterBus = warmth
  return masterBus
}

const getSfxBaseUrl = () => {
  const base = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/'
  return `${base.endsWith('/') ? base : `${base}/`}sfx/`
}

const loadSampleBank = (ctx: AudioContext) => {
  if (sampleLoadStarted || typeof fetch !== 'function') return
  sampleLoadStarted = true
  const baseUrl = getSfxBaseUrl()
  void fetch(`${baseUrl}manifest.json`)
    .then((res) => (res.ok ? res.json() : null))
    .then(async (manifest: Partial<Record<SfxCategory, string[]>> | null) => {
      if (!manifest || typeof manifest !== 'object') return
      const entries = Object.entries(manifest) as [SfxCategory, string[]][]
      await Promise.all(entries.map(async ([category, files]) => {
        if (!Array.isArray(files) || files.length === 0) return
        const decoded: AudioBuffer[] = []
        for (const file of files) {
          if (typeof file !== 'string' || !file) continue
          try {
            const resp = await fetch(`${baseUrl}${encodeURIComponent(file)}`)
            if (!resp.ok) continue
            const raw = await resp.arrayBuffer()
            const buf = await ctx.decodeAudioData(raw.slice(0))
            decoded.push(buf)
          } catch {
            // Keep graceful fallback if any individual sample fails to decode.
          }
        }
        if (decoded.length > 0) {
          sampleBanks.set(category, { buffers: decoded, lastIndex: -1 })
        }
      }))
    })
    .catch(() => { /* Graceful fallback to procedural synth when no manifest is served. */ })
}

function spatialOutput(ctx: AudioContext, pan: number) {
  const output = getMasterOutput(ctx)
  if (!pan) return output
  const panner = ctx.createStereoPanner()
  panner.pan.value = pan
  panner.connect(output)
  return panner
}

const playSampleIfAvailable = (
  ctx: AudioContext,
  category: SfxCategory,
  gainScale: number,
  baseVolume = 0.65,
  pitchSpread = 0.07,
  pan = 0,
): boolean => {
  const bank = sampleBanks.get(category)
  if (!bank || bank.buffers.length === 0) return false
  const isPlayerDirect = gainScale >= 0.99
  const voiceLimit = category === 'explosion' ? maxSpatialSampleVoices : maxSpatialSampleVoices - 1
  if (!isPlayerDirect && activeSpatialVoices >= voiceLimit) return true
  let index = Math.floor(Math.random() * bank.buffers.length)
  if (bank.buffers.length > 1 && index === bank.lastIndex) {
    index = (index + 1 + Math.floor(Math.random() * (bank.buffers.length - 1))) % bank.buffers.length
  }
  bank.lastIndex = index
  const source = ctx.createBufferSource()
  source.buffer = bank.buffers[index]
  source.playbackRate.value = jitterPitch(pitchSpread)

  const gain = ctx.createGain()
  gain.gain.value = Math.min(1, Math.max(0.01, baseVolume * gainScale))

  if (!isPlayerDirect) {
    // Distance-based air absorption: faraway hits sound warmer/darker instead of bright/fatiguing
    const distanceNorm = Math.min(1, Math.max(0, gainScale / 0.48))
    const airFilter = ctx.createBiquadFilter()
    airFilter.type = 'lowpass'
    airFilter.frequency.value = 620 + distanceNorm * 1550
    airFilter.Q.value = 0.5
    source.connect(airFilter)
    airFilter.connect(gain)
    activeSpatialVoices += 1
    source.onended = () => { activeSpatialVoices = Math.max(0, activeSpatialVoices - 1) }
  } else {
    source.connect(gain)
  }

  gain.connect(spatialOutput(ctx, pan))
  // Micro-stagger spatial attacks by 0-35ms so same-frame triggers never phase-lock into a sharp spike
  const stagger = isPlayerDirect ? 0 : Math.random() * 0.035
  source.start(ctx.currentTime + stagger)
  return true
}

const createAudioContext = (): AudioContext | null => {
  if (typeof window === 'undefined') return null
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  if (!audioCtx) {
    try { audioCtx = new Ctor() } catch { return null }
  }
  return audioCtx
}

const ensureAudioUnlockListeners = () => {
  if (unlockListenersAttached || typeof window === 'undefined') return
  unlockListenersAttached = true
  const unlock = () => {
    const ctx = createAudioContext()
    if (!ctx) return
    if (ctx.state === 'suspended') {
      void ctx.resume().then(() => {
        if (ctx.state === 'running') {
          loadSampleBank(ctx)
          window.removeEventListener('pointerdown', unlock, true)
          window.removeEventListener('keydown', unlock, true)
          unlockListenersAttached = false
        }
      }).catch(() => undefined)
    } else if (ctx.state === 'running') {
      loadSampleBank(ctx)
      window.removeEventListener('pointerdown', unlock, true)
      window.removeEventListener('keydown', unlock, true)
      unlockListenersAttached = false
    }
  }
  window.addEventListener('pointerdown', unlock, { capture: true, passive: true })
  window.addEventListener('keydown', unlock, { capture: true, passive: true })
}

ensureAudioUnlockListeners()

// Spatial voices are selected together by the battle mixer. Direct cues have
// their own debounce, so a nearby autonomous event cannot swallow player feedback.
const allowDirectSound = (category: SfxCategory, gainScale: number) => {
  if (gainScale < 0.99) return true
  const now = performance.now()
  if (now - (lastDirectCategoryPlay.get(category) ?? -Infinity) < 25) return false
  lastDirectCategoryPlay.set(category, now)
  return true
}

export const updateBattleAmbience = (density: number) => {
  if (muted || density < .15 || audioCtx?.state !== 'running') return
  const now = performance.now()
  if (now - lastBattleBedPulseMs < 200) return
  lastBattleBedPulseMs = now
  pulseBattleAmbienceBed(audioCtx, density)
}

const jitterPitch = (spread = 0.08) => 1 + (Math.random() * 2 - 1) * spread

export const isSoundMuted = () => muted
export const setSoundMuted = (next: boolean) => {
  muted = next
  muteMix(next)
  if (next) for (const stop of activeTones) stop()
  if (next && battleBedGain && audioCtx) {
    const t = audioCtx.currentTime
    battleBedGain.gain.cancelScheduledValues(t)
    battleBedGain.gain.setTargetAtTime(0.0001, t, 0.08)
  }
}

const getAudioContext = (): AudioContext | null => {
  if (muted || typeof window === 'undefined') return null
  const ctx = createAudioContext()
  if (!ctx) return null
  if (ctx.state === 'suspended') {
    ensureAudioUnlockListeners()
    void ctx.resume().catch(() => undefined)
    // Avoid scheduling queued sounds while suspended so they don't all burst at once later.
    return null
  }
  loadSampleBank(ctx)
  return ctx
}

const playNoiseBurst = (
  ctx: AudioContext,
  duration: number,
  volume: number,
  filterFreq: number,
  filterType: BiquadFilterType = 'bandpass',
  startDelay = 0,
  group: Channel = 'combat',
) => {
  const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration))
  const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < sampleCount; i++) data[i] = Math.random() * 2 - 1

  const source = ctx.createBufferSource()
  source.buffer = buffer

  const filter = ctx.createBiquadFilter()
  filter.type = filterType
  filter.frequency.value = filterFreq

  const gain = ctx.createGain()
  const t0 = ctx.currentTime + startDelay
  gain.gain.setValueAtTime(volume, t0)
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration)

  source.connect(filter)
  filter.connect(gain)
  gain.connect(getMasterOutput(ctx, group))
  source.start(t0)
  source.stop(t0 + duration + 0.01)
}

export const brickSnapPitchScale = (studArea = 4) => {
  const safeArea = Number.isFinite(studArea) && studArea > 0 ? studArea : 4
  return Math.max(0.72, Math.min(1.24, 1.24 - Math.log2(safeArea) * 0.11))
}

let lastPlaceComboMs = -Infinity
let placeComboStep = 0
const PENTATONIC_RATIOS = [1, 1.125, 1.25, 1.5, 1.667, 2.0, 2.25]

/** Crisp plastic LEGO brick snap/click, pitch-scaled by brick footprint area with gentle pentatonic combo warmth. */
export const playBrickPlaceSound = (studArea = 4) => {
  const ctx = getAudioContext()
  if (!ctx) return
  const nowMs = performance.now()
  if (nowMs - lastPlaceComboMs < 1650) {
    placeComboStep = Math.min(PENTATONIC_RATIOS.length - 1, placeComboStep + 1)
  } else {
    placeComboStep = 0
  }
  lastPlaceComboMs = nowMs
  const comboRatio = PENTATONIC_RATIOS[placeComboStep]
  const scale = brickSnapPitchScale(studArea)
  if (!playSampleIfAvailable(ctx, 'brick-place', scale * (0.98 + placeComboStep * 0.015), 0.72, 0.05)) {
    const t0 = ctx.currentTime
    const jitter = 0.97 + Math.random() * 0.06
    const startHz = 740 * scale * jitter
    const endHz = 330 * scale * jitter
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(startHz, t0)
    osc.frequency.exponentialRampToValueAtTime(endHz, t0 + 0.045)
    gain.gain.setValueAtTime(0.14, t0)
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.052)
    osc.connect(gain)
    gain.connect(channel('master', ctx.destination))
    osc.start(t0)
    osc.stop(t0 + 0.058)
    playNoiseBurst(ctx, 0.024, 0.075, 2200 * scale, 'highpass')
  }
  // Delicate wooden-marimba pentatonic overtone on continuous building streaks
  if (placeComboStep >= 1 && ctx.state === 'running') {
    const t = ctx.currentTime + 0.01
    const chime = ctx.createOscillator()
    const cGain = ctx.createGain()
    chime.type = 'sine'
    chime.frequency.setValueAtTime(440 * comboRatio, t)
    cGain.gain.setValueAtTime(0.0001, t)
    cGain.gain.linearRampToValueAtTime(0.022, t + 0.008)
    cGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14)
    chime.connect(cGain).connect(channel('master', ctx.destination))
    chime.start(t)
    chime.stop(t + 0.15)
  }
}

/** Soft upward-then-fading pull/whoosh for removing bricks in the editor (distinct from crisp place click). */
export const playBrickRemoveSound = () => {
  const ctx = getAudioContext()
  if (!ctx) return
  const t0 = ctx.currentTime
  // Gentle downward pitch glide + airy sweep so removal feels like lifting away, never snapping down.
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(340, t0)
  osc.frequency.exponentialRampToValueAtTime(145, t0 + 0.085)
  gain.gain.setValueAtTime(0.0001, t0)
  gain.gain.linearRampToValueAtTime(0.085, t0 + 0.012)
  gain.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.095)
  osc.connect(gain)
  gain.connect(channel('master', ctx.destination))
  osc.start(t0)
  osc.stop(t0 + 0.1)

  const noiseLen = Math.max(1, Math.floor(ctx.sampleRate * 0.11))
  const buffer = ctx.createBuffer(1, noiseLen, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < noiseLen; i += 1) {
    const env = Math.sin((i / noiseLen) * Math.PI)
    data[i] = (Math.random() * 2 - 1) * env
  }
  const src = ctx.createBufferSource()
  src.buffer = buffer
  const filter = ctx.createBiquadFilter()
  filter.type = 'bandpass'
  filter.Q.value = 1.1
  filter.frequency.setValueAtTime(1600, t0)
  filter.frequency.exponentialRampToValueAtTime(480, t0 + 0.1)
  const noiseGain = ctx.createGain()
  noiseGain.gain.setValueAtTime(0.055, t0)
  noiseGain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.11)
  src.connect(filter)
  filter.connect(noiseGain)
  noiseGain.connect(channel('master', ctx.destination))
  src.start(t0)
  src.stop(t0 + 0.115)
}

/** Subtle two-note chime for editor undo (descending) and redo (ascending). */
export const playBrickUndoSound = (direction: 'undo' | 'redo') => {
  const ctx = getAudioContext()
  if (!ctx) return
  const t0 = ctx.currentTime
  const notes = direction === 'undo' ? [520, 390] : [410, 550]
  notes.forEach((hz, idx) => {
    const t = t0 + idx * 0.045
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(hz, t)
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.linearRampToValueAtTime(0.055, t + 0.008)
    gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.065)
    osc.connect(gain)
    gain.connect(channel('master', ctx.destination))
    osc.start(t)
    osc.stop(t + 0.07)
  })
}

/** Subtle plastic detent tick when rotating a brick. */
export const playBrickRotateSound = () => {
  const ctx = getAudioContext()
  if (!ctx) return
  const t0 = ctx.currentTime
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(980, t0)
  osc.frequency.exponentialRampToValueAtTime(640, t0 + 0.024)
  gain.gain.setValueAtTime(0.06, t0)
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.028)
  osc.connect(gain)
  gain.connect(channel('master', ctx.destination))
  osc.start(t0)
  osc.stop(t0 + 0.032)
}

/** Short 3-click tactile cascade when applying a renovation or architecture assembly. */
export const playBrickAssembleChord = () => {
  const ctx = getAudioContext()
  if (!ctx) return
  const t0 = ctx.currentTime
  for (const [offset, hz] of [[0, 520], [0.055, 660], [0.11, 820]] as const) {
    const t = t0 + offset
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(hz, t)
    osc.frequency.exponentialRampToValueAtTime(hz * 0.56, t + 0.05)
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.linearRampToValueAtTime(0.11, t + 0.008)
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.06)
    osc.connect(gain)
    gain.connect(channel('master', ctx.destination))
    osc.start(t)
    osc.stop(t + 0.065)
  }
}

/** Short crunchy brick pop when breaking/deleting. */
export const playBrickBreakSound = () => {
  const ctx = getAudioContext()
  if (!ctx) return
  if (playSampleIfAvailable(ctx, 'brick-break', 1, 0.72, 0.07)) return
  playNoiseBurst(ctx, 0.07, 0.14, 1500, 'bandpass')
  const t0 = ctx.currentTime
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'square'
  osc.frequency.setValueAtTime(260, t0)
  osc.frequency.exponentialRampToValueAtTime(95, t0 + 0.07)
  gain.gain.setValueAtTime(0.08, t0)
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.075)
  osc.connect(gain)
  gain.connect(channel('master', ctx.destination))
  osc.start(t0)
  osc.stop(t0 + 0.08)
}

/** Light upward hop sound on Space jump. */
export const playJumpSound = () => {
  const ctx = getAudioContext()
  if (!ctx) return
  const t0 = ctx.currentTime
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(210, t0)
  osc.frequency.exponentialRampToValueAtTime(420, t0 + 0.09)
  gain.gain.setValueAtTime(0.09, t0)
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.1)
  osc.connect(gain)
  gain.connect(getMasterOutput(ctx, 'movement'))
  osc.start(t0)
  osc.stop(t0 + 0.11)
}

export type FootstepSurface = 'stone' | 'grass' | 'sand' | 'water'

/** Subtle rhythmic footstep tap for first/third-person walking, adapted to ground surface material. */
export const playFootstepSound = (surface: FootstepSurface | boolean = false) => {
  const kind: FootstepSurface = typeof surface === 'boolean' ? (surface ? 'stone' : 'grass') : surface
  if (kind === 'water') {
    playWaterStepSfx(0.72)
    return
  }
  const ctx = getAudioContext()
  if (!ctx) return
  if (kind === 'sand') {
    playNoiseBurst(ctx, 0.058, 0.036, 1680 + Math.random() * 260, 'bandpass', 0, 'movement')
  } else if (kind === 'grass') {
    playNoiseBurst(ctx, 0.046, 0.032, 920 + Math.random() * 220, 'bandpass', 0, 'movement')
  } else {
    playNoiseBurst(ctx, 0.03, 0.048, 1480 + Math.random() * 180, 'bandpass', 0, 'movement')
  }
  const t0 = ctx.currentTime
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'sine'
  const startHz = kind === 'stone' ? 195 : kind === 'sand' ? 105 : 122
  osc.frequency.setValueAtTime(startHz, t0)
  osc.frequency.exponentialRampToValueAtTime(kind === 'stone' ? 66 : 52, t0 + 0.035)
  gain.gain.setValueAtTime(kind === 'stone' ? 0.036 : 0.026, t0)
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.042)
  osc.connect(gain)
  gain.connect(getMasterOutput(ctx, 'movement'))
  osc.start(t0)
  osc.stop(t0 + 0.048)
}

/** Computes smooth distance attenuation factor in [0, 0.48] for spatial NPC combat SFX. */
export const getSpatialSoundGain = (distanceStuds: number, maxDistance = 135) => {
  if (distanceStuds >= maxDistance) return 0
  const distanceFactor = 1 / (1 + Math.max(0, distanceStuds) / 36)
  const edgeFade = Math.min(1, (maxDistance - distanceStuds) / 25)
  return distanceFactor * edgeFade * 0.48
}

/** Wooden catapult arm launch twang. */
export const playCatapultLaunchSound = (gainScale = 1, pan = 0) => {
  if (gainScale <= 0.01 || !allowDirectSound('catapult', gainScale)) return
  const ctx = getAudioContext()
  if (!ctx) return
  if (playSampleIfAvailable(ctx, 'catapult', gainScale, 0.72, 0.06, pan)) return
  const out = spatialOutput(ctx, pan)
  const pitch = jitterPitch(0.06)
  const t0 = ctx.currentTime
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'triangle'
  osc.frequency.setValueAtTime(128 * pitch, t0)
  osc.frequency.exponentialRampToValueAtTime(64 * pitch, t0 + 0.18)
  gain.gain.setValueAtTime(0.14 * gainScale, t0)
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.2)
  osc.connect(gain)
  gain.connect(out)
  osc.start(t0)
  osc.stop(t0 + 0.21)
  playNoiseBurst(ctx, 0.12, 0.08 * gainScale, 520 * pitch, 'bandpass')
}

/** Deep boulder impact boom + gentle brick clatter. */
export const playExplosionSound = (gainScale = 1, pan = 0) => {
  if (gainScale <= 0.01 || !allowDirectSound('explosion', gainScale)) return
  const ctx = getAudioContext()
  if (!ctx) return
  if (playSampleIfAvailable(ctx, 'explosion', gainScale, 0.85, 0.07, pan)) return
  const out = spatialOutput(ctx, pan)
  const pitch = jitterPitch(0.07)
  const t0 = ctx.currentTime
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(108 * pitch, t0)
  osc.frequency.exponentialRampToValueAtTime(30 * pitch, t0 + 0.34)
  gain.gain.setValueAtTime(0.28 * gainScale, t0)
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.36)
  osc.connect(gain)
  gain.connect(out)
  osc.start(t0)
  osc.stop(t0 + 0.38)
  playNoiseBurst(ctx, 0.26, 0.16 * gainScale, 360 * pitch, 'lowpass')
  playNoiseBurst(ctx, 0.055, 0.06 * gainScale, 1100 * pitch, 'bandpass', 0.08)
}

/** Soft bowstring release for archer. */
export const playArrowShotSound = (gainScale = 1, pan = 0) => {
  if (gainScale <= 0.01 || !allowDirectSound('arrow', gainScale)) return
  const ctx = getAudioContext()
  if (!ctx) return
  if (playSampleIfAvailable(ctx, 'arrow', gainScale, 0.62, 0.08, pan)) return
  const out = spatialOutput(ctx, pan)
  const pitch = jitterPitch(0.08)
  const t0 = ctx.currentTime
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'triangle'
  osc.frequency.setValueAtTime(280 * pitch, t0)
  osc.frequency.exponentialRampToValueAtTime(115 * pitch, t0 + 0.08)
  gain.gain.setValueAtTime(0.09 * gainScale, t0)
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.09)
  osc.connect(gain)
  gain.connect(out)
  osc.start(t0)
  osc.stop(t0 + 0.1)
  playNoiseBurst(ctx, 0.045, 0.055 * gainScale, 1350 * pitch, 'bandpass')
}

export const playSpellCastSound = (gainScale = 1, pan = 0) => {
  if (gainScale <= 0.01 || !allowDirectSound('spell', gainScale)) return
  const ctx = getAudioContext()
  if (!ctx) return
  if (playSampleIfAvailable(ctx, 'spell', gainScale, 0.68, 0.06, pan)) return
  const out = spatialOutput(ctx, pan)
  const pitch = jitterPitch(0.05)
  const start = ctx.currentTime
  const gain = ctx.createGain()
  gain.gain.setValueAtTime(.001, start)
  gain.gain.exponentialRampToValueAtTime(.042 * gainScale, start + .04)
  gain.gain.exponentialRampToValueAtTime(.001, start + .26)
  gain.connect(out)
  for (const base of [261.63, 392]) {
    const tone = ctx.createOscillator()
    tone.type = 'sine'
    tone.frequency.setValueAtTime(base * pitch, start)
    tone.frequency.exponentialRampToValueAtTime(base * 1.35 * pitch, start + .18)
    tone.connect(gain)
    tone.start(start)
    tone.stop(start + .27)
  }
}

// Brief low wooden knock, without the long rumble or priority of an explosion.
export const playHeavyContactSound = (gainScale = 1, pan = 0) => {
  if (gainScale <= .01 || !allowDirectSound('sword', gainScale)) return
  const ctx = getAudioContext()
  if (!ctx) return
  const pitch = jitterPitch(.05)
  playNoiseBurst(ctx, .095, .104 * gainScale, 640 * pitch, 'bandpass')
  const start = ctx.currentTime
  const tone = ctx.createOscillator()
  const envelope = ctx.createGain()
  tone.frequency.setValueAtTime(182 * pitch, start)
  tone.frequency.exponentialRampToValueAtTime(68 * pitch, start + .115)
  envelope.gain.setValueAtTime(.128 * gainScale, start)
  envelope.gain.exponentialRampToValueAtTime(.001, start + .188)
  tone.connect(envelope)
  envelope.connect(spatialOutput(ctx, pan))
  tone.start(start)
  tone.stop(start + .19)
}

/** Soft low-mid sword whoosh for knight. */
export const playSwordSwingSound = (gainScale = 1, pan = 0) => {
  if (gainScale <= 0.01 || !allowDirectSound('sword', gainScale)) return
  const ctx = getAudioContext()
  if (!ctx) return
  if (playSampleIfAvailable(ctx, 'sword', gainScale, 0.64, 0.08, pan)) return
  const out = spatialOutput(ctx, pan)
  const pitch = jitterPitch(0.08)
  playNoiseBurst(ctx, 0.09, 0.085 * gainScale, 1150 * pitch, 'bandpass')
  const t0 = ctx.currentTime
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(360 * pitch, t0)
  osc.frequency.exponentialRampToValueAtTime(140 * pitch, t0 + 0.09)
  gain.gain.setValueAtTime(0.065 * gainScale, t0)
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.1)
  osc.connect(gain)
  gain.connect(out)
  osc.start(t0)
  osc.stop(t0 + 0.11)
}

/** Gentle warm chime for priest repair & healing. */
export const playHealRepairSound = (gainScale = 1, pan = 0) => {
  if (gainScale <= 0.01 || !allowDirectSound('heal', gainScale)) return
  const ctx = getAudioContext()
  if (!ctx) return
  if (playSampleIfAvailable(ctx, 'heal', gainScale, 0.6, 0.04, pan)) return
  const out = spatialOutput(ctx, pan)
  const notes = [392, 493.88, 587.33]
  notes.forEach((freq, index) => {
    const t0 = ctx.currentTime + index * 0.055
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(freq, t0)
    gain.gain.setValueAtTime(0.055 * gainScale, t0)
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.24)
    osc.connect(gain)
    gain.connect(out)
    osc.start(t0)
    osc.stop(t0 + 0.26)
  })
}

/** Muted wooden/iron shield thud when blocking an incoming hit. */
export const playShieldBlockSound = (gainScale = 1, pan = 0) => {
  if (gainScale <= 0.01 || !allowDirectSound('shield', gainScale)) return
  const ctx = getAudioContext()
  if (!ctx) return
  if (playSampleIfAvailable(ctx, 'shield', gainScale, 0.66, 0.08, pan)) return
  const out = spatialOutput(ctx, pan)
  const pitch = jitterPitch(0.08)
  const t0 = ctx.currentTime
  const osc1 = ctx.createOscillator()
  const osc2 = ctx.createOscillator()
  const gain = ctx.createGain()
  osc1.type = 'triangle'
  osc2.type = 'sine'
  osc1.frequency.setValueAtTime(320 * pitch, t0)
  osc1.frequency.exponentialRampToValueAtTime(140 * pitch, t0 + 0.12)
  osc2.frequency.setValueAtTime(510 * pitch, t0)
  osc2.frequency.exponentialRampToValueAtTime(280 * pitch, t0 + 0.1)
  gain.gain.setValueAtTime(0.11 * gainScale, t0)
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.14)
  osc1.connect(gain)
  osc2.connect(gain)
  gain.connect(out)
  osc1.start(t0)
  osc2.start(t0)
  osc1.stop(t0 + 0.15)
  osc2.stop(t0 + 0.15)
  playNoiseBurst(ctx, 0.05, 0.06 * gainScale, 900 * pitch, 'bandpass')
}

/** Crisp tactical squad command ping chime (rally / advance / focus-fire). */
export const playTacticalPingSound = (isAttack = false) => {
  const ctx = getAudioContext()
  if (!ctx) return
  const notes = isAttack ? [740, 587.33] : [587.33, 880]
  notes.forEach((freq, idx) => {
    const t0 = ctx.currentTime + idx * 0.065
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(freq, t0)
    gain.gain.setValueAtTime(0.12, t0)
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.16)
    osc.connect(gain)
    gain.connect(channel('master', ctx.destination))
    osc.start(t0)
    osc.stop(t0 + 0.18)
  })
}

/** Crystalline shatter chime when a ward/shield breaks. */
export const playShieldBreakSound = (gainScale = 1, pan = 0) => {
  if (gainScale <= 0.01) return
  const ctx = getAudioContext()
  if (!ctx) return
  const out = spatialOutput(ctx, pan)
  const t0 = ctx.currentTime
  ;[1180, 860, 540].forEach((freq, i) => {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(freq, t0 + i * 0.03)
    osc.frequency.exponentialRampToValueAtTime(freq * 0.62, t0 + i * 0.03 + 0.14)
    gain.gain.setValueAtTime(0.1 * gainScale, t0 + i * 0.03)
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + i * 0.03 + 0.16)
    osc.connect(gain)
    gain.connect(out)
    osc.start(t0 + i * 0.03)
    osc.stop(t0 + i * 0.03 + 0.18)
  })
  playNoiseBurst(ctx, 0.09, 0.08 * gainScale, 2600, 'highpass')
}

/** Low ominous charge swell when a boss/elite starts a telegraphed skill. */
export const playTelegraphWarningSound = (gainScale = 1) => {
  if (gainScale <= 0.01) return
  const ctx = getAudioContext()
  if (!ctx) return
  const t0 = ctx.currentTime
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'sawtooth'
  osc.frequency.setValueAtTime(115, t0)
  osc.frequency.exponentialRampToValueAtTime(210, t0 + 0.36)
  gain.gain.setValueAtTime(0.001, t0)
  gain.gain.linearRampToValueAtTime(0.08 * gainScale, t0 + 0.12)
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.42)
  osc.connect(gain)
  gain.connect(channel('master', ctx.destination))
  osc.start(t0)
  osc.stop(t0 + 0.45)
}

/** Crisp double-chime when a telegraphed skill is interrupted. */
export const playInterruptSound = (gainScale = 1) => {
  if (gainScale <= 0.01) return
  const ctx = getAudioContext()
  if (!ctx) return
  const t0 = ctx.currentTime
  ;[660, 990].forEach((freq, i) => {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(freq, t0 + i * 0.055)
    gain.gain.setValueAtTime(0.11 * gainScale, t0 + i * 0.055)
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + i * 0.055 + 0.14)
    osc.connect(gain)
    gain.connect(channel('master', ctx.destination))
    osc.start(t0 + i * 0.055)
    osc.stop(t0 + i * 0.055 + 0.16)
  })
}

// Short, independently panned cues. Only one syllable is scheduled at a time.
const actorSounds = {
  step: [138, 76, .085, .19], click: [520, 175, .056, .14],
  land: [185, 50, .19, .36], jump: [145, 430, .125, .18],
  rush: [370, 95, .31, .13], arrive: [370, 860, .22, .12],
  staff: [320, 86, .158, .32], rake: [570, 138, .144, .22],
  blade: [1120, 620, .092, .15], pike: [750, 128, .078, .22],
  heavy: [140, 43, .23, .42],
  hit: [240, 52, .12, .36], crack: [930, 173, .09, .22],
  fall: [302, 64, .33, .23], voice: [1, .91, .136, .38],
} as const
let textureNoise: AudioBuffer | undefined
const activeTones = new Set<() => void>()
export function playActorTone(kind: keyof typeof actorSounds, level: number, pan: number, pitch: number, profile?: { vowel: number; wave: OscillatorType }) {
  if (level <= 0 || activeTones.size >= 12 || typeof document === 'undefined' || document.hidden) return
  const ctx = getAudioContext()
  if (!ctx) return
  const [from, to, duration, volume] = actorSounds[kind]
  const voice = kind === 'voice'
  const start = ctx.currentTime
  const end = start + duration
  const scale = pitch * (.92 + Math.random() * .16)
  const osc = ctx.createOscillator()
  const filter = ctx.createBiquadFilter()
  const env = ctx.createGain()
  const stereo = ctx.createStereoPanner()
  stereo.pan.value = pan
  osc.type = voice ? (profile?.wave ?? 'sawtooth') : 'triangle'
  osc.frequency.setValueAtTime(from * scale, start)
  osc.frequency.exponentialRampToValueAtTime(to * scale * (voice ? .92 + Math.random() * .32 : 1), end)
  const vowel = profile?.vowel ?? 750
  if (voice) {
    filter.frequency.setValueAtTime(vowel * (.8 + Math.random() * .4), start)
    filter.frequency.exponentialRampToValueAtTime(vowel * (.6 + Math.random() * .6), end)
  } else filter.frequency.value = 780 + 1420 * Math.min(1, level / .25)
  filter.Q.value = voice ? 5 : .5
  env.gain.setValueAtTime(0, start)
  env.gain.linearRampToValueAtTime(level * volume, start + (voice ? .024 : .004))
  env.gain.exponentialRampToValueAtTime(.0001, end)
  const movement = ['step', 'click', 'jump', 'land', 'rush', 'arrive'].includes(kind)
  const group = voice ? 'voice' : movement ? 'movement' : 'combat'
  osc.connect(filter).connect(env).connect(stereo).connect(getMasterOutput(ctx, group))
  // Short inharmonic overtones share the contact envelope and stereo position.
  if (kind === 'staff' || kind === 'rake' || kind === 'blade') {
    const partials = kind === 'rake' ? [786, 1031, 1420] : [kind === 'staff' ? 940 : 1580]
    partials.forEach((hz, index) => {
      const ring = ctx.createOscillator(), accent = ctx.createGain()
      ring.frequency.value = hz * scale
      accent.gain.value = .38
      ring.connect(accent).connect(filter)
      ring.start(start + index * .011)
      ring.stop(end)
    })
  }
  if (!voice && kind !== 'arrive' && kind !== 'jump') {
    if (!textureNoise) {
      textureNoise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * .4), ctx.sampleRate)
      const data = textureNoise.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    }
    const noise = ctx.createBufferSource()
    noise.buffer = textureNoise
    const band = ctx.createBiquadFilter()
    band.type = 'bandpass'
    band.frequency.value = kind === 'step' ? 640 : 1850
    if (kind === 'rush') band.frequency.exponentialRampToValueAtTime(380, end)
    noise.connect(band).connect(env)
    noise.start(start, Math.random() * .06, duration)
  }
  const stop = () => {
    env.gain.cancelScheduledValues(ctx.currentTime)
    env.gain.setTargetAtTime(0, ctx.currentTime, .006)
  }
  activeTones.add(stop)
  osc.onended = () => { activeTones.delete(stop); stereo.disconnect() }
  osc.start(start)
  osc.stop(end)
  return stop
}

let lastSandBrushMs = -Infinity
let lastWaterStepMs = -Infinity

/** Soft dry granular brush whisper when dragging across warm sand (`暖砂地`). */
export function playSandBrushSfx(speedNorm = 0.5) {
  if (muted || typeof document === 'undefined' || document.hidden) return
  const nowMs = performance.now()
  if (nowMs - lastSandBrushMs < 95) return
  lastSandBrushMs = nowMs
  const ctx = getAudioContext()
  if (!ctx || ctx.state !== 'running') return
  if (!textureNoise) {
    textureNoise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.4), ctx.sampleRate)
    const data = textureNoise.getChannelData(0)
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1
  }
  const t = ctx.currentTime
  const dur = 0.075 + Math.random() * 0.035
  const src = ctx.createBufferSource()
  src.buffer = textureNoise
  const band = ctx.createBiquadFilter()
  band.type = 'bandpass'
  const baseHz = 1380 + Math.min(1, Math.max(0, speedNorm)) * 520 + (Math.random() - 0.5) * 260
  band.frequency.setValueAtTime(baseHz, t)
  band.frequency.exponentialRampToValueAtTime(baseHz * 0.82, t + dur)
  band.Q.value = 1.65
  const gain = ctx.createGain()
  const peak = (0.011 + Math.min(1, Math.max(0, speedNorm)) * 0.014) * (0.85 + Math.random() * 0.3)
  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.linearRampToValueAtTime(peak, t + 0.016)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  src.connect(band).connect(gain).connect(getMasterOutput(ctx, 'environment'))
  src.start(t, Math.random() * 0.22, dur)
}

/** Gentle water splash / wading ripple plink when a character steps through shallow water tiles. */
export function playWaterStepSfx(intensity = 0.65) {
  if (muted || typeof document === 'undefined' || document.hidden) return
  const nowMs = performance.now()
  if (nowMs - lastWaterStepMs < 180) return
  lastWaterStepMs = nowMs
  const ctx = getAudioContext()
  if (!ctx || ctx.state !== 'running') return
  if (!textureNoise) {
    textureNoise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.4), ctx.sampleRate)
    const data = textureNoise.getChannelData(0)
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1
  }
  const t = ctx.currentTime
  const dur = 0.12
  const scale = Math.min(1, Math.max(0.2, intensity))
  // Soft watery swish
  const src = ctx.createBufferSource()
  src.buffer = textureNoise
  const band = ctx.createBiquadFilter()
  band.type = 'bandpass'
  band.frequency.setValueAtTime(860 + Math.random() * 220, t)
  band.frequency.exponentialRampToValueAtTime(1650, t + dur)
  band.Q.value = 2.1
  const nGain = ctx.createGain()
  nGain.gain.setValueAtTime(0.0001, t)
  nGain.gain.linearRampToValueAtTime(0.032 * scale, t + 0.018)
  nGain.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  src.connect(band).connect(nGain).connect(getMasterOutput(ctx, 'movement'))
  src.start(t, Math.random() * 0.18, dur)

  // Tiny water droplet bubble resonance
  const osc = ctx.createOscillator()
  const oGain = ctx.createGain()
  osc.type = 'sine'
  const startHz = 460 + Math.random() * 140
  osc.frequency.setValueAtTime(startHz, t)
  osc.frequency.exponentialRampToValueAtTime(startHz * 1.65, t + 0.075)
  oGain.gain.setValueAtTime(0.0001, t)
  oGain.gain.linearRampToValueAtTime(0.022 * scale, t + 0.012)
  oGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.085)
  osc.connect(oGain).connect(getMasterOutput(ctx, 'movement'))
  osc.start(t)
  osc.stop(t + 0.09)
}

let lastTempleBellMs = 0

/** Deep bronze temple bell resonance with woody mallet strike and shimmering overtones. */
export function playTempleBellSound() {
  if (muted) return
  const nowMs = performance.now()
  if (nowMs - lastTempleBellMs < 650) return
  lastTempleBellMs = nowMs
  const ctx = getAudioContext()
  if (!ctx || ctx.state !== 'running') return
  const t = ctx.currentTime
  const out = getMasterOutput(ctx, 'environment')
  // Bronze bell partials: deep fundamental + minor-third hum + octave + metallic shimmer
  const partials: Array<[number, number, number]> = [
    [146.8, 0.20, 3.6],
    [293.7, 0.11, 2.7],
    [352.0, 0.065, 2.1],
    [587.3, 0.045, 1.4],
    [840.0, 0.024, 0.75],
  ]
  for (const [freq, amp, decay] of partials) {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(freq, t)
    osc.frequency.exponentialRampToValueAtTime(freq * 0.996, t + decay)
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.linearRampToValueAtTime(amp, t + 0.012)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + decay)
    osc.connect(gain).connect(out)
    osc.start(t)
    osc.stop(t + decay + 0.04)
  }
  // Soft wooden beam thump at impact
  const thump = ctx.createOscillator()
  const tGain = ctx.createGain()
  thump.type = 'triangle'
  thump.frequency.setValueAtTime(118, t)
  thump.frequency.exponentialRampToValueAtTime(48, t + 0.09)
  tGain.gain.setValueAtTime(0.0001, t)
  tGain.gain.linearRampToValueAtTime(0.14, t + 0.006)
  tGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.11)
  thump.connect(tGain).connect(out)
  thump.start(t)
  thump.stop(t + 0.12)
}

/** Tactile lantern ignition shimmer or gentle breath puff when toggling a night lamp. */
export function playLanternToggleSound(lit: boolean) {
  if (muted) return
  const ctx = getAudioContext()
  if (!ctx || ctx.state !== 'running') return
  const t = ctx.currentTime
  const out = getMasterOutput(ctx, 'environment')
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(lit ? 520 : 390, t)
  osc.frequency.exponentialRampToValueAtTime(lit ? 880 : 180, t + 0.14)
  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.linearRampToValueAtTime(lit ? 0.055 : 0.038, t + 0.018)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16)
  osc.connect(gain).connect(out)
  osc.start(t)
  osc.stop(t + 0.18)
}
