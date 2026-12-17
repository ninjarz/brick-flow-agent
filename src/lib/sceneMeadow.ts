import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute, InstancedMesh, Matrix4,
  MeshBasicMaterial, Sphere, Vector2, Vector3,
} from 'three'
import type { PlacedBrick } from '../types/bricks'
import { getBrickBounds } from './planUtils'
import type { getSceneGridFade } from './sceneGridFade'
import type { MeadowProjectedShade } from './sceneGround'

export type SceneMeadowProps = {
  fade: ReturnType<typeof getSceneGridFade>
  bricks: readonly PlacedBrick[]
  detail?: 'low' | 'medium' | 'high'
  meadowShadows?: MeadowProjectedShade
  openWater?: Pick<Footprint, 'minX' | 'maxX' | 'minZ' | 'maxZ'>
}

const budgets = {
  low:    { grass: 4800, flowers: 140, density: 1.2 },
  medium: { grass: 11200, flowers: 340, density: 2.1 },
  high:   { grass: 19800, flowers: 620, density: 3.1 },
}
const nearCapacity = 3200
const nearRadius = 26
const cellSeed = (i: number, j: number) => Math.imul(i, 0x5f356495) ^ Math.imul(j, 0x6c8e9cf5) ^ 0x1b873593

const tau = Math.PI * 2
const fract = (n: number) => n - Math.floor(n)
const smooth = (n: number) => n * n * (3 - 2 * n)
const ramp = (lo: number, hi: number, value: number) => smooth(Math.min(1, Math.max(0, (value - lo) / (hi - lo))))
const mix = (a: number, b: number, t: number) => a + (b - a) * t

// Match SceneGround's large patches in XZ. Individual blades are a little
// brighter at the tip and cooler at the root, not separate flat green decals.
const fieldHash = (x: number, z: number) => {
  const a = fract(x * .1031), b = fract(z * .1031)
  const d = a * (b + 33.33) + b * (a + 33.33) + a * (a + 33.33)
  return fract((a + b + 2 * d) * (a + d))
}
const fieldNoise = (u: number, v: number) => {
  const i = Math.floor(u), j = Math.floor(v), fx = smooth(fract(u))
  return mix(
    mix(fieldHash(i, j), fieldHash(i + 1, j), fx),
    mix(fieldHash(i, j + 1), fieldHash(i + 1, j + 1), fx),
    smooth(fract(v)),
  )
}

// Rejection at a newly paved spot must not reseed any of its neighbors.
const sample = (seed: number, index: number) => {
  let n = seed + Math.imul(index, 0x9e3779b9)
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d)
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}

