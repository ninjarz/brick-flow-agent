import { describe, expect, it } from 'vitest'
import { buildSceneFactionColors, getWorldFactionPalette as palette } from './worldFactionStyle'
import { getDistantWorldEntityVisual } from './worldEntityVisual'

describe('scenario faction visuals', () => {
  it('preserves reserved and unconfigured team palettes', () => {
    for (const id of ['red','blue','neutral']) expect(palette(id, '#abcdef')).toBe(palette(id))
    expect(palette('unknown')).toBe(palette('neutral'))
    expect(palette('unknown','bad')).toBe(palette('neutral'))
  })
  it('makes even white uniforms use readable dark lettering and a ground marker', () => {
    const colors = buildSceneFactionColors([{id:'court',color:'#FFFFFF'}])
    const p = palette('court', colors.get('court'))
    expect(p.nameplate).toBe('#6b6b6b')
    expect(p.groundRing).toBe('#ffffff')
    expect(p.cape).toBe('#ffffff')
    expect(palette('court', colors.get('court'))).toBe(p)
  })
  it('reuses distant geometry until the actual uniform color changes', () => {
    const first = getDistantWorldEntityVisual('catapult','court','#ad51cd')
    expect(getDistantWorldEntityVisual('catapult','court','#ad51cd')).toBe(first)
    const next = getDistantWorldEntityVisual('catapult','court','#52bd91')
    expect(next.geometry.getAttribute('color').array).not.toEqual(first.geometry.getAttribute('color').array)
  })
})
