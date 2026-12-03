/**
 * Lightweight procedural Web Audio synthesizer for tactile LEGO & siege SFX.
 * Zero external audio assets; safely no-ops in headless / non-AudioContext environments.
 */

let audioCtx: AudioContext | null = null
let muted = false

export const isSoundMuted = () => muted
export const setSoundMuted = (next: boolean) => { muted = next }

const getAudioContext = (): AudioContext | null => {
  if (muted || typeof window === 'undefined') return null
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  if (!audioCtx) {
    try { audioCtx = new Ctor() } catch { return null }
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => undefined)
  }
  return audioCtx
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
  gain.connect(ctx.destination)
  source.start(t0)
  source.stop(t0 + duration + 0.01)
}

/** Crisp plastic LEGO brick snap/click. */
export const playBrickPlaceSound = () => {
  const ctx = getAudioContext()
  if (!ctx) return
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

/** Computes smooth distance attenuation factor in [0, 0.72] for spatial NPC combat SFX. */
export const getSpatialSoundGain = (distanceStuds: number, maxDistance = 42) => {
  if (distanceStuds >= maxDistance) return 0
  const norm = 1 - distanceStuds / maxDistance
  return Math.min(0.72, Math.max(0.06, norm * norm * 0.72))
}

/** Wooden catapult arm launch twang. */
export const playCatapultLaunchSound = (gainScale = 1) => {
  if (gainScale <= 0.01) return
  const ctx = getAudioContext()
  if (!ctx) return
  const t0 = ctx.currentTime
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'sawtooth'
  osc.frequency.setValueAtTime(140, t0)
  osc.frequency.exponentialRampToValueAtTime(72, t0 + 0.18)
  gain.gain.setValueAtTime(0.16 * gainScale, t0)
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.2)
  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(t0)
  osc.stop(t0 + 0.21)
  playNoiseBurst(ctx, 0.14, 0.12 * gainScale, 650, 'bandpass')
}

/** Deep boulder impact boom + scattering LEGO brick clatter. */
export const playExplosionSound = (gainScale = 1) => {
  if (gainScale <= 0.01) return
  const ctx = getAudioContext()
  if (!ctx) return
  const t0 = ctx.currentTime
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(125, t0)
  osc.frequency.exponentialRampToValueAtTime(34, t0 + 0.34)
  gain.gain.setValueAtTime(0.32 * gainScale, t0)
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.36)
  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(t0)
  osc.stop(t0 + 0.38)
  playNoiseBurst(ctx, 0.28, 0.22 * gainScale, 420, 'lowpass')
  // Secondary brick clatter clicks
  playNoiseBurst(ctx, 0.06, 0.1 * gainScale, 2200, 'bandpass', 0.08)
  playNoiseBurst(ctx, 0.06, 0.08 * gainScale, 1900, 'bandpass', 0.16)
}

/** Crisp bowstring release for archer. */
export const playArrowShotSound = (gainScale = 1) => {
  if (gainScale <= 0.01) return
  const ctx = getAudioContext()
  if (!ctx) return
  const t0 = ctx.currentTime
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'triangle'
  osc.frequency.setValueAtTime(520, t0)
  osc.frequency.exponentialRampToValueAtTime(180, t0 + 0.09)
  gain.gain.setValueAtTime(0.14 * gainScale, t0)
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.1)
  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(t0)
  osc.stop(t0 + 0.11)
  playNoiseBurst(ctx, 0.05, 0.09 * gainScale, 3200, 'highpass')
}

export const playSpellCastSound = (gainScale = 1) => {
  if (gainScale <= 0.01) return
  const ctx = getAudioContext()
  if (!ctx) return
  const start = ctx.currentTime
  const gain = ctx.createGain()
  gain.gain.setValueAtTime(.001, start)
  gain.gain.exponentialRampToValueAtTime(.055 * gainScale, start + .035)
  gain.gain.exponentialRampToValueAtTime(.001, start + .29)
  gain.connect(ctx.destination)
  for (const base of [392, 587.33]) {
    const tone = ctx.createOscillator()
    tone.type = 'sine'
    tone.frequency.setValueAtTime(base, start)
    tone.frequency.exponentialRampToValueAtTime(base * 1.5, start + .18)
    tone.connect(gain)
    tone.start(start)
    tone.stop(start + .3)
  }
}

/** Metallic sword slash for knight. */
export const playSwordSwingSound = (gainScale = 1) => {
  if (gainScale <= 0.01) return
  const ctx = getAudioContext()
  if (!ctx) return
  playNoiseBurst(ctx, 0.11, 0.16 * gainScale, 2600, 'bandpass')
  const t0 = ctx.currentTime
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(880, t0)
  osc.frequency.exponentialRampToValueAtTime(310, t0 + 0.1)
  gain.gain.setValueAtTime(0.09 * gainScale, t0)
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.11)
  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(t0)
  osc.stop(t0 + 0.12)
}

/** Warm harmonic restoration chime for priest repair & healing. */
export const playHealRepairSound = (gainScale = 1) => {
  if (gainScale <= 0.01) return
  const ctx = getAudioContext()
  if (!ctx) return
  const notes = [523.25, 659.25, 783.99]
  notes.forEach((freq, index) => {
    const t0 = ctx.currentTime + index * 0.055
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(freq, t0)
    gain.gain.setValueAtTime(0.11 * gainScale, t0)
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.28)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(t0)
    osc.stop(t0 + 0.3)
  })
}

/** Metallic shield clang when blocking an incoming hit. */
export const playShieldBlockSound = (gainScale = 1) => {
  if (gainScale <= 0.01) return
  const ctx = getAudioContext()
  if (!ctx) return
  const t0 = ctx.currentTime
  const osc1 = ctx.createOscillator()
  const osc2 = ctx.createOscillator()
  const gain = ctx.createGain()
  osc1.type = 'triangle'
  osc2.type = 'sine'
  osc1.frequency.setValueAtTime(620, t0)
  osc1.frequency.exponentialRampToValueAtTime(280, t0 + 0.16)
  osc2.frequency.setValueAtTime(1180, t0)
  osc2.frequency.exponentialRampToValueAtTime(740, t0 + 0.14)
  gain.gain.setValueAtTime(0.18 * gainScale, t0)
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.2)
  osc1.connect(gain)
  osc2.connect(gain)
  gain.connect(ctx.destination)
  osc1.start(t0)
  osc2.start(t0)
  osc1.stop(t0 + 0.21)
  osc2.stop(t0 + 0.21)
  playNoiseBurst(ctx, 0.06, 0.12 * gainScale, 1800, 'bandpass')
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
