import { afterEach, describe, expect, it } from 'vitest'
import { type InstancedMesh, Raycaster, ShaderLib, Vector3 } from 'three'
import { getBrickBounds, makeBrick } from './planUtils'
import { buildGpuMeadowClipmap } from './gpuMeadowClipmap'
import { createMeadowEnvironmentUniforms, syncMeadowEnvironmentTimeOfDay } from './sceneGround'
import { buildSceneMeadow, isMeadowCloseView, type SceneMeadowProps } from './sceneMeadow'
import { getSceneGridFade } from './sceneGridFade'
import { createLanternLightRigUniforms } from '../components/scene/useBrickLighting'

const fade = getSceneGridFade({ minX: -15, maxX: 15, minZ: -15, maxZ: 15 })
const models: ReturnType<typeof buildSceneMeadow>[] = []
const lawn = (props: Partial<SceneMeadowProps> = {}) => {
  const model = buildSceneMeadow({ fade, bricks: [], ...props })
  models.push(model)
  return model
}
afterEach(() => {
  for (const model of models.splice(0)) model.dispose()
})

const roots = (mesh: InstancedMesh) => {
  const matrix = mesh.instanceMatrix.array
  return Array.from({ length: mesh.count }, (_, i) => ({ x: matrix[i * 16 + 12], z: matrix[i * 16 + 14] }))
}

