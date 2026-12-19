import { Box3, BoxGeometry, Color, InstancedMesh, Matrix3, Matrix4, Raycaster, Vector3, Vector4 } from 'three'
import { LineMaterial } from 'three-stdlib'
import { describe, expect, it } from 'vitest'
import {
  CAMERA_PEEK_CUT_DEPTH,
  CAMERA_PEEK_INNER_TAN,
  CAMERA_PEEK_OUTER_TAN,
  applyCameraPeekToLineShader,
  applyCameraPeekToMergedStandardShader,
  appendCameraPeekActor,
  createCameraPeekStandardCompile,
  createPeekActorSlots,
  getBrickObbCameraPeekAlpha,
  isBrickObbInsideCameraPeek,
  raycastPeekInstances,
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
  uPeekVisualMix: { value: 1 },
  uPeekActorMix: { value: 1 },
  uPeekActorBasis: { value: new Matrix3() },
  uPeekActor: { value: new Vector4(0, 0, 0, 0) },
  uPeekActorStart: { value: 0 },
  uPeekExtraCount: { value: 0 },
  uPeekOthers: { value: createPeekActorSlots() },
  uPeekDrawRim: { value: 0 },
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
  it('blocks picking through a still solid aperture until visual coverage opens', () => {
    const uniforms = createTestUniforms()
    const bounds = new Box3(new Vector3(-.5,-.5,-.5), new Vector3(.5,.5,.5))
    const matrix = new Matrix4().makeTranslation(0, 2.5, 6)
    updateCameraPeekSphere(new Vector3(0, 2.5, 10), new Vector3(0, 0, -1), true, uniforms, undefined, { x: 0, y: 0, z: 0, height: 4.8 })
    uniforms.uPeekVisualMix.value = 0
    expect(isBrickObbInsideCameraPeek(matrix, bounds, uniforms)).toBe(false)
    uniforms.uPeekVisualMix.value = 1
    expect(isBrickObbInsideCameraPeek(matrix, bounds, uniforms)).toBe(true)
  })
  it('biases only mould-line depth after the actual LineMaterial expands the stroke and retains peek clipping', () => {
    const material = new LineMaterial({ linewidth: 1 })
    const shader = {
      uniforms: { ...material.uniforms },
      vertexShader: material.vertexShader,
      fragmentShader: material.fragmentShader,
    } as Parameters<typeof applyCameraPeekToLineShader>[0]
    applyCameraPeekToLineShader(shader)
    expect(shader.vertexShader).toContain('min(clipStart.w, clipEnd.w)')
    expect(shader.vertexShader).toContain('smoothstep(0.86, 1.75, inkLength)')
    expect(shader.vertexShader).toContain('offset *= linewidth * inkWidth;')
    expect(shader.vertexShader).toContain('offset -= dir * inkNear;')
    expect(shader.vertexShader).toContain('offset += dir * inkNear;')
    const bias = shader.vertexShader.indexOf('clip.z += projectionMatrix[3][2]')
    expect(shader.vertexShader).toContain('clip.xy += offset;')
    expect(bias).toBeGreaterThan(shader.vertexShader.indexOf('clip.xy += offset;'))
    expect(bias).toBeLessThan(shader.vertexShader.indexOf('gl_Position = clip;'))
    expect(shader.vertexShader).toContain('if (perspective && clip.w > 0.0)')
    expect(shader.vertexShader).toContain('min(0.9 / (projectionMatrix[1][1] * resolution.y), 0.035 / clip.w)')
    expect(shader.fragmentShader).toContain('vPeekAlpha <= 0.001')
    material.dispose()
  })

  it('opens the whole projected OBB interval across the lens and subject, never the genuine back wall', () => {
    const uniforms = createTestUniforms()
    const unit = new Box3(new Vector3(-.5, -.5, -.5), new Vector3(.5, .5, .5))
    const actor = { x: 0, y: 0, z: 0, height: 4.8 }
    for (const distance of [10, 24, 40]) {
      updateCameraPeekSphere(new Vector3(0, 2.496, distance), new Vector3(0, 0, -1), true, uniforms, undefined, actor)
      const alpha = (z: number) => getBrickObbCameraPeekAlpha(
        new Matrix4().makeRotationY(Math.PI / 4).scale(new Vector3(2, 3, 6)).setPosition(0, 2.496, z),
        unit, uniforms)
      expect(alpha(distance + 1)).toBe(0) // centre behind the eye, corner in front
      expect(alpha(-1)).toBe(0) // centre behind the subject, long front face
      expect(alpha(-4)).toBe(1)
      expect(alpha(distance + 4)).toBe(1)
    }
  })

  it('reveals an uphill sightline through the low terrace, not the plate supporting the actor', () => {
    const uniforms = createTestUniforms()
    const camera = new Vector3(0, 1, 20)
    const actor = { x: 0, y: 8, z: 0, height: 4.8 }
    updateCameraPeekSphere(camera, new Vector3(0, 10.496, 0).sub(camera), true, uniforms, undefined, actor)
    const alpha = (min: Vector3, max: Vector3) => getBrickObbCameraPeekAlpha(new Matrix4(), new Box3(min, max), uniforms)
    expect(alpha(new Vector3(-1, 0, 15), new Vector3(1, 4, 17))).toBe(0)
    expect(alpha(new Vector3(-4, 7.6, -3), new Vector3(4, 8, 6))).toBe(1)
  })

  it('cuts separate selected and cast sightlines without opening the wall between them', () => {
    const uniforms = createTestUniforms()
    const actor = { x: -9, y: 0, z: 0, height: 4.8 }
    const camera = new Vector3(0, 2.496, 30)
    const gaze = new Vector3(0, 0, -1)
    const unit = new Box3(new Vector3(-.5, -.5, -.5), new Vector3(.5, .5, .5))
    const hit = (x: number) => isBrickObbInsideCameraPeek(new Matrix4().makeTranslation(x, 2.496, 10), unit, uniforms)
    updateCameraPeekSphere(camera, gaze, true, uniforms, undefined, actor)
    expect([hit(-6), hit(0), hit(6)]).toEqual([true, false, false])
    appendCameraPeekActor({ ...actor, x: 9 }, true, uniforms)
    expect([hit(-6), hit(0), hit(6)]).toEqual([true, false, true])
    updateCameraPeekSphere(camera, gaze, true, uniforms, undefined, actor)
    expect(hit(6)).toBe(false)
  })

  it('cuts only the foreground along the off-axis actor sightline, not the floor or background', () => {
    const uniforms = createTestUniforms()
    const camera = new Vector3(0, 2.496, 30)
    const gaze = new Vector3(0, 0, -1)
    const actor = { x: 8, y: 0, z: 0, height: 4.8 }
    const unit = new Box3(new Vector3(-.5, -.5, -.5), new Vector3(.5, .5, .5))
    const alpha = (x: number, z: number, y = 2.496) =>
      getBrickObbCameraPeekAlpha(new Matrix4().makeTranslation(x, y, z), unit, uniforms)
    updateCameraPeekSphere(camera, gaze, true, uniforms)
    expect(alpha(6, 7.5)).toBe(1) // too far for the ordinary 7.5-stud near cut
    updateCameraPeekSphere(camera, gaze, true, uniforms, undefined, actor, true)
    expect(alpha(6, 7.5)).toBe(0) // clear centre
    expect(alpha(10, 7.5)).toBeGreaterThan(0) // wireframe
    expect(alpha(10, 7.5)).toBeLessThan(.999)
    expect(alpha(14, 7.5)).toBe(1) // side wall
    expect(alpha(8, -2)).toBe(1) // back wall
    expect(alpha(6, 7.5, .2)).toBe(1) // supporting floor
    expect(uniforms.uPeekDrawRim.value).toBe(1)
    updateCameraPeekExemptBounds(new Box3(new Vector3(5, 1, 7), new Vector3(7, 4, 8)), uniforms)
    expect(alpha(6, 7.5)).toBe(1)
    updateCameraPeekExemptBounds(undefined, uniforms)
    updateCameraPeekSphere(camera, gaze, true, uniforms)
    expect(alpha(6, 7.5)).toBe(1)
    expect(uniforms.uPeekActor.value.x).toBe(0)
    expect(uniforms.uPeekDrawRim.value).toBe(0)
    expect(alpha(0, 25)).toBe(0) // original near-lens behaviour restored
  })

  it('follows the actor around a corner without cutting distant districts, or first-person or rear views', () => {
    const uniforms = createTestUniforms()
    const actor = { x: 0, y: 0, z: 0, height: 4.8 }
    const camera = new Vector3(80, 2.496, 0)
    const gaze = new Vector3(-1, 0, 0)
    const unit = new Box3(new Vector3(-.5, -.5, -.5), new Vector3(.5, .5, .5))
    const cut = (x: number, z: number) => isBrickObbInsideCameraPeek(new Matrix4().makeTranslation(x, 2.496, z), unit, uniforms)
    updateCameraPeekSphere(camera, gaze, true, uniforms, undefined, actor)
    expect(cut(6, 0)).toBe(true)
    expect(cut(45, 0)).toBe(false)
    updateCameraPeekSphere(new Vector3(0, 2.496, 40), new Vector3(0, 0, -1), true, uniforms, undefined, actor)
    expect(cut(6, 0)).toBe(false)
    expect(cut(0, 6)).toBe(true)
    updateCameraPeekSphere(camera, gaze.clone().negate(), true, uniforms, undefined, actor)
    expect(uniforms.uPeekActor.value.x).toBe(0)
    updateCameraPeekSphere(camera, gaze, false, uniforms, undefined, actor)
    expect(cut(6, 0)).toBe(false)
    expect(uniforms.uPeekActor.value.x).toBe(0)
  })

  it('lets preview picking pass through hidden instances without changing any instance transforms', () => {
    const camera = new Vector3(0, 2.496, 30)
    const gaze = new Vector3(0, 0, -1)
    const mesh = new InstancedMesh(new BoxGeometry(), undefined, 2)
    mesh.setMatrixAt(0, new Matrix4().makeTranslation(0, 2.496, 8))
    mesh.setMatrixAt(1, new Matrix4().makeTranslation(0, 2.496, -2))
    mesh.raycast = raycastPeekInstances
    const hits = () => [...new Set(new Raycaster(camera, gaze).intersectObject(mesh).map(hit => hit.instanceId))]
    try {
      expect(hits()).toEqual([0, 1])
      updateCameraPeekSphere(camera, gaze, true, undefined, undefined, { x: 0, y: 0, z: 0, height: 4.8 })
      expect(hits()).toEqual([1])
      updateCameraPeekSphere(camera, gaze, true)
      expect(hits()).toEqual([0, 1])
    } finally {
      updateCameraPeekSphere(camera, gaze, false)
      mesh.geometry.dispose()
      mesh.dispose()
    }
  })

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
    for (const shader of [standardShader, mergedShader, lineShader]) {
      expect(shader.uniforms.uPeekOthers).toBe(standardShader.uniforms.uPeekOthers)
      expect(shader.vertexShader).toContain('at.z - extent.z')
      expect(shader.vertexShader).toContain('at.z + extent.z')
      expect(shader.vertexShader).toContain('i >= uPeekExtraCount')
    }
    expect(lineShader.vertexShader).toContain('computePeekAlpha')
    expect(lineShader.fragmentShader).toContain('vPeekAlpha <= 0.001')
  })
})
