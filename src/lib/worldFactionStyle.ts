export type WorldFactionPalette = {
  nameplate: string
  groundRing?: string
  catapultHull: string
  printAccent: string
  archerTunic: string
  knightTunic: string
  cape: string
}

const RED_PALETTE: WorldFactionPalette = {
  nameplate: '#b91c1c',
  groundRing: '#dc2626',
  catapultHull: '#b91c1c',
  printAccent: '#b52b24',
  archerTunic: '#7f1d1d',
  knightTunic: '#991b1b',
  cape: '#dc2626',
}

const BLUE_PALETTE: WorldFactionPalette = {
  nameplate: '#1d4ed8',
  groundRing: '#2563eb',
  catapultHull: '#1d4ed8',
  printAccent: '#245aa5',
  archerTunic: '#1e4e6e',
  knightTunic: '#1d4ed8',
  cape: '#2563eb',
}

const NEUTRAL_PALETTE: WorldFactionPalette = {
  nameplate: '#0f172a',
  catapultHull: '#92400e',
  printAccent: '#536357',
  archerTunic: '#345745',
  knightTunic: '#6b2330',
  cape: '#57212b',
}

// Only authored colors are mapped. Legacy actors retain their original palettes.
export type SceneFaction = { id: string; color: string }
export function buildSceneFactionColors(factions?: readonly SceneFaction[]) {
  return new Map(factions?.filter(f => /^#[0-9a-f]{6}$/i.test(f.color)).map(f => [f.id, f.color.toLowerCase()]))
}
const customPalettes = new Map<string, WorldFactionPalette>()
function customPalette(color: string) {
  const cached = customPalettes.get(color)
  if (cached) return cached
  const rgb = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16))
  const mix = (factor: number, white = false) => '#' + rgb.map(c => Math.round(white ? c + (255-c)*factor : c*factor).toString(16).padStart(2,'0')).join('')
  // Dark text remains legible on the light nameplate even for white/yellow teams.
  const palette = { nameplate: mix(.42), groundRing: mix(.18, true), cape: color,
    catapultHull: mix(.82), printAccent: mix(.76), archerTunic: mix(.62), knightTunic: mix(.8) }
  customPalettes.set(color, palette)
  return palette
}
export const getWorldFactionPalette = (factionId: string, color?: string): WorldFactionPalette => {
  if (factionId === 'red') return RED_PALETTE
  if (factionId === 'blue') return BLUE_PALETTE
  if (factionId !== 'neutral' && color && /^#[0-9a-f]{6}$/i.test(color)) return customPalette(color)
  return NEUTRAL_PALETTE
}
