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

const lastCategoryPlay = new Map<SfxCategory, { timeMs: number; gain: number }>()
let lastGlobalSpatialPlayMs = 0
let lastExplosionPlayMs = 0
let activeSpatialVoices = 0
const MAX_ACTIVE_SPATIAL_VOICES = 4
const recentBattleEventsMs: number[] = []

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
  if (muted) return
  const bed = ensureBattleAmbienceBed(ctx)
  const target = Math.min(0.055, Math.max(0.0001, intensity * 0.055))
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

const getMasterOutput = (ctx: AudioContext): AudioNode => {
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
  masterGain.connect(ctx.destination)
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

const playSampleIfAvailable = (
  ctx: AudioContext,
  category: SfxCategory,
  gainScale: number,
  baseVolume = 0.65,
  pitchSpread = 0.07,
): boolean => {
  const bank = sampleBanks.get(category)
  if (!bank || bank.buffers.length === 0) return false
  const isPlayerDirect = gainScale >= 0.99
  if (!isPlayerDirect && category !== 'explosion' && activeSpatialVoices >= MAX_ACTIVE_SPATIAL_VOICES) {
    return true // Respect RTS polyphony cap cleanly without falling back to synth
  }
  let index = Math.floor(Math.random() * bank.buffers.length)
  if (bank.buffers.length > 1 && index === bank.lastIndex) {
    index = (index + 1 + Math.floor(Math.random() * (bank.buffers.length - 1))) % bank.buffers.length
  }
  bank.lastIndex = index
  const source = ctx.createBufferSource()
  source.buffer = bank.buffers[index]
  source.playbackRate.value = jitterPitch(pitchSpread)

  // HDR-style ducking: minor spatial hits step aside briefly after a major catapult explosion
  const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now()
  const explosionDuck = !isPlayerDirect && category !== 'explosion' && category !== 'catapult' && nowMs - lastExplosionPlayMs < 650
    ? 0.58
    : 1
  const gain = ctx.createGain()
  gain.gain.value = Math.min(1, Math.max(0.01, baseVolume * gainScale * explosionDuck))

  if (!isPlayerDirect) {
    // Distance-based air absorption: faraway hits sound warmer/darker instead of bright/fatiguing
    const distanceNorm = Math.min(1, Math.max(0, gainScale / 0.48))
    const airFilter = ctx.createBiquadFilter()
    airFilter.type = 'lowpass'
    airFilter.frequency.value = 680 + distanceNorm * 1650
    airFilter.Q.value = 0.5
    source.connect(airFilter)
    airFilter.connect(gain)
    activeSpatialVoices += 1
    source.onended = () => { activeSpatialVoices = Math.max(0, activeSpatialVoices - 1) }
  } else {
    source.connect(gain)
  }

  gain.connect(getMasterOutput(ctx))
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

/**
 * RTS-grade concurrency & density governor:
 * - Tracks rolling battle density (1.2s window) and swells a soft low-frequency battle bed during large clashes.
 * - Dynamically widens spatial pacing from 120ms -> 230ms as unit density climbs so dense battles stay calm & readable.
 * - Direct first-person player sounds (gainScale >= 0.99) always play immediately.
 */
const allowCategorySound = (category: SfxCategory, minIntervalMs: number, gainScale: number): boolean => {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
  const isPlayerDirect = gainScale >= 0.99
  if (!isPlayerDirect) {
    recentBattleEventsMs.push(now)
    while (recentBattleEventsMs.length > 0 && now - recentBattleEventsMs[0] > 1200) {
      recentBattleEventsMs.shift()
    }
    const density = Math.min(1, Math.max(0, (recentBattleEventsMs.length - 3) / 14))
    if (density > 0.05 && audioCtx && audioCtx.state === 'running') {
      pulseBattleAmbienceBed(audioCtx, density * Math.min(1, gainScale / 0.35))
    }
    const dynamicGlobalGap = 120 + density * 110
    if (now - lastGlobalSpatialPlayMs < dynamicGlobalGap) {
      if (!(category === 'explosion' && now - lastGlobalSpatialPlayMs >= 65)) return false
    }
    if (category !== 'explosion' && activeSpatialVoices >= MAX_ACTIVE_SPATIAL_VOICES) return false
  }
  const prev = lastCategoryPlay.get(category)
  const effectiveInterval = isPlayerDirect ? Math.min(25, minIntervalMs) : minIntervalMs
  if (prev && now - prev.timeMs < effectiveInterval) return false
  lastCategoryPlay.set(category, { timeMs: now, gain: gainScale })
  if (!isPlayerDirect) lastGlobalSpatialPlayMs = now
  if (category === 'explosion') lastExplosionPlayMs = now
  return true
}

const jitterPitch = (spread = 0.08) => 1 + (Math.random() * 2 - 1) * spread

export const isSoundMuted = () => muted
export const setSoundMuted = (next: boolean) => {
  muted = next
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
  gain.connect(getMasterOutput(ctx))
  source.start(t0)
  source.stop(t0 + duration + 0.01)
}

/** Crisp plastic LEGO brick snap/click. */
export const playBrickPlaceSound = () => {
  const ctx = getAudioContext()
  if (!ctx) return
  if (playSampleIfAvailable(ctx, 'brick-place', 1, 0.72, 0.06)) return
  const t0 = ctx.currentTime
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'triangle'
  osc.frequency.setValueAtTime(720, t0)
  osc.frequency.exponentialRampToValueAtTime(340, t0 + 0.045)
  gain.gain.setValueAtTime(0.16, t0)
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.05)
  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(t0)
  osc.stop(t0 + 0.055)
  playNoiseBurst(ctx, 0.028, 0.09, 2400, 'highpass')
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
  gain.connect(ctx.destination)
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
  gain.connect(ctx.destination)
  osc.start(t0)
  osc.stop(t0 + 0.11)
}

/** Subtle rhythmic footstep tap for first-person walking/sprinting. */
export const playFootstepSound = (onBrick = false) => {
  const ctx = getAudioContext()
  if (!ctx) return
  playNoiseBurst(ctx, 0.032, onBrick ? 0.048 : 0.036, onBrick ? 1450 : 620, 'bandpass')
  const t0 = ctx.currentTime
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(onBrick ? 190 : 120, t0)
  osc.frequency.exponentialRampToValueAtTime(62, t0 + 0.035)
  gain.gain.setValueAtTime(0.035, t0)
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.04)
  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(t0)
  osc.stop(t0 + 0.045)
}

