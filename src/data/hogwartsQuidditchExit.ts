import type { PlacedBrick } from '../types/bricks'

/**
 * Widen the southern Quidditch gate to match the northern six-stud opening.
 * Keep every runway, goal hoop, viewing box and external boundary. Changing
 * the existing end stones after construction avoids shifting any unrelated
 * deterministic source IDs around the pitch.
 */
export function openQuidditchSouthExit(bricks: PlacedBrick[]): PlacedBrick[] {
  return bricks.flatMap(brick => {
    const { xStud: x, yStud: y, zStud: z } = brick.pose
    if (z !== 32) return [brick]
    if ((x === -1 || x === 3) &&
      (y === 1.6 && brick.brickId === 'brick-2x2' || y === 2.8 && brick.brickId === 'slope-2x2')) return []
    if (y === .4 && brick.brickId === 'brick-2x4') {
      if (x === -3) return [{ ...brick, brickId: 'brick-2x2' }]
      if (x === 3) return [{ ...brick, brickId: 'brick-2x2', pose: { ...brick.pose, xStud: 5 } }]
    }
    return [brick]
  })
}
