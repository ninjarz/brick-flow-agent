import { Box3, Color, Matrix4, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import {
  CAMERA_PEEK_FORWARD_OFFSET,
  CAMERA_PEEK_INNER_RADIUS,
  CAMERA_PEEK_OUTER_RADIUS,
  applyCameraPeekToLineShader,
  applyCameraPeekToMergedStandardShader,
  createCameraPeekStandardCompile,
  getBrickObbCameraPeekDistance,
  isBrickObbInsideCameraPeek,
  isPointInsideCameraPeek,
  updateCameraPeekSphere,
  type CameraPeekUniforms,
} from './cameraPeekShader'

const createTestUniforms = (): CameraPeekUniforms => ({
  uPeekCenter: { value: new Vector3() },
  uPeekInnerRadius: { value: CAMERA_PEEK_INNER_RADIUS },
  uPeekOuterRadius: { value: CAMERA_PEEK_OUTER_RADIUS },
  uPeekEnabled: { value: 1 },
  uPeekFogColor: { value: new Color('#eef2f5') },
})

describe('cameraPeekShader', () => {
  it('places the cutaway sphere in front of the camera along its forward direction', () => {
    const uniforms = createTestUniforms()
    updateCameraPeekSphere(new Vector3(10, 5, 20), new Vector3(0, 0, -2), true, uniforms)
    expect(uniforms.uPeekEnabled.value).toBe(1)
    expect(uniforms.uPeekCenter.value.x).toBeCloseTo(10)
    expect(uniforms.uPeekCenter.value.y).toBeCloseTo(5)
    expect(uniforms.uPeekCenter.value.z).toBeCloseTo(20 - CAMERA_PEEK_FORWARD_OFFSET)
  })

  it('computes exact distance to a brick OBB so large bricks dissolve uniformly to their edges', () => {
    const uniforms = createTestUniforms()
    // Peek center at (0, 0, 8)
    updateCameraPeekSphere(new Vector3(0, 0, 10), new Vector3(0, 0, -1), true, uniforms)
    // A tall wall brick spanning x:[-1,1], y:[0,12], z:[-1,1] placed at (0, 0, 5)
    const wallBox = new Box3(new Vector3(-1, 0, -1), new Vector3(1, 12, 1))
    const wallMatrix = new Matrix4().makeTranslation(0, 0, 5)
    // Nearest face is at z = 6 -> distance to peek center (z = 8) is 2.0 (< inner radius 3.2)
    expect(getBrickObbCameraPeekDistance(wallMatrix, wallBox, uniforms)).toBeCloseTo(2.0)
    expect(isBrickObbInsideCameraPeek(wallMatrix, wallBox, uniforms)).toBe(true)

    // An interior brick behind it at z = -2 (nearest face at z = -1 -> distance 9.0 > outer radius)
    const interiorMatrix = new Matrix4().makeTranslation(0, 0, -2)
    expect(getBrickObbCameraPeekDistance(interiorMatrix, wallBox, uniforms)).toBeCloseTo(9.0)
    expect(isBrickObbInsideCameraPeek(interiorMatrix, wallBox, uniforms)).toBe(false)
  })

  it('disables raycast passthrough when peek is turned off', () => {
    const uniforms = createTestUniforms()
    updateCameraPeekSphere(new Vector3(0, 0, 10), new Vector3(0, 0, -1), false, uniforms)
    expect(uniforms.uPeekEnabled.value).toBe(0)
    expect(isPointInsideCameraPeek(new Vector3(0, 0, 8), uniforms)).toBe(false)
    expect(isBrickObbInsideCameraPeek(new Matrix4().makeTranslation(0, 0, 8), new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1)), uniforms)).toBe(false)
  })

  it('injects whole-brick OBB/AABB cutaway uniforms and dissolve logic into standard, merged, and line shaders', () => {
    const standardShader = {
      uniforms: {},
      vertexShader: '#include <common>\nvoid main() {\n#include <project_vertex>\n}',
      fragmentShader: '#include <common>\nvoid main() {\n#include <tonemapping_fragment>\n}',
    } as Parameters<ReturnType<typeof createCameraPeekStandardCompile>>[0]
    createCameraPeekStandardCompile(new Box3(new Vector3(-2, 0, -1), new Vector3(2, 6, 1)))(standardShader)
    expect(standardShader.uniforms.uPeekLocalMin).toBeDefined()
    expect(standardShader.uniforms.uPeekLocalMax).toBeDefined()
    expect(standardShader.vertexShader).toContain('vPeekBrickDist')
    expect(standardShader.fragmentShader).toContain('uPeekFogColor')
    expect(standardShader.fragmentShader).toContain('discard;')

    const mergedShader = {
      uniforms: {},
      vertexShader: '#include <common>\nvoid main() {\n#include <project_vertex>\n}',
      fragmentShader: '#include <common>\nvoid main() {\n#include <tonemapping_fragment>\n}',
    } as Parameters<typeof applyCameraPeekToMergedStandardShader>[0]
    applyCameraPeekToMergedStandardShader(mergedShader)
    expect(mergedShader.vertexShader).toContain('aPeekBoxMin')
    expect(mergedShader.fragmentShader).toContain('vPeekBrickDist')

    const lineShader = {
      uniforms: {},
      vertexShader: '#include <common>\nvoid main() {\nvec4 end = modelViewMatrix * vec4( instanceEnd, 1.0 );\n}',
      fragmentShader: '#include <common>\nvoid main() {\n#include <tonemapping_fragment>\n}',
    } as Parameters<typeof applyCameraPeekToLineShader>[0]
    applyCameraPeekToLineShader(lineShader)
    expect(lineShader.uniforms.uPeekCenter).toBeDefined()
    expect(lineShader.vertexShader).toContain('aPeekBoxMin')
    expect(lineShader.fragmentShader).toContain('peekLineDensity')
  })
})