describe('static meadow dressing', () => {
  it('keeps grass and flower roots off the voyage channel, including close detail', () => {
    const wide = getSceneGridFade({ minX: -80, maxX: 80, minZ: -60, maxZ: 60 })
    const openWater = { minX: -20, maxX: 20, minZ: -12, maxZ: 12 }
    const meadow = lawn({ fade: wide, detail: 'low', openWater })
    meadow.focus?.(0, 0)
    for (const batch of [meadow.grass, meadow.flowers]) {
      const points = roots(batch)
      expect(points.length).toBeGreaterThan(0)
      expect(points.some(p => Math.abs(p.x) < 20 && Math.abs(p.z) < 12)).toBe(false)
    }
  })

  it('projects the shared ground mask onto both plant batches, leaving unlit plants unchanged', () => {
    const meadowShadows = {
      uMeadowShadeMap: { value: null },
      uMeadowShadeFrame: { value: new Vector3(27, -12, fade.end) },
      uMeadowShadeActive: { value: 0 },
    }
    const plain = lawn()
    const shaded = lawn({ meadowShadows })
    const material = shaded.grass.material
    expect(shaded.flowers.material).toBe(material)
    expect(material.customProgramCacheKey()).not.toBe(plain.grass.material.customProgramCacheKey())
    expect(roots(shaded.grass)).toEqual(roots(plain.grass))
    const shader = { ...ShaderLib.basic, uniforms: {} } as Parameters<typeof material.onBeforeCompile>[0]
    material.onBeforeCompile(shader, {} as Parameters<typeof material.onBeforeCompile>[1])
    expect(shader.vertexShader).toContain('modelMatrix * (instanceMatrix * vec4(transformed, 1.0))')
    expect(shader.vertexShader).toContain('plantWorld.xz - uMeadowShadeFrame.xy')
    expect(shader.fragmentShader).toContain('textureLod(uMeadowShadeMap, vMeadowShadeUv, 1.0).a')
    expect(shader.fragmentShader).toMatch(/#include <color_fragment>[^]*uMeadowShadeActive > .5[^]*diffuseColor.rgb \*=/)
    expect(shader.uniforms.uMeadowShadeMap).toBe(meadowShadows.uMeadowShadeMap)
    meadowShadows.uMeadowShadeActive.value = 1
    expect(shader.uniforms.uMeadowShadeActive.value).toBe(1)
  })

  it('rejects the near density tail in distant views with a hysteresis band', () => {
    expect([53, 56, 65, 66].map(distance => isMeadowCloseView(distance, false))).toEqual([true, false, false, false])
    expect([53, 56, 65, 66].map(distance => isMeadowCloseView(distance, true))).toEqual([true, true, true, false])
    const material = lawn().grass.material
    const shader = { ...ShaderLib.basic, uniforms: {} } as Parameters<typeof material.onBeforeCompile>[0]
    material.onBeforeCompile(shader, {} as Parameters<typeof material.onBeforeCompile>[1])
    expect(shader.vertexShader).toContain('smoothstep(.85, 2.35, bladePixels)')
    expect(shader.uniforms.uMeadowViewportHeight).toBeDefined()
  })

  it('uses genuinely upright, multidirectional blades and flowers without intercepting picking or shadow passes', () => {
    const { grass, flowers } = lawn()
    expect(grass.count).toBeGreaterThan(1000)
    expect(flowers.count).toBeGreaterThan(0)
    expect(flowers.count).toBeLessThan(grass.count / 10)
    for (const mesh of [grass, flowers]) {
      expect(mesh.castShadow).toBe(false)
      expect(mesh.receiveShadow).toBe(false)
      expect(mesh.material.map).toBeNull()
      mesh.geometry.computeBoundingBox()
      const size = mesh.geometry.boundingBox!.getSize(new Vector3())
      expect(size.y).toBeGreaterThan(.5)
      expect(Math.min(size.x, size.z)).toBeGreaterThan(.25)
      const [first] = roots(mesh)
      const pick = new Raycaster(new Vector3(first.x, 2, first.z), new Vector3(0, -1, 0))
      expect(pick.intersectObject(mesh)).toEqual([])
    }
  })

  it('keeps interior plants world-anchored and only clears ground-level footprints', () => {
    const base = lawn(), shifted = lawn({ fade: { ...fade, centerX: .37, centerZ: -.75 } })
    const central = (mesh: InstancedMesh) => roots(mesh).filter(p => Math.hypot(p.x, p.z) < 14)
    const flower = central(base.flowers)[0]
    const tile = makeBrick('plate-4x10', 'gray', Math.floor(flower.x) - 4, 0, Math.floor(flower.z) - 2)
    const paved = lawn({ bricks: [tile] })
    const roof = lawn({ bricks: [{ ...tile, pose: { ...tile.pose, yStud: 8 } }] })
    const box = getBrickBounds(tile)!
    for (const name of ['grass', 'flowers'] as const) {
      expect(central(shifted[name])).toEqual(central(base[name]))
      expect(roots(roof[name])).toEqual(roots(base[name]))
      const open = roots(paved[name])
      expect(open.length).toBeLessThan(base[name].count)
      expect(open.some(p => p.x >= box.minX && p.x <= box.maxX && p.z >= box.minZ && p.z <= box.maxZ)).toBe(false)
      expect(open.every(p => Math.hypot(p.x, p.z) < fade.end)).toBe(true)
    }
  })

  it('bends nearby blades together but varies height across the field within the original triangle budget', () => {
    const { grass, flowers } = lawn({ detail: 'high' })
    expect(grass.geometry.index!.count / 3).toBeLessThanOrEqual(11)
    expect(flowers.geometry.index!.count / 3).toBeLessThanOrEqual(21)
    const data = grass.instanceMatrix.array
    const groups = new Map<string, number>()
    const heights: number[] = []
    let similarity = 0, pairs = 0
    for (const [i, { x, z }] of roots(grass).entries()) {
      if (Math.hypot(x, z) > fade.start) continue
      const sector = Math.floor(x) + ':' + Math.floor(z)
      const angle = Math.atan2(-data[i * 16 + 2], data[i * 16])
      const previous = groups.get(sector)
      if (previous !== undefined) {
        similarity += Math.cos(angle - previous)
        pairs++
      }
      groups.set(sector, angle)
      heights.push(data[i * 16 + 5])
    }
    expect(pairs).toBeGreaterThan(200)
    expect(similarity / pairs).toBeGreaterThan(.85)
    heights.sort((a, b) => a - b)
    expect(heights[Math.floor(.9 * heights.length)]).toBeGreaterThan(1.65 * heights[Math.floor(.1 * heights.length)])
  })

  it('caps density for giant sparse workspaces and thins even the far edge radially', () => {
    const giant = getSceneGridFade({ minX: -100000, maxX: 100000, minZ: -100000, maxZ: 100000 })
    let previous = 0
    for (const detail of ['low', 'medium', 'high'] as const) {
      const { grass, flowers } = lawn({ fade: giant, detail })
      expect(grass.count).toBeGreaterThan(previous)
      expect(grass.count).toBeLessThanOrEqual(19800)
      expect(flowers.count).toBeLessThanOrEqual(620)
      const points = roots(grass)
      expect(points.some(p => Math.hypot(p.x, p.z) > giant.start)).toBe(true)
      expect(points.every(p => Math.hypot(p.x, p.z) < giant.end)).toBe(true)
      previous = grass.count
    }
  })

  it('enriches a close look on large maps without moving distant grass or rebuilding under a stationary eye', () => {
    expect(lawn({ detail: 'low' }).focus).toBeUndefined()
    const wide = getSceneGridFade({ minX: -80, maxX: 80, minZ: -60, maxZ: 60 })
    const { grass, flowers, focus } = lawn({ fade: wide, detail: 'low' })
    const original = roots(grass), matrix = grass.instanceMatrix, flowerCount = flowers.count
    expect(focus!(0, 0)).toBe(true)
    const planted = roots(grass)
    expect(planted.length - original.length).toBeGreaterThan(1500)
    expect(planted.length - original.length).toBeLessThanOrEqual(3200)
    expect(planted.slice(0, original.length)).toEqual(original)
    expect(new Set(planted.map(p => p.x + ':' + p.z)).size).toBe(planted.length)
    expect(planted.slice(original.length).every(p => Math.hypot(p.x, p.z) <= 26)).toBe(true)
    const version = matrix.version
    expect(focus!(2.2, -1.5)).toBe(false)
    expect(matrix.version).toBe(version)
    expect(focus!(4, 0)).toBe(true)
    expect(focus!(1.95, 0)).toBe(false)
    const core = (pts: typeof planted) => pts.filter(p => Math.hypot(p.x, p.z) < 9)
    expect(core(roots(grass))).toEqual(core(planted))
    expect(grass.instanceMatrix).toBe(matrix)
    expect(matrix.updateRanges[0].start).toBe(original.length * 16)
    expect(flowers.count).toBe(flowerCount)
    const beforeOverview = matrix.version
    expect(focus!(4, 0, false)).toBe(true)
    expect(roots(grass)).toEqual(original)
    expect(focus!(20, 14, false)).toBe(false)
    expect(matrix.version).toBe(beforeOverview)
    expect(focus!(4, 0, true)).toBe(true)
    expect(grass.count).toBeGreaterThan(original.length)
    focus!(500, 500)
    expect(roots(grass)).toEqual(original)
  })

  it('keeps a precise local exclusion mask even if the whole view spans 200,000 studs', () => {
    const giant = getSceneGridFade({ minX: -100000, maxX: 100000, minZ: -100000, maxZ: 100000 })
    const tile = makeBrick('plate-4x10', 'gray', 352, 0, 368)
    const model = lawn({ bricks: [tile], fade: giant, detail: 'low' })
    const original = model.grass.count
    model.focus!(356, 370)
    const patch = roots(model.grass).slice(original)
    expect(patch.some(p => p.x >= 352 && p.x <= 362 && p.z >= 368 && p.z <= 372)).toBe(false)
    expect(patch.some(p => p.x >= 352 && p.x <= 362 && p.z >= 374 && p.z <= 378)).toBe(true)
  })

  it('enables near-camera lush grass enrichment for medium detail on large worlds and populates multi-color wildflowers', () => {
    const wide = getSceneGridFade({ minX: -120, maxX: 120, minZ: -90, maxZ: 90 })
    const model = lawn({ fade: wide, detail: 'medium' })
    expect(model.focus).toBeDefined()
    const baseCount = model.grass.count
    expect(model.focus!(0, 0, true)).toBe(true)
    expect(model.grass.count - baseCount).toBeGreaterThan(1500)
    expect(model.flowers.count).toBeGreaterThan(0)
    expect(model.flowers.instanceColor).not.toBeNull()
  })

  it('injects GPU wind waves, cursor/actor parting, backlit SSS, time-of-day grading and tiled night lamps', () => {
    const meadowEnv = createMeadowEnvironmentUniforms('noon')
    const lanternRig = createLanternLightRigUniforms()
    const model = lawn({ meadowEnv, lanternRig })
    const material = model.grass.material
    const shader = { ...ShaderLib.basic, uniforms: {} } as Parameters<typeof material.onBeforeCompile>[0]
    material.onBeforeCompile(shader, {} as Parameters<typeof material.onBeforeCompile>[1])

    expect(shader.vertexShader).toContain('meadowWindSample')
    expect(shader.vertexShader).toContain('uMeadowLiveFocus')
    expect(shader.vertexShader).toContain('uMeadowGlobalCount')
    expect(shader.vertexShader).toContain('uMeadowCursor')
    expect(shader.vertexShader).toContain('uMeadowActors')
    expect(shader.fragmentShader).toContain('uMeadowBacklight')
    expect(shader.fragmentShader).toContain('evalTiledNightLamps')
    expect(shader.uniforms.uMeadowTime).toBe(meadowEnv.uMeadowTime)
    expect(shader.uniforms.uMeadowLiveFocus).toBe(meadowEnv.uMeadowLiveFocus)
    expect(shader.uniforms.uLampGridTex).toBe(lanternRig.uLampGridTex)

    const wide = getSceneGridFade({ minX: -120, maxX: 120, minZ: -90, maxZ: 90 })
    const rich = lawn({ fade: wide, detail: 'medium', meadowEnv, lanternRig })
    expect(rich.nearFlowers).toBeDefined()
    expect(rich.focus!(0, 0, true)).toBe(true)
    expect(rich.nearFlowers!.count).toBeGreaterThan(0)
    expect(rich.focus!(0, 0, false)).toBe(true)
    expect(rich.nearFlowers!.count).toBe(0)

    syncMeadowEnvironmentTimeOfDay(meadowEnv, 'night', true)
    expect(meadowEnv.uMeadowGroundBrightness.value).toBeLessThan(0.4)
    syncMeadowEnvironmentTimeOfDay(meadowEnv, 'night', false)
    expect(meadowEnv.uMeadowGroundBrightness.value).toBe(1)
  })

  it('builds a 3-tier fluffy GPU toroidal clipmap with 7-blade rosettes, frustum culling, and zero-pop wrap', () => {
    const meadowEnv = createMeadowEnvironmentUniforms('noon')
    const lanternRig = createLanternLightRigUniforms()
    const clipmap = buildGpuMeadowClipmap({
      centerX: 0,
      centerZ: 0,
      radius: 300,
      bricks: [],
      meadowEnv,
      lanternRig,
    })
    expect(clipmap.grass.geometry.index!.count / 3).toBe(7 * 5)
    const geometry = clipmap.grass.geometry
    const outerCount = 224 ** 2 + 180 ** 2
    const slots = geometry.getAttribute('aSlot')
    expect(slots.getZ(outerCount - 1)).toBe(2)
    expect(slots.getZ(outerCount)).toBe(0)
    meadowEnv.uMeadowLiveFocus.value.z = 1
    meadowEnv.uClipTier0.value.w = 0.005
    clipmap.updateVisibility()
    expect(geometry.instanceCount).toBe(outerCount)
    expect(clipmap.flowers.visible).toBe(true)
    meadowEnv.uMeadowLiveFocus.value.z = 0
    clipmap.updateVisibility()
    expect(clipmap.grass.visible).toBe(false)
    expect(clipmap.flowers.visible).toBe(false)
    meadowEnv.uMeadowLiveFocus.value.z = 0.01
    meadowEnv.uClipTier0.value.w = 1
    clipmap.updateVisibility()
    expect(geometry.instanceCount).toBe(outerCount + 240 ** 2)
    expect(clipmap.grass.visible).toBe(true)
    expect(clipmap.flowers.visible).toBe(true)
    expect(clipmap.flowers.geometry.instanceCount).toBeGreaterThan(600)
    expect(clipmap.grass.material.vertexShader).toContain('uClipTier0')
    expect(clipmap.grass.material.vertexShader).toContain('uClipTier1')
    expect(clipmap.grass.material.vertexShader).toContain('uClipTier2')
    expect(clipmap.grass.material.vertexShader).toContain('clipRoot.w <= 0.0')
    expect(clipmap.grass.material.fragmentShader).toContain('velvetGrazing')
    expect(clipmap.grass.material.fragmentShader).toContain('evalTiledNightLamps')
    clipmap.dispose()
  })
})
