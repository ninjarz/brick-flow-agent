import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute, InstancedMesh, Matrix4,
  MeshBasicMaterial, Sphere, Vector2, Vector3,
} from 'three'
import type { PlacedBrick } from '../types/bricks'
import type { WorldEntity } from '../types/world'
import { getBrickBounds } from './planUtils'
import type { getSceneGridFade } from './sceneGridFade'
import {
  MAX_MEADOW_ACTORS,
  MEADOW_WIND_GLSL,
  type MeadowEnvironmentUniforms,
  type MeadowProjectedShade,
} from './sceneGround'
import { TILED_NIGHT_LAMP_GLSL, type LanternLightRigUniforms } from '../components/scene/useBrickLighting'

export type SceneMeadowProps = {
  fade: ReturnType<typeof getSceneGridFade>
  bricks: readonly PlacedBrick[]
  detail?: 'low' | 'medium' | 'high'
  meadowShadows?: MeadowProjectedShade
  meadowEnv?: MeadowEnvironmentUniforms
  lanternRig?: LanternLightRigUniforms
  worldEntities?: readonly WorldEntity[]
  controlledEntityId?: string
  openWater?: Pick<Footprint, 'minX' | 'maxX' | 'minZ' | 'maxZ'>
}

const budgets = {
  low:    { grass: 4800, flowers: 140, density: 1.2, nearCapacity: 3200, nearRadius: 26, nearAmount: 118 },
  medium: { grass: 11200, flowers: 340, density: 2.1, nearCapacity: 9000, nearRadius: 72, nearAmount: 68 },
  high:   { grass: 19800, flowers: 620, density: 3.1, nearCapacity: 9000, nearRadius: 72, nearAmount: 72 },
}
const nearFlowerCapacity = 360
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

// Harmonious Tiny Glade storybook wildflower cluster tints (applied via instanceColor, 0 extra draw calls).
const wildflowerPalette = [
  new Color('#fffdf0'), // warm daisy ivory
  new Color('#ffe582'), // sunlit buttercup gold
  new Color('#ffccd8'), // soft clover blush
  new Color('#c8dcff'), // pale sky periwinkle
  new Color('#e2ceff'), // meadow lavender
]

