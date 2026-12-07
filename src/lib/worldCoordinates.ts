export const maxWorldCoordinate = 100_000
// Leave enough room for a vehicle's full footprint to pass outside the outermost brick.
export const worldNavigationPaddingStuds = 8
export const worldWalkingStepStuds = 1.2
export const isWorldCoordinate = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= maxWorldCoordinate
export const clampWorldCoordinate = (value: number) =>
  Number.isFinite(value) ? Math.max(-maxWorldCoordinate, Math.min(maxWorldCoordinate, value)) : 0

/** Validate a spatial cell range without allocating a generator. */
export const assertWorldCellRange = (min: number, max: number, cellSize: number) => {
  if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(cellSize) || cellSize <= 0 || Math.max(Math.abs(min), Math.abs(max)) > maxWorldCoordinate + 128) {
    throw new RangeError('WORLD_COORDINATE_OUT_OF_RANGE')
  }
  const start = Math.floor(min / cellSize)
  const count = Math.floor(max / cellSize) - start + 1
  if (!Number.isSafeInteger(start) || count < 0 || count > 128) {
    throw new RangeError('WORLD_SPATIAL_RANGE_TOO_LARGE')
  }
}

/** Iterate bounded offsets so unsafe absolute indices can never stop progressing. */
export function* gridCellIndices(min: number, max: number, cellSize: number) {
  assertWorldCellRange(min, max, cellSize)
  const start = Math.floor(min / cellSize)
  const count = Math.floor(max / cellSize) - start + 1
  for (let offset = 0; offset < count; offset += 1) yield start + offset
}
