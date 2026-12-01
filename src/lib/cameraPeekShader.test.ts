import { Box3, Color, Matrix4, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import {
  CAMERA_PEEK_CUT_DEPTH,
  CAMERA_PEEK_INNER_TAN,
  CAMERA_PEEK_OUTER_TAN,
  applyCameraPeekToLineShader,
  applyCameraPeekToMergedStandardShader,
  createCameraPeekStandardCompile,
  getBrickObbCameraPeekAlpha,
  isBrickObbInsideCameraPeek,
  updateCameraPeekExemptBounds,
  updateCameraPeekSphere,
  type CameraPeekUniforms,
} from './cameraPeekShader'

const createTestUniforms = (): CameraPeekUniforms => ({
  uPeekCameraPos: { value: new Vector3() },
  uPeekCameraForward: { value: new Vector3(0, 0, -1) },
  uPeekCameraRight: { value: new Vector3(1, 0, 0) },
  uPeekCameraUp: { value: new Vector3(0, 1, 0) },
  uPeekCutDepth: { value: CAMERA_PEEK_CUT_DEPTH },
  uPeekInnerTan: { value: CAMERA_PEEK_INNER_TAN },
  uPeekOuterTan: { value: CAMERA_PEEK_OUTER_TAN },
  uPeekEnabled: { value: 1 },
  uPeekHasExempt: { value: 0 },
  uPeekExemptMin: { value: new Vector3() },
  uPeekExemptMax: { value: new Vector3() },
  uPeekFogColor: { value: new Color('#eef2f5') },
  uReticleActive: { value: 0 },
  uReticleCenter: { value: new Vector3() },
  uReticleRadius: { value: 3.2 },
  uReticleColor: { value: new Color('#ffad1f') },
})

describe('cameraPeekShader', () => {
  it('completely hides foreground bricks touching the central circle and keeps interior bricks solid', () => {
    const uniforms = createTestUniforms()
    updateCameraPeekSphere(new Vector3(0, 0, 10), new Vector3(0, 0, -1), true, uniforms)
    const brickBox = new Box3(new Vector3(-0.5, -0.5, -0.5), new Vector3(0.5, 0.5, 0.5))

    // Foreground brick directly in front of lens at depth 5 (< cutDepth 7.5), inside inner circle -> 0 (hidden)
    const centerForeground = new Matrix4().makeTranslation(0, 0, 5)
    expect(getBrickObbCameraPeekAlpha(centerForeground, brickBox, uniforms)).toBe(0)
    expect(isBrickObbInsideCameraPeek(centerForeground, brickBox, uniforms)).toBe(true)

    // Interior brick behind cutDepth at depth 12 (> 7.5) -> 1 (100% solid)
    const interiorBrick = new Matrix4().makeTranslation(0, 0, -2)
    expect(getBrickObbCameraPeekAlpha(interiorBrick, brickBox, uniforms)).toBe(1)
    expect(isBrickObbInsideCameraPeek(interiorBrick, brickBox, uniforms)).toBe(false)
  })

  it('fades foreground bricks only in the outer ring outside the central circle', () => {
    const uniforms = createTestUniforms()
    updateCameraPeekSphere(new Vector3(0, 0, 10), new Vector3(0, 0, -1), true, uniforms)
    const brickBox = new Box3(new Vector3(-0.5, -0.5, -0.5), new Vector3(0.5, 0.5, 0.5))

    // At depth 5, inner circle radius is 5 * 0.27 = 1.35, outer ring radius is 5 * 0.48 = 2.40.
    // A brick centered at x = 2.4 has nearestX = 2.4 - 0.5 = 1.9 -> angTan = 1.9 / 5 = 0.38 (strictly outside inner circle, inside outer ring)
    const rimBrick = new Matrix4().makeTranslation(2.4, 0, 5)
    const alpha = getBrickObbCameraPeekAlpha(rimBrick, brickBox, uniforms)
    expect(alpha).toBeGreaterThan(0)
    expect(alpha).toBeLessThan(1)

    // A brick far outside the outer ring at x = 5 -> 100% solid
    const farSideBrick = new Matrix4().makeTranslation(5, 0, 5)
    expect(getBrickObbCameraPeekAlpha(farSideBrick, brickBox, uniforms)).toBe(1)
  })

  it('never cuts away bricks inside the selected exempt bounds', () => {
    const uniforms = createTestUniforms()
    updateCameraPeekSphere(new Vector3(0, 0, 10), new Vector3(0, 0, -1), true, uniforms)
    updateCameraPeekExemptBounds(new Box3(new Vector3(-1, -1, 4), new Vector3(1, 1, 6)), uniforms)
    const brickBox = new Box3(new Vector3(-0.5, -0.5, -0.5), new Vector3(0.5, 0.5, 0.5))
    const selectedForeground = new Matrix4().makeTranslation(0, 0, 5)
    expect(getBrickObbCameraPeekAlpha(selectedForeground, brickBox, uniforms)).toBe(1)
    expect(isBrickObbInsideCameraPeek(selectedForeground, brickBox, uniforms)).toBe(false)
  })

  it('disables cutaway when turned off', () => {
    const uniforms = createTestUniforms()
    updateCameraPeekSphere(new Vector3(0, 0, 10), new Vector3(0, 0, -1), false, uniforms)
    expect(uniforms.uPeekEnabled.value).toBe(0)
    expect(isBrickObbInsideCameraPeek(new Matrix4().makeTranslation(0, 0, 5), new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1)), uniforms)).toBe(false)
  })

  it('injects circular inner-hide + outer-ring dissolve into standard, merged, and line shaders', () => {
    const standardShader = {
      uniforms: {},
      vertexShader: '#include <common>\nvoid main() {\n#include <project_vertex>\n}',
      fragmentShader: '#include <common>\nvoid main() {\n#include <tonemapping_fragment>\n}',
    } as Parameters<ReturnType<typeof createCameraPeekStandardCompile>>[0]
    createCameraPeekStandardCompile(new Box3(new Vector3(-2, 0, -1), new Vector3(2, 6, 1)))(standardShader)
    expect(standardShader.uniforms.uPeekCameraPos).toBeDefined()
    expect(standardShader.vertexShader).toContain('computePeekAlpha')
    expect(standardShader.fragmentShader).toContain('vPeekAlpha < 0.999')

    const mergedShader = {
      uniforms: {},
      vertexShader: '#include <common>\nvoid main() {\n#include <project_vertex>\n}',
      fragmentShader: '#include <common>\nvoid main() {\n#include <tonemapping_fragment>\n}',
    } as Parameters<typeof applyCameraPeekToMergedStandardShader>[0]
    applyCameraPeekToMergedStandardShader(mergedShader)
    expect(mergedShader.vertexShader).toContain('aPeekBoxMin')
    expect(mergedShader.fragmentShader).toContain('vPeekAlpha')

    const lineShader = {
      uniforms: {},
      vertexShader: '#include <common>\nvoid main() {\nvec4 end = modelViewMatrix * vec4( instanceEnd, 1.0 );\n}',
      fragmentShader: '#include <common>\nvoid main() {\n#include <tonemapping_fragment>\n}',
    } as Parameters<typeof applyCameraPeekToLineShader>[0]
    applyCameraPeekToLineShader(lineShader)
    expect(lineShader.uniforms.uPeekCameraPos).toBeDefined()
    expect(lineShader.vertexShader).toContain('computePeekAlpha')
    expect(lineShader.fragmentShader).toContain('vPeekAlpha <= 0.001')
  })
})