function makePlant(flower: boolean) {
  const positions: number[] = [], colors: number[] = [], indices: number[] = []
  const point = (x: number, y: number, z: number, tint: Color) => {
    positions.push(x, y, z)
    colors.push(tint.r, tint.g, tint.b)
    return positions.length / 3 - 1
  }
  if (!flower) {
    // Narrow ribbons grow upright, then curl with the same breeze. Spend
    // the original 11 triangles on bending three leaves instead of spikes.
    const root = new Color(.79, .84, .87), tip = new Color(1.29, 1.20, 1.09)
    const tint = new Color()
    const blade = (x: number, z: number, h: number, lean: number, angle: number, rows: number) => {
      let last = 0
      for (let row = 0; row < rows; row++) {
        const t = row / rows
        const width = .037 * (1 - t * t)
        const dx = Math.cos(angle + t * .45) * width
        const dz = Math.sin(angle + t * .45) * width
        const bend = x + lean * t * t
        tint.lerpColors(root, tip, t)
        const left = point(bend - dx, h * t, z - dz, tint)
        point(bend + dx, h * t, z + dz, tint)
        if (row) indices.push(last, last + 1, left, left, last + 1, left + 1)
        last = left
      }
      indices.push(last, last + 1, point(x + lean, h, z, tip))
    }
    blade(-.17, -.14, .43, .14, -.87, 2)
    blade(.04, .005, .56, .19, .14, 3)
    blade(.19, .17, .35, .10, 1.23, 2)
  } else {
    const stem = new Color('#496c43'), leaf = new Color('#6c8c50')
    const cream = new Color('#ead9a4'), ivory = new Color('#fffae1'), pollen = new Color('#dbab48')
    for (const d of [-1, 1]) {
      const a = point(.013, 0, .013 * d, stem), b = point(-.013, 0, -.013 * d, stem)
      const c = point(.065, .70, .01 * d, stem), e = point(.045, .70, -.01 * d, stem)
      indices.push(a, b, c, b, e, c,
        point(.02, .30, 0, stem), point(.13 * d, .43, -.05, leaf), point(.10 * d, .38, .05, leaf))
    }
    const center = point(.055, .74, 0, pollen)
    for (let k = 0; k < 5; k++) {
      const a = k * tau / 5
      const rim = (r: number, offset: number, y: number, color: Color) =>
        point(.055 + r * Math.cos(a + offset), y, r * Math.sin(a + offset), color)
      const l = rim(.108, -.51, .74, cream), r = rim(.108, .51, .74, ivory)
      const base = rim(.027, 0, .698, cream), tip = rim(.145, 0, .76, ivory)
      indices.push(base, l, r, l, tip, r, center, rim(.05, -tau / 10, .724, pollen), rim(.05, tau / 10, .724, pollen))
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  geometry.setIndex(indices)
  return geometry
}

// Half-stud exclusion raster, coarsened for giant imports. Clip before
// touching cells so even far-away or enormous models cannot grow the mask.
type Footprint = NonNullable<ReturnType<typeof getBrickBounds>>
const groundMask = (footprints: Footprint[], cx: number, cz: number, radius: number) => {
  const pitch = Math.max(.5, radius / 320)
  const side = Math.ceil(2 * radius / pitch) + 1
  const cells = new Uint8Array(side * side)
  const col = (x: number) => Math.floor((x - cx + radius) / pitch)
  const row = (z: number) => Math.floor((z - cz + radius) / pitch)
  for (const b of footprints) {
    const x0 = Math.max(0, col(b.minX - .65)), x1 = Math.min(side - 1, col(b.maxX + .65))
    if (x0 > x1) continue
    const z0 = Math.max(0, row(b.minZ - .65)), z1 = Math.min(side - 1, row(b.maxZ + .65))
    for (let j = z0; j <= z1; j++) cells.fill(1, j * side + x0, j * side + x1 + 1)
  }
  return (x: number, z: number) => cells[row(z) * side + col(x)] === 1
}

// Thin ribbons can be smaller than one CSS pixel in an overview. Collapse
// them gradually into their root instead of leaving high-contrast dark dots.
function tunePlants(material: MeshBasicMaterial, viewportHeight: { value: number }, shade?: MeadowProjectedShade) {
  material.customProgramCacheKey = () => shade ? 'meadow-screen-lod-shade-v2' : 'meadow-screen-lod-v2'
  material.onBeforeCompile = shader => {
    shader.uniforms.uMeadowViewportHeight = viewportHeight
    shader.vertexShader = 'uniform float uMeadowViewportHeight;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vec4 plantRoot = modelViewMatrix * instanceMatrix[3];
      float pixelsPerStud = .5 * uMeadowViewportHeight * abs(projectionMatrix[1][1]) / max(1., -plantRoot.z);
      float bladePixels = .55 * length(instanceMatrix[1].xyz) * pixelsPerStud;
      transformed *= smoothstep(.85, 2.35, bladePixels);
    `)
    if (!shade) return
    // Borrow the ground mask; no new shadow texture or pass.
    Object.assign(shader.uniforms, shade)
    shader.vertexShader = `
      uniform vec3 uMeadowShadeFrame;
      varying vec2 vMeadowShadeUv;
    ` + shader.vertexShader.replace('#include <project_vertex>', `
      #include <project_vertex>
      vec4 plantWorld = modelMatrix * (instanceMatrix * vec4(transformed, 1.0));
      vMeadowShadeUv = (plantWorld.xz - uMeadowShadeFrame.xy) / max(.001, 2.0 * uMeadowShadeFrame.z) + .5;
    `)
    shader.fragmentShader = `
      uniform sampler2D uMeadowShadeMap;
      uniform float uMeadowShadeActive;
      varying vec2 vMeadowShadeUv;
    ` + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      if (uMeadowShadeActive > .5) {
        float shade = textureLod(uMeadowShadeMap, vMeadowShadeUv, 1.0).a;
        diffuseColor.rgb *= mix(vec3(1.0), vec3(.49, .58, .86), shade);
      }
    `)
  }
}

export const isMeadowCloseView = (distance: number, wasClose: boolean) =>
  Number.isFinite(distance) && distance < (wasClose ? 66 : 54)

/** Two draws. The far field is fixed; large low-detail maps reserve a
 * bounded tail in the same grass buffer to bring back detail near the eye. */
export function buildSceneMeadow({ fade, bricks, detail = 'medium', meadowShadows, openWater }: SceneMeadowProps) {
  const { centerX: cx, centerZ: cz, start, end } = fade
  const budget = budgets[detail]
  const radius = start + (end - start) * .72
  const enrich = detail === 'low' && start >= 48
  const footprints = bricks.map(getBrickBounds).filter((b): b is Footprint => !!b && b.minY <= 1.2 && b.maxY >= 0)
  if (openWater) footprints.push({ ...openWater, minY: 0, maxY: .4 })
  const blocked = groundMask(footprints, cx, cz, radius)
  const material = new MeshBasicMaterial({ vertexColors: true, side: DoubleSide, toneMapped: false })
  const viewportHeight = { value: 1 }
  const rendererSize = new Vector2()
  tunePlants(material, viewportHeight, meadowShadows)
  const makeBatch = (name: 'grass' | 'flowers') => {
    const extra = name === 'grass' && enrich ? nearCapacity : 0
    const mesh = new InstancedMesh(makePlant(name === 'flowers'), material, budget[name] + extra)
    mesh.name = 'scene-meadow-' + name
    mesh.raycast = () => {}
    mesh.onBeforeRender = renderer => { viewportHeight.value = renderer.getSize(rendererSize).y }
    mesh.boundingSphere = new Sphere(new Vector3(cx, 0, cz), radius + 2)
    mesh.count = 0
    return mesh
  }
  const grass = makeBatch('grass'), flowers = makeBatch('flowers')
  const cool = new Color('#52804e'), warm = new Color('#90b162'), tint = new Color()
  const transform = new Matrix4(), stretch = new Vector3()
  const weight = (x: number, z: number, mask = blocked) => {
    const distance = Math.hypot(x - cx, z - cz)
    if (distance >= radius || mask(x, z)) return 0
    return distance < start ? 1 : smooth((radius - distance) / (radius - start))
  }

  const scatter = (
    i: number, j: number, spacing: number, amount: number, limit: number, offset: number,
    density: (x: number, z: number) => number,
  ) => {
    const seed = cellSeed(i, j)
    const count = Math.floor(amount + sample(seed, 3))
    for (let k = 0; k < count && grass.count < limit; k++) {
      const n = 8 * k + offset
      const x = spacing * (i + sample(seed, n))
      const z = spacing * (j + sample(seed, n + 1))
      const fadeOut = density(x, z)
      if (!fadeOut) continue
      const moss = fieldNoise(x * .31 + 4.3, z * .31 + 11.2)
      const dry = ramp(.59, .83, fieldNoise(x * .15 + 37, z * .15 + 11) * .71 + moss * .29)
      const growth = ramp(.24, .74, moss * .61 + fieldNoise(x * .81 + 9.4, z * .81 + 4.5) * .39)
      if (sample(seed, n + 2) >= fadeOut * (.2 + .8 * growth) * (1 - dry * .7)) continue

      const broad = fieldNoise(x * .085 + 8.7, z * .085 + 4)
      const banks = fieldNoise((x + z * .28) * .039 + 21, (z - x * .28) * .039 + 14)
      const sun = ramp(.14, .84, broad * .47 + banks * .34 + moss * .19)
      // Nearby blades share a gentle lean but not height or spacing.
      const angle = (broad - .5) * 1.9 + (moss - .5) * .85 + (sample(seed, n + 3) - .5) * .72
      const height = (.4 + .63 * growth) * (.75 + .39 * sample(seed, n + 4)) * fadeOut
      stretch.set(.61 + .56 * sample(seed, n + 5), height, .65 + .52 * sample(seed, n + 6))
      transform.makeRotationY(angle).scale(stretch).setPosition(x, 0, z)
      grass.setMatrixAt(grass.count, transform)
      grass.setColorAt(grass.count++, tint.lerpColors(cool, warm, sun).multiplyScalar(.94 + .12 * sample(seed, n + 7)))
    }
  }

  // Each tile has its own progressive sequence of positions. Scenes with a radius
  // of up to 192 studs keep the same world seeds. Above that,
  // double cell size as needed to bound iteration, even on huge imports.
  const size = 6 * Math.max(1, 2 ** Math.ceil(Math.log2(radius / 192)))
  const share = size * size / (Math.PI * ((start + radius) * .5) ** 2)
  // Oversample, then thin by moisture. Tile boundaries only bound the
  // amount of work; no repeated lattice or per-tile tint survives.
  const tufts = Math.min(budget.density * size * size * 1.5, budget.grass * share * 1.46)
  const blossoms = Math.min(.16, budget.flowers * share * .105)
  for (let i = Math.floor((cx - radius) / size); i <= Math.floor((cx + radius) / size); i++) {
    for (let j = Math.floor((cz - radius) / size); j <= Math.floor((cz + radius) / size); j++) {
      const seed = cellSeed(i, j)
      scatter(i, j, size, tufts, budget.grass, 100, weight)

      if (sample(seed, 4) >= blossoms) continue
      const x = size * (i + sample(seed, 5)), z = size * (j + sample(seed, 6))
      const groupSize = 5 + Math.floor(sample(seed, 7) * 6)
      for (let k = 0; k < groupSize && flowers.count < budget.flowers; k++) {
        const angle = 2.4 * k + tau * sample(seed, 8) + sample(seed, k + 10) * .78
        const spread = (.42 + .35 * sample(seed, k + 20)) * Math.sqrt(k)
        const px = x + Math.cos(angle) * spread
        const pz = z + Math.sin(angle) * spread * .68
        if (weight(px, pz) < .6) continue
        const scale = .78 + sample(seed, k + 30) * .29
        transform.makeRotationY(angle).scale(stretch.setScalar(scale)).setPosition(px, 0, pz)
        flowers.setMatrixAt(flowers.count++, transform)
      }
    }
  }
  grass.visible = grass.count > 0
  flowers.visible = flowers.count > 0
  const globalCount = grass.count
  let anchorX = NaN, anchorZ = NaN
  const focus = (x: number, z: number, close = true) => {
    if (!close) {
      if (Number.isNaN(anchorX)) return false
      anchorX = anchorZ = NaN
      grass.count = globalCount
      grass.visible = globalCount > 0
      return true
    }
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false
    // Four-stud snap with a small dead band prevents flicker at a seam.
    if (Math.abs(x - anchorX) < 2.65 && Math.abs(z - anchorZ) < 2.65) return false
    anchorX = Math.round(x / 4) * 4
    anchorZ = Math.round(z / 4) * 4
    grass.count = globalCount
    if (Math.hypot(anchorX - cx, anchorZ - cz) < radius + nearRadius) {
      // A continent-sized import may use coarse global cells. Only rebuild
      // its small exclusion window; never rescan brick geometry on a pan.
      const mask = radius > 160 ? groundMask(footprints, anchorX, anchorZ, nearRadius) : blocked
      const nearby = (px: number, pz: number) => {
        const distance = Math.hypot(px - anchorX, pz - anchorZ)
        return distance >= nearRadius ? 0 : (1 - ramp(14, nearRadius, distance)) * weight(px, pz, mask)
      }
      for (let i = Math.floor((anchorX - nearRadius) / 6); i <= Math.floor((anchorX + nearRadius) / 6); i++) {
        for (let j = Math.floor((anchorZ - nearRadius) / 6); j <= Math.floor((anchorZ + nearRadius) / 6); j++) {
          // Same world seed but a disjoint sample interval from distant grass.
          scatter(i, j, 6, 132, globalCount + nearCapacity, 8192, nearby)
        }
      }
    }
    grass.visible = grass.count > 0
    const count = grass.count - globalCount
    if (count) {
      for (const attribute of [grass.instanceMatrix, grass.instanceColor!]) {
        attribute.clearUpdateRanges()
        attribute.addUpdateRange(globalCount * attribute.itemSize, count * attribute.itemSize)
        attribute.needsUpdate = true
      }
    }
    return true
  }
  return { grass, flowers, focus: enrich ? focus : undefined, dispose() {
    for (const mesh of [grass, flowers]) {
      mesh.removeFromParent()
      mesh.dispose()
      mesh.geometry.dispose()
    }
    material.dispose()
  } }
}
