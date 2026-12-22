export const defaults = { master: 100, voice: 100, movement: 85, combat: 85, environment: 55, story: 85 }
export type Channel = keyof typeof defaults
const key = 'brick-flow-agent:audio:v1'
export function readLevels(raw: string | null) {
  const result = { ...defaults }
  try {
    const data = JSON.parse(raw ?? '{}')
    for (const k of Object.keys(result) as Channel[]) {
      if (Number.isFinite(data?.[k])) result[k] = Math.max(0, Math.min(100, data[k]))
    }
  } catch { /* Ignore corrupt settings. */ }
  return result
}
export const levels = (() => {
  try { return readLevels(localStorage.getItem(key)) } catch { return { ...defaults } }
})()
const buses = new Map<Channel, GainNode>()
let muted = false
const volume = (k: Channel) => muted && k === 'master' ? 0 : levels[k] / 100
export function channel(k: Channel, output: AudioNode) {
  const current = buses.get(k)
  if (current) return current
  const node = output.context.createGain()
  node.gain.value = volume(k)
  node.connect(output)
  buses.set(k, node)
  return node
}
function refresh(k: Channel) {
  const node = buses.get(k)
  if (node) node.gain.setTargetAtTime(volume(k), node.context.currentTime, .015)
}
export function muteMix(value: boolean) {
  muted = value
  refresh('master')
}
export function setLevel(k: Channel, value: number) {
  if (!Number.isFinite(value)) return
  levels[k] = Math.min(100, Math.max(0, value))
  refresh(k)
  try { localStorage.setItem(key, JSON.stringify(levels)) } catch { /* Session only. */ }
}
