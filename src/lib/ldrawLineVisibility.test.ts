import { Box3, Euler, Matrix4, OrthographicCamera, PerspectiveCamera, Quaternion, Vector3, Vector4 } from 'three'
import { describe, expect, it } from 'vitest'
import { getLDrawLinePixelDensity, hasLDrawRoundedLineIndex, isLDrawLineBoxOffscreen, shouldCompactLDrawLineInk } from './ldrawLineVisibility'

const box = new Box3(new Vector3(-.75, -.75, -.75), new Vector3(.75, .75, .75))
const projected = (camera: PerspectiveCamera | OrthographicCamera, model: Matrix4) =>
  new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(model)

describe('wide outline visibility', () => {
  it('only rejects offscreen cells; keeps silhouettes within the pixel guard at any zoom', () => {
    const camera = new PerspectiveCamera(45, 1, .1, 180)
    const half = 10 * Math.tan(Math.PI / 8)
    expect(isLDrawLineBoxOffscreen(box, projected(camera, new Matrix4().makeTranslation(9, 0, -10)), 800, 800, 1)).toBe(true)
    expect(isLDrawLineBoxOffscreen(box, projected(camera, new Matrix4().makeTranslation(0, 0, -10)), 800, 800, 1)).toBe(false)
    const small = new Box3(new Vector3(half + .004, -.1, -10), new Vector3(half + .009, .1, -10))
    expect(isLDrawLineBoxOffscreen(small, camera.projectionMatrix, 800, 800, 1)).toBe(false)
    expect(isLDrawLineBoxOffscreen(new Box3(new Vector3(9, -1, -1), new Vector3(10, 1, .2)), camera.projectionMatrix, 800, 800, 1)).toBe(false)
    expect(isLDrawLineBoxOffscreen(box, camera.projectionMatrix, 0, 800, 1)).toBe(false)
  })

  it('remains conservative for skewed local boxes, mirrored transforms and two camera types', () => {
    const cameras = [new PerspectiveCamera(56, 1.6, .05, 190), new OrthographicCamera(-8, 8, 5, -5, .05, 190)]
    let rejected = 0
    for (const camera of cameras) {
      camera.position.set(2, 4, 7)
      camera.lookAt(0, 0, 0)
      camera.updateMatrixWorld(true)
      for (let i = 0; i < 120; i++) {
        const model = new Matrix4().compose(new Vector3(Math.cos(i * 1.9) * 14, Math.sin(i / 4) * 12, Math.cos(i / 6) * 16),
          new Quaternion().setFromEuler(new Euler(i * .3, i * .29, i * .11)), new Vector3(i % 2 === 0 ? -2 : 2, .3, 3))
        const m = projected(camera, model)
        if (!isLDrawLineBoxOffscreen(box, m, 960, 600, 1)) continue
        rejected++
        for (let xi = 0; xi <= 4; xi++) for (let yi = 0; yi <= 4; yi++) for (let zi = 0; zi <= 4; zi++) {
          const v = new Vector4(-.75 + .375 * xi, -.75 + .375 * yi, -.75 + .375 * zi, 1).applyMatrix4(m)
          // On-frustum 4px-expanded ink is never excluded.
          expect(v.w > 0 && Math.abs(v.x) <= v.w * (1 + 8 / 960) && Math.abs(v.y) <= v.w * (1 + 8 / 600)).toBe(false)
        }
      }
    }
    expect(rejected).toBeGreaterThan(40)
  })
})

it('only drops far endcap detail at low screen density and keeps the original body layout', () => {
  const camera = new PerspectiveCamera(42, 1070 / 420, .1, 1200)
  const density = (z: number) => getLDrawLinePixelDensity(box, new Matrix4().makeTranslation(0, 0, z), camera.projectionMatrix, 1070, 420)
  expect(shouldCompactLDrawLineInk(density(-14), false)).toBe(false)
  expect(shouldCompactLDrawLineInk(density(-190), false)).toBe(true)
  expect(shouldCompactLDrawLineInk(density(1), true)).toBe(false)
  expect(shouldCompactLDrawLineInk(5, false)).toBe(false)
  expect(shouldCompactLDrawLineInk(5, true)).toBe(true)
  expect(hasLDrawRoundedLineIndex([0, 2, 1, 2, 3, 1, 2, 4, 3, 4, 5, 3, 4, 6, 5, 6, 7, 5])).toBe(true)
  expect(hasLDrawRoundedLineIndex([0, 1, 2])).toBe(false)
})