/** Computes smooth distance attenuation factor in [0, 0.48] for spatial NPC combat SFX. */
export const getSpatialSoundGain = (distanceStuds: number, maxDistance = 135) => {
  if (distanceStuds >= maxDistance) return 0
  const distanceFactor = 1 / (1 + Math.max(0, distanceStuds) / 36)
  const edgeFade = Math.min(1, (maxDistance - distanceStuds) / 25)
  return Math.min(0.48, Math.max(0.06, distanceFactor * edgeFade * 0.48))
}

/** Wooden catapult arm launch twang. */
export const playCatapultLaunchSound = (gainScale = 1) => {
  if (gainScale <= 0.01 || !allowCategorySound('catapult', 280, gainScale)) return
  const ctx = getAudioContext()
  if (!ctx) return
  if (playSampleIfAvailable(ctx, 'catapult', gainScale, 0.72, 0.06)) return
  const out = getMasterOutput(ctx)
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
export const playExplosionSound = (gainScale = 1) => {
  if (gainScale <= 0.01 || !allowCategorySound('explosion', 260, gainScale)) return
  const ctx = getAudioContext()
  if (!ctx) return
  if (playSampleIfAvailable(ctx, 'explosion', gainScale, 0.85, 0.07)) return
  const out = getMasterOutput(ctx)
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
export const playArrowShotSound = (gainScale = 1) => {
  if (gainScale <= 0.01 || !allowCategorySound('arrow', 180, gainScale)) return
  const ctx = getAudioContext()
  if (!ctx) return
  if (playSampleIfAvailable(ctx, 'arrow', gainScale, 0.62, 0.08)) return
  const out = getMasterOutput(ctx)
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

export const playSpellCastSound = (gainScale = 1) => {
  if (gainScale <= 0.01 || !allowCategorySound('spell', 240, gainScale)) return
  const ctx = getAudioContext()
  if (!ctx) return
  if (playSampleIfAvailable(ctx, 'spell', gainScale, 0.68, 0.06)) return
  const out = getMasterOutput(ctx)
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

/** Soft low-mid sword whoosh for knight. */
export const playSwordSwingSound = (gainScale = 1) => {
  if (gainScale <= 0.01 || !allowCategorySound('sword', 200, gainScale)) return
  const ctx = getAudioContext()
  if (!ctx) return
  if (playSampleIfAvailable(ctx, 'sword', gainScale, 0.64, 0.08)) return
  const out = getMasterOutput(ctx)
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
export const playHealRepairSound = (gainScale = 1) => {
  if (gainScale <= 0.01 || !allowCategorySound('heal', 320, gainScale)) return
  const ctx = getAudioContext()
  if (!ctx) return
  if (playSampleIfAvailable(ctx, 'heal', gainScale, 0.6, 0.04)) return
  const out = getMasterOutput(ctx)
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
export const playShieldBlockSound = (gainScale = 1) => {
  if (gainScale <= 0.01 || !allowCategorySound('shield', 240, gainScale)) return
  const ctx = getAudioContext()
  if (!ctx) return
  if (playSampleIfAvailable(ctx, 'shield', gainScale, 0.66, 0.08)) return
  const out = getMasterOutput(ctx)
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
    gain.connect(ctx.destination)
    osc.start(t0)
    osc.stop(t0 + 0.18)
  })
}
