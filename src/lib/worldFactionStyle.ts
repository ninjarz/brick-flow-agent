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

export const getWorldFactionPalette = (factionId: string): WorldFactionPalette => {
  if (factionId === 'red') return RED_PALETTE
  if (factionId === 'blue') return BLUE_PALETTE
  return NEUTRAL_PALETTE
}