function makePlant(flower: boolean) {
  const positions: number[] = [], colors: number[] = [], indices: number[] = []
  const point = (x: number, y: number, z: number, tint: Color) => {
    positions.push(x, y, z)
    colors.push(tint.r, tint.g, tint.b)
    return positions.length / 3 - 1
  }
  if (!flower) {
    // Lush painterly curved ribbons (11 triangles total across 3 blades) with
    // deep mossy root AO blending into the turf and warm spring-chartreuse tips
    // kept in-gamut so sunlit backlit blades never clip to chalky white.
    const root = new Color(.46, .60, .50), tip = new Color(1.06, 1.12, .74)
    const tint = new Color()
    const blade = (x: number, z: number, h: number, lean: number, angle: number, rows: number, baseWidth: number) => {
      let last = 0
      for (let row = 0; row < rows; row++) {
        const t = row / rows
        const width = baseWidth * (1 - t * t * .88)
        const dx = Math.cos(angle + t * .42) * width
        const dz = Math.sin(angle + t * .42) * width
        const bend = x + lean * t * t
        tint.lerpColors(root, tip, Math.pow(t, 0.85))
        const left = point(bend - dx, h * t, z - dz, tint)
        point(bend + dx, h * t, z + dz, tint)
        if (row) indices.push(last, last + 1, left, left, last + 1, left + 1)
        last = left
      }
      indices.push(last, last + 1, point(x + lean, h, z, tip))
    }
    blade(-.20, -.15, .58, .18, -.87, 2, .088)
    blade(.03, .01, .78, .24, .14, 3, .096)
    blade(.21, .18, .48, .14, 1.23, 2, .082)
  } else {
    const stem = new Color('#4d7344'), leaf = new Color('#749854')
    const cream = new Color('#f6f0dc'), ivory = new Color('#ffffff'), pollen = new Color('#e8b848')
    for (const d of [-1, 1]) {
      const a = point(.016, 0, .016 * d, stem), b = point(-.016, 0, -.016 * d, stem)
      const c = point(.072, .78, .012 * d, stem), e = point(.050, .78, -.012 * d, stem)
      indices.push(a, b, c, b, e, c,
        point(.024, .34, 0, stem), point(.15 * d, .48, -.055, leaf), point(.11 * d, .42, .055, leaf))
    }
    const center = point(.062, .83, 0, pollen)
    for (let k = 0; k < 5; k++) {
      const a = k * tau / 5
      const rim = (r: number, offset: number, y: number, color: Color) =>
        point(.062 + r * Math.cos(a + offset), y, r * Math.sin(a + offset), color)
      const l = rim(.128, -.51, .825, cream), r = rim(.128, .51, .825, ivory)
      const base = rim(.032, 0, .78, cream), tip = rim(.175, 0, .85, ivory)
      indices.push(base, l, r, l, tip, r, center, rim(.058, -tau / 10, .812, pollen), rim(.058, tau / 10, .812, pollen))
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  geometry.setIndex(indices)
  return geometry
}

// Half-stud exclusion raster, coarsened for giant imports. Marks blocked footprints (1)
// and an outer foundation skirt ring (2) so grass hugs building walls taller & lusher.
type Footprint = NonNullable<ReturnType<typeof getBrickBounds>>
const groundMask = (footprints: Footprint[], cx: number, cz: number, radius: number) => {
  const pitch = Math.max(.5, radius / 320)
  const side = Math.ceil(2 * radius / pitch) + 1
  const cells = new Uint8Array(side * side)
  const col = (x: number) => Math.floor((x - cx + radius) / pitch)
  const row = (z: number) => Math.floor((z - cz + radius) / pitch)
  const borderCells = Math.max(1, Math.round(2.4 / pitch))
  for (const b of footprints) {
    const bx0 = Math.max(0, col(b.minX - .65) - borderCells), bx1 = Math.min(side - 1, col(b.maxX + .65) + borderCells)
    const bz0 = Math.max(0, row(b.minZ - .65) - borderCells), bz1 = Math.min(side - 1, row(b.maxZ + .65) + borderCells)
    if (bx0 <= bx1 && bz0 <= bz1) {
      for (let j = bz0; j <= bz1; j++) {
        const startIdx = j * side
        for (let i = bx0; i <= bx1; i++) {
          if (cells[startIdx + i] === 0) cells[startIdx + i] = 2
        }
      }
    }
    const x0 = Math.max(0, col(b.minX - .65)), x1 = Math.min(side - 1, col(b.maxX + .65))
    if (x0 > x1) continue
    const z0 = Math.max(0, row(b.minZ - .65)), z1 = Math.min(side - 1, row(b.maxZ + .65))
    for (let j = z0; j <= z1; j++) cells.fill(1, j * side + x0, j * side + x1 + 1)
  }
  const blocked = (x: number, z: number) => {
    const r = row(z), c = col(x)
    return r >= 0 && r < side && c >= 0 && c < side && cells[r * side + c] === 1
  }
  const nearEdge = (x: number, z: number) => {
    const r = row(z), c = col(x)
    return r >= 0 && r < side && c >= 0 && c < side && cells[r * side + c] === 2
  }
  return { blocked, nearEdge }
}

// Thin ribbons can be smaller than one CSS pixel in an overview. Collapse
// them gradually into their root instead of leaving high-contrast dark dots.
function tunePlants(
  material: MeshBasicMaterial,
  viewportHeight: { value: number },
  shade?: MeadowProjectedShade,
  meadowEnv?: MeadowEnvironmentUniforms,
  lanternRig?: LanternLightRigUniforms,
  globalCountUniform?: { value: number },
  fadeRangeUniform?: { value: Vector2 },
) {
  const key = 'meadow-wind-v5'
    + (shade ? '-shade' : '')
    + (meadowEnv ? '-env' : '')
    + (lanternRig ? '-lamp' : '')
  material.customProgramCacheKey = () => key
  material.onBeforeCompile = shader => {
    shader.uniforms.uMeadowViewportHeight = viewportHeight
    const vertexHeaders: string[] = ['uniform float uMeadowViewportHeight;']
    const fragHeaders: string[] = []

    if (meadowEnv) {
      shader.uniforms.uMeadowTime = meadowEnv.uMeadowTime
      shader.uniforms.uMeadowWindStrength = meadowEnv.uMeadowWindStrength
      shader.uniforms.uMeadowSunDir = meadowEnv.uMeadowSunDir
      shader.uniforms.uMeadowSunColor = meadowEnv.uMeadowSunColor
      shader.uniforms.uMeadowAmbientColor = meadowEnv.uMeadowAmbientColor
      shader.uniforms.uMeadowShadowTint = meadowEnv.uMeadowShadowTint
      shader.uniforms.uMeadowHorizonColor = meadowEnv.uMeadowHorizonColor
      shader.uniforms.uMeadowBacklight = meadowEnv.uMeadowBacklight
      shader.uniforms.uMeadowGroundBrightness = meadowEnv.uMeadowGroundBrightness
      shader.uniforms.uMeadowLiveFocus = meadowEnv.uMeadowLiveFocus
      shader.uniforms.uMeadowGlobalCount = globalCountUniform ?? { value: 999999 }
      shader.uniforms.uMeadowDistFade = fadeRangeUniform ?? { value: new Vector2(140, 260) }
      shader.uniforms.uMeadowCursor = meadowEnv.uMeadowCursor
      shader.uniforms.uMeadowActors = meadowEnv.uMeadowActors
      shader.uniforms.uMeadowActorCount = meadowEnv.uMeadowActorCount

      vertexHeaders.push(`
        uniform float uMeadowTime;
        uniform float uMeadowWindStrength;
        uniform vec4 uMeadowLiveFocus;
        uniform int uMeadowGlobalCount;
        uniform vec2 uMeadowDistFade;
        uniform vec4 uMeadowCursor;
        uniform vec4 uMeadowActors[${MAX_MEADOW_ACTORS}];
        uniform int uMeadowActorCount;
        varying float vMeadowTip;
        varying float vMeadowFade;
        varying float vMeadowWindGust;
        varying vec3 vPlantWorldPos;
        ${MEADOW_WIND_GLSL}
      `)
      fragHeaders.push(`
        uniform vec3 uMeadowSunDir;
        uniform vec3 uMeadowSunColor;
        uniform vec3 uMeadowAmbientColor;
        uniform vec3 uMeadowShadowTint;
        uniform vec3 uMeadowHorizonColor;
        uniform float uMeadowBacklight;
        uniform float uMeadowGroundBrightness;
        varying float vMeadowTip;
        varying float vMeadowFade;
        varying float vMeadowWindGust;
        varying vec3 vPlantWorldPos;
      `)
    }

    if (lanternRig) {
      shader.uniforms.uLanternGlow = lanternRig.uLanternGlow
      shader.uniforms.uLampCount = lanternRig.uLampCount
      shader.uniforms.uLampDataTex = lanternRig.uLampDataTex
      shader.uniforms.uLampGridTex = lanternRig.uLampGridTex
      shader.uniforms.uLampGridOrigin = lanternRig.uLampGridOrigin
      shader.uniforms.uLampGridSize = lanternRig.uLampGridSize
      shader.uniforms.uLampGridInvCell = lanternRig.uLampGridInvCell
      if (!meadowEnv) {
        vertexHeaders.push('varying vec3 vPlantWorldPos;')
        fragHeaders.push('varying vec3 vPlantWorldPos;')
      }
      fragHeaders.push(TILED_NIGHT_LAMP_GLSL)
    }

    if (shade) {
      Object.assign(shader.uniforms, shade)
      vertexHeaders.push(`
        uniform vec3 uMeadowShadeFrame;
        varying vec2 vMeadowShadeUv;
      `)
      fragHeaders.push(`
        uniform sampler2D uMeadowShadeMap;
        uniform float uMeadowShadeActive;
        varying vec2 vMeadowShadeUv;
      `)
    }

    const beginPatch = meadowEnv ? `
      #include <begin_vertex>
      vec4 plantRoot = modelViewMatrix * instanceMatrix[3];
      float pixelsPerStud = .5 * uMeadowViewportHeight * abs(projectionMatrix[1][1]) / max(1., -plantRoot.z);
      float bladePixels = .55 * length(instanceMatrix[1].xyz) * pixelsPerStud;
      float lodScale = smoothstep(.85, 2.35, bladePixels);

      vec3 rootWorld = (modelMatrix * instanceMatrix[3]).xyz;
      float camDist = length(rootWorld - cameraPosition);
      // Gently fatten and lift tufts at mid/district distances (30..160 studs) so
      // blades stay lush and legible across large worlds instead of becoming sub-pixel hairlines.
      float distFatten = 1.0 + smoothstep(26.0, 155.0, camDist) * 1.25;
      float distLift = 1.0 + smoothstep(32.0, 160.0, camDist) * 0.45;
      float compensatedBladePixels = bladePixels * distLift;
      float smoothLod = max(lodScale, smoothstep(.65, 2.0, compensatedBladePixels));

      // Silky radial + camera-zoom fade-in/out for near-camera instances AND smooth
      // far-distance dissolve for global grass so far views never show a stark ring.
      float globalDistFade = 1.0 - smoothstep(uMeadowDistFade.x, uMeadowDistFade.y, camDist);
      float nearFade = 1.0;
      if (gl_InstanceID >= uMeadowGlobalCount && uMeadowLiveFocus.w > 0.5) {
        float focusDist = length(rootWorld.xz - uMeadowLiveFocus.xy);
        float radialFade = 1.0 - smoothstep(uMeadowLiveFocus.w * 0.62, uMeadowLiveFocus.w, focusDist);
        nearFade = radialFade * clamp(uMeadowLiveFocus.z, 0.0, 1.0);
      }
      float totalScale = smoothLod * nearFade * globalDistFade;
      float xzScale = sqrt(max(0.0, totalScale)) * distFatten;
      transformed.x *= xzScale;
      transformed.z *= xzScale;
      transformed.y *= totalScale * distLift;

      float tipFactor = clamp(position.y / 0.72, 0.0, 1.3);
      float bendWeight = tipFactor * tipFactor * totalScale;
      vMeadowTip = clamp(tipFactor, 0.0, 1.0);
      vMeadowFade = totalScale;

      // Rolling diagonal wind waves + crisp high-frequency flutter.
      vec2 wind = meadowWindSample(rootWorld.xz, uMeadowTime);
      vMeadowWindGust = wind.x * uMeadowWindStrength;
      vec2 windDir = vec2(0.84, 0.54);
      vec2 windCross = vec2(-0.54, 0.84);
      float gustPush = (0.14 + 0.54 * wind.x) * uMeadowWindStrength;
      float flutterPush = (wind.y - 0.5) * 0.15 * uMeadowWindStrength;
      vec2 worldDisp = windDir * gustPush + windCross * flutterPush;

      // Interactive Tiny Glade mouse-cursor parting.
      if (uMeadowCursor.w > 0.005) {
        vec2 fromCursor = rootWorld.xz - uMeadowCursor.xz;
        float cDist = length(fromCursor);
        if (cDist < 3.6) {
          float cPush = (1.0 - smoothstep(0.25, 3.6, cDist)) * uMeadowCursor.w * 0.85;
          vec2 cDir = cDist > 0.01 ? fromCursor / cDist : windDir;
          worldDisp += cDir * cPush;
        }
      }

      // World characters gently part the grass as they walk or stand in the meadow.
      for (int i = 0; i < ${MAX_MEADOW_ACTORS}; i++) {
        if (i >= uMeadowActorCount) break;
        vec4 actor = uMeadowActors[i];
        vec2 fromActor = rootWorld.xz - actor.xz;
        float aDist = length(fromActor);
        if (aDist < actor.w && actor.w > 0.1) {
          float aPush = (1.0 - smoothstep(0.15, actor.w, aDist)) * 0.92;
          vec2 aDir = aDist > 0.01 ? fromActor / aDist : windDir;
          worldDisp += aDir * aPush;
        }
      }

      // View-aligned micro-widening keeps oblique blades plush instead of razor-thin.
      vec3 camRightWorld = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
      float lateralSign = sign(position.x);
      vec2 widen = camRightWorld.xz * (lateralSign * (0.024 * distFatten) * (1.0 - vMeadowTip * 0.65) * totalScale);
      worldDisp += widen;

      // Convert world XZ bend into instance-local space (ignoring root translation) and arc height down slightly.
      mat3 instRotScale = mat3(instanceMatrix);
      float invScaleX = 1.0 / max(0.05, dot(instRotScale[0], instRotScale[0]));
      float invScaleZ = 1.0 / max(0.05, dot(instRotScale[2], instRotScale[2]));
      vec3 worldBend3 = vec3(worldDisp.x, 0.0, worldDisp.y) * bendWeight;
      transformed.x += dot(worldBend3, instRotScale[0]) * invScaleX;
      transformed.z += dot(worldBend3, instRotScale[2]) * invScaleZ;
      transformed.y -= min(0.24, length(worldDisp) * 0.22) * bendWeight;
    ` : `
      #include <begin_vertex>
      vec4 plantRoot = modelViewMatrix * instanceMatrix[3];
      float pixelsPerStud = .5 * uMeadowViewportHeight * abs(projectionMatrix[1][1]) / max(1., -plantRoot.z);
      float bladePixels = .55 * length(instanceMatrix[1].xyz) * pixelsPerStud;
      transformed *= smoothstep(.85, 2.35, bladePixels);
    `

    const projectPatch = (shade || meadowEnv || lanternRig) ? `
      #include <project_vertex>
      vec4 plantWorld = modelMatrix * (instanceMatrix * vec4(transformed, 1.0));
      ${(meadowEnv || lanternRig) ? 'vPlantWorldPos = plantWorld.xyz;' : ''}
      ${shade ? 'vMeadowShadeUv = (plantWorld.xz - uMeadowShadeFrame.xy) / max(.001, 2.0 * uMeadowShadeFrame.z) + .5;' : ''}
    ` : '#include <project_vertex>'

    let colorPatch = '#include <color_fragment>'
    if (meadowEnv) {
      colorPatch += `
        // Smoothly attenuate tip lift as a blade fades into the turf so emergence is seamless.
        float tipPresence = vMeadowTip * smoothstep(0.05, 0.80, vMeadowFade);
        vec3 bladeLight = mix(uMeadowAmbientColor, uMeadowSunColor, 0.28 + 0.72 * tipPresence);
        diffuseColor.rgb = mix(diffuseColor.rgb * bladeLight * 1.04, diffuseColor.rgb, uMeadowGroundBrightness * 0.44);
        diffuseColor.rgb *= mix(0.42, 1.0, uMeadowGroundBrightness);

        // Hue-preserving golden-chartreuse wind-wave shimmer (avoids chalky white washout).
        vec3 windCrest = mix(vec3(0.62, 0.80, 0.26), uMeadowSunColor, 0.20);
        diffuseColor.rgb = mix(diffuseColor.rgb, max(diffuseColor.rgb, windCrest), vMeadowWindGust * tipPresence * 0.28 * uMeadowGroundBrightness);

        // Warm golden-chartreuse backlit subsurface translucency with soft highlight shoulder
        // so grazing backlit views stay lush emerald-gold and never blow out to white.
        vec3 plantViewDir = normalize(vPlantWorldPos - cameraPosition);
        float sss = pow(max(0.0, dot(plantViewDir, -uMeadowSunDir)), 3.2);
        diffuseColor.rgb += vec3(0.62, 0.74, 0.16) * (sss * tipPresence * uMeadowBacklight * 0.26 * uMeadowGroundBrightness);
        diffuseColor.rgb = diffuseColor.rgb / (vec3(1.0) + max(vec3(0.0), diffuseColor.rgb - vec3(0.76)) * 1.15);
      `
    }
    if (shade) {
      colorPatch += `
        if (uMeadowShadeActive > .5) {
          float shade = textureLod(uMeadowShadeMap, vMeadowShadeUv, 1.0).a;
          diffuseColor.rgb *= mix(vec3(1.0), vec3(.49, .58, .86), shade);
        }
      `
    }
    if (lanternRig) {
      colorPatch += `
        if (uLanternGlow > 0.001 && uLampCount > 0) {
          vec3 warmRaw = evalTiledNightLamps(vPlantWorldPos + vec3(0.0, 0.25, 0.0), vec3(0.0, 1.0, 0.0), 0.58);
          vec3 cappedWarm = warmRaw / (vec3(1.0) + warmRaw * 0.32);
          diffuseColor.rgb += (diffuseColor.rgb + vec3(0.09, 0.065, 0.032)) * cappedWarm * (1.90 * min(1.5, uLanternGlow));
        }
      `
    }
    if (meadowEnv) {
      colorPatch += `
        float plantDist = length(cameraPosition.xz - vPlantWorldPos.xz);
        float plantAerial = smoothstep(72.0, 220.0, plantDist);
        diffuseColor.rgb = mix(diffuseColor.rgb, uMeadowHorizonColor, plantAerial * 0.35);
      `
    }

    shader.vertexShader = vertexHeaders.join('\n') + '\n' + shader.vertexShader
      .replace('#include <begin_vertex>', beginPatch)
      .replace('#include <project_vertex>', projectPatch)

    if (fragHeaders.length > 0 || colorPatch !== '#include <color_fragment>') {
      shader.fragmentShader = fragHeaders.join('\n') + '\n' + shader.fragmentShader
        .replace('#include <color_fragment>', colorPatch)
    }
  }
}

export const isMeadowCloseView = (distance: number, wasClose: boolean) =>
  Number.isFinite(distance) && distance < (wasClose ? 66 : 54)

/** Two draws. The far field is fixed; large maps reserve a bounded tail
 * in the same grass buffer to bring lush dense blades near the eye. */
export function buildSceneMeadow({ fade, bricks, detail = 'medium', meadowShadows, meadowEnv, lanternRig, openWater }: SceneMeadowProps) {
  const { centerX: cx, centerZ: cz, start, end } = fade
  const budget = budgets[detail]
  const nearCapacity = budget.nearCapacity
  const nearRadius = budget.nearRadius
  const radius = start + (end - start) * .72
  const enrich = start >= 48
  const footprints = bricks.map(getBrickBounds).filter((b): b is Footprint => !!b && b.minY <= 1.2 && b.maxY >= 0)
  if (openWater) footprints.push({ ...openWater, minY: 0, maxY: .4 })
  const globalMask = groundMask(footprints, cx, cz, radius)
  const material = new MeshBasicMaterial({ vertexColors: true, side: DoubleSide, toneMapped: false })
  const viewportHeight = { value: 1 }
  const globalCountUniform = { value: 999999 }
  // Large worlds keep lush grass visible across scenic district views (up to ~250 studs);
  // tiny starter scenes dissolve global grass smoothly before max orbit zoom-out.
  const fadeRangeUniform = { value: enrich ? new Vector2(150, 265) : new Vector2(54, 112) }
  const rendererSize = new Vector2()
  tunePlants(material, viewportHeight, meadowShadows, meadowEnv, lanternRig, globalCountUniform, fadeRangeUniform)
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
  // Optional near-camera 3D wildflower clusters (uses its own mesh with globalCount=0
  // so every near bloom fades in/out radially & by zoom in lockstep with the grass).
  let nearFlowerMaterial: MeshBasicMaterial | undefined
  let nearFlowers: InstancedMesh | undefined
  if (enrich && meadowEnv) {
    nearFlowerMaterial = new MeshBasicMaterial({ vertexColors: true, side: DoubleSide, toneMapped: false })
    tunePlants(nearFlowerMaterial, viewportHeight, meadowShadows, meadowEnv, lanternRig, { value: 0 }, fadeRangeUniform)
    nearFlowers = new InstancedMesh(flowers.geometry, nearFlowerMaterial, nearFlowerCapacity)
    nearFlowers.name = 'scene-meadow-near-flowers'
    nearFlowers.raycast = () => {}
    nearFlowers.onBeforeRender = renderer => { viewportHeight.value = renderer.getSize(rendererSize).y }
    nearFlowers.boundingSphere = new Sphere(new Vector3(cx, 0, cz), radius + 2)
    nearFlowers.setColorAt(0, new Color('#ffffff'))
    nearFlowers.count = 0
    nearFlowers.visible = false
  }
  const cool = new Color('#3b7444'), warm = new Color('#8eb84a'), tint = new Color()
  const transform = new Matrix4(), stretch = new Vector3()
  const weight = (x: number, z: number, mask = globalMask.blocked) => {
    const distance = Math.hypot(x - cx, z - cz)
    if (distance >= radius || mask(x, z)) return 0
    return distance < start ? 1 : smooth((radius - distance) / (radius - start))
  }

  const scatter = (
    i: number, j: number, spacing: number, amount: number, limit: number, offset: number,
    density: (x: number, z: number) => number,
    edgeCheck: (x: number, z: number) => boolean,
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
      const hugsWall = edgeCheck(x, z)
      if (sample(seed, n + 2) >= fadeOut * (.24 + .76 * growth) * (1 - dry * .65) * (hugsWall ? 1.25 : 1)) continue

      const broad = fieldNoise(x * .085 + 8.7, z * .085 + 4)
      const banks = fieldNoise((x + z * .28) * .039 + 21, (z - x * .28) * .039 + 14)
      const sun = ramp(.14, .84, broad * .47 + banks * .34 + moss * .19)
      // Nearby blades share a gentle lean but not height or spacing.
      const angle = (broad - .5) * 1.9 + (moss - .5) * .85 + (sample(seed, n + 3) - .5) * .72
      const height = (.46 + .68 * growth) * (.76 + .40 * sample(seed, n + 4)) * fadeOut * (hugsWall ? 1.24 : 1)
      stretch.set(.68 + .58 * sample(seed, n + 5), height, .70 + .54 * sample(seed, n + 6))
      transform.makeRotationY(angle).scale(stretch).setPosition(x, 0, z)
      grass.setMatrixAt(grass.count, transform)
      grass.setColorAt(grass.count++, tint.lerpColors(cool, warm, sun).multiplyScalar(.93 + .14 * sample(seed, n + 7)))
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
  const blossoms = Math.min(.18, budget.flowers * share * .115)
  for (let i = Math.floor((cx - radius) / size); i <= Math.floor((cx + radius) / size); i++) {
    for (let j = Math.floor((cz - radius) / size); j <= Math.floor((cz + radius) / size); j++) {
      const seed = cellSeed(i, j)
      scatter(i, j, size, tufts, budget.grass, 100, weight, globalMask.nearEdge)

      if (sample(seed, 4) >= blossoms) continue
      const x = size * (i + sample(seed, 5)), z = size * (j + sample(seed, 6))
      const groupSize = 5 + Math.floor(sample(seed, 7) * 6)
      const clusterColor = wildflowerPalette[Math.floor(sample(seed, 9) * wildflowerPalette.length) % wildflowerPalette.length]
      for (let k = 0; k < groupSize && flowers.count < budget.flowers; k++) {
        const angle = 2.4 * k + tau * sample(seed, 8) + sample(seed, k + 10) * .78
        const spread = (.42 + .35 * sample(seed, k + 20)) * Math.sqrt(k)
        const px = x + Math.cos(angle) * spread
        const pz = z + Math.sin(angle) * spread * .68
        if (weight(px, pz) < .6) continue
        const scale = .96 + sample(seed, k + 30) * .38
        transform.makeRotationY(angle).scale(stretch.setScalar(scale)).setPosition(px, 0, pz)
        flowers.setMatrixAt(flowers.count, transform)
        flowers.setColorAt(flowers.count++, tint.copy(clusterColor).multiplyScalar(.92 + .14 * sample(seed, k + 40)))
      }
    }
  }
  grass.visible = grass.count > 0
  flowers.visible = flowers.count > 0
  const globalCount = grass.count
  globalCountUniform.value = globalCount
  let anchorX = NaN, anchorZ = NaN
  const focus = (x: number, z: number, close = true) => {
    if (!close) {
      if (Number.isNaN(anchorX)) return false
      anchorX = anchorZ = NaN
      grass.count = globalCount
      grass.visible = globalCount > 0
      if (nearFlowers) {
        nearFlowers.count = 0
        nearFlowers.visible = false
      }
      return true
    }
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false
    // Four-stud snap with a small dead band prevents flicker at a seam.
    if (Math.abs(x - anchorX) < 2.65 && Math.abs(z - anchorZ) < 2.65) return false
    anchorX = Math.round(x / 4) * 4
    anchorZ = Math.round(z / 4) * 4
    grass.count = globalCount
    if (nearFlowers) nearFlowers.count = 0
    if (Math.hypot(anchorX - cx, anchorZ - cz) < radius + nearRadius) {
      // A continent-sized import may use coarse global cells. Only rebuild
      // its small exclusion window; never rescan brick geometry on a pan.
      const localMask = radius > 160 ? groundMask(footprints, anchorX, anchorZ, nearRadius) : globalMask
      const fadeStart = nearRadius * 0.56
      const nearby = (px: number, pz: number) => {
        const distance = Math.hypot(px - anchorX, pz - anchorZ)
        return distance >= nearRadius ? 0 : (1 - ramp(fadeStart, nearRadius, distance)) * weight(px, pz, localMask.blocked)
      }
      const cellStep = nearRadius > 40 ? 8 : 6
      for (let i = Math.floor((anchorX - nearRadius) / cellStep); i <= Math.floor((anchorX + nearRadius) / cellStep); i++) {
        for (let j = Math.floor((anchorZ - nearRadius) / cellStep); j <= Math.floor((anchorZ + nearRadius) / cellStep); j++) {
          // Same world seed but a disjoint sample interval from distant grass.
          const cellMidDist = Math.hypot((i + 0.5) * cellStep - anchorX, (j + 0.5) * cellStep - anchorZ)
          const cellDensity = cellStep === 8 && cellMidDist < 38 ? budget.nearAmount * 1.32 : budget.nearAmount
          scatter(i, j, cellStep, cellDensity, globalCount + nearCapacity, 8192, nearby, localMask.nearEdge)

          if (nearFlowers && nearFlowers.count < nearFlowerCapacity) {
            const seed = cellSeed(i, j)
            if (sample(seed, 512) < 0.24) {
              const fx = cellStep * (i + sample(seed, 513))
              const fz = cellStep * (j + sample(seed, 514))
              const groupSize = 3 + Math.floor(sample(seed, 515) * 4)
              const clusterColor = wildflowerPalette[Math.floor(sample(seed, 516) * wildflowerPalette.length) % wildflowerPalette.length]
              for (let k = 0; k < groupSize && nearFlowers.count < nearFlowerCapacity; k++) {
                const angle = 2.4 * k + tau * sample(seed, 517) + sample(seed, 520 + k) * .78
                const spread = (.42 + .38 * sample(seed, 530 + k)) * Math.sqrt(k)
                const px = fx + Math.cos(angle) * spread
                const pz = fz + Math.sin(angle) * spread * .72
                if (nearby(px, pz) < .15) continue
                const scale = 1.0 + sample(seed, 540 + k) * .45
                transform.makeRotationY(angle).scale(stretch.setScalar(scale)).setPosition(px, 0, pz)
                nearFlowers.setMatrixAt(nearFlowers.count, transform)
                nearFlowers.setColorAt(nearFlowers.count++, tint.copy(clusterColor).multiplyScalar(.92 + .14 * sample(seed, 550 + k)))
              }
            }
          }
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
    if (nearFlowers) {
      nearFlowers.visible = nearFlowers.count > 0
      if (nearFlowers.count > 0) {
        for (const attribute of [nearFlowers.instanceMatrix, nearFlowers.instanceColor!]) {
          attribute.clearUpdateRanges()
          attribute.addUpdateRange(0, nearFlowers.count * attribute.itemSize)
          attribute.needsUpdate = true
        }
      }
    }
    return true
  }
  return {
    grass,
    flowers,
    nearFlowers,
    nearFadeRadius: Math.max(12, nearRadius - 4.2),
    focus: enrich ? focus : undefined,
    dispose() {
      for (const mesh of [grass, flowers]) {
        mesh.removeFromParent()
        mesh.dispose()
        mesh.geometry.dispose()
      }
      if (nearFlowers) {
        nearFlowers.removeFromParent()
        nearFlowers.dispose()
      }
      nearFlowerMaterial?.dispose()
      material.dispose()
    },
  }
}
