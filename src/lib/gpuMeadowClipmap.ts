import {
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  GLSL3,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  Mesh,
  ShaderMaterial,
  Vector3,
} from 'three'
import type { PlacedBrick } from '../types/bricks'
import { getBrickBounds } from './planUtils'
import {
  MAX_MEADOW_ACTORS,
  MEADOW_WIND_GLSL,
  type MeadowEnvironmentUniforms,
  type MeadowProjectedShade,
} from './sceneGround'
import { TILED_NIGHT_LAMP_GLSL, type LanternLightRigUniforms } from '../components/scene/useBrickLighting'

type Footprint = NonNullable<ReturnType<typeof getBrickBounds>>

export type GpuMeadowClipmapProps = {
  centerX: number
  centerZ: number
  radius: number
  bricks: readonly PlacedBrick[]
  meadowEnv: MeadowEnvironmentUniforms
  meadowShadows?: MeadowProjectedShade
  lanternRig?: LanternLightRigUniforms
  openWater?: Pick<Footprint, 'minX' | 'maxX' | 'minZ' | 'maxZ'>
}

const TIER1_GRID = 98 // 9,604 foreground/courtyard tufts (120x120 studs)
const TIER2_GRID = 74 // 5,476 mid-far valley tufts (260x260 studs)
const FLOWER_GRID = 24 // 576 toroidal wildflower blooms (180x180 studs)

const tau = Math.PI * 2

/** Builds a 7-triangle curved 3-blade tuft (36% fewer triangles than 11-tri) with rich root AO. */
function createClipmapGrassGeometry(): BufferGeometry {
  const positions: number[] = []
  const colors: number[] = []
  const indices: number[] = []
  const root = new Color(0.46, 0.60, 0.50)
  const tip = new Color(1.06, 1.12, 0.74)
  const tint = new Color()
  const addPoint = (x: number, y: number, z: number, c: Color) => {
    positions.push(x, y, z)
    colors.push(c.r, c.g, c.b)
    return positions.length / 3 - 1
  }
  const addBlade = (x: number, z: number, h: number, lean: number, angle: number, rows: number, baseW: number) => {
    let last = 0
    for (let row = 0; row < rows; row += 1) {
      const t = row / rows
      const w = baseW * (1 - t * t * 0.85)
      const dx = Math.cos(angle + t * 0.4) * w
      const dz = Math.sin(angle + t * 0.4) * w
      const bend = x + lean * t * t
      tint.lerpColors(root, tip, Math.pow(t, 0.85))
      const left = addPoint(bend - dx, h * t, z - dz, tint)
      addPoint(bend + dx, h * t, z + dz, tint)
      if (row > 0) indices.push(last, last + 1, left, left, last + 1, left + 1)
      last = left
    }
    indices.push(last, last + 1, addPoint(x + lean, h, z, tip))
  }
  // 1 + 3 + 3? Actually: rows=1 -> 1 tri, rows=2 -> 3 tris -> 1 + 3 + 3 = 7 triangles total!
  addBlade(-0.20, -0.14, 0.56, 0.18, -0.87, 2, 0.092) // 3 tris
  addBlade(0.03, 0.01, 0.78, 0.24, 0.14, 2, 0.102)    // 3 tris
  addBlade(0.21, 0.17, 0.48, 0.14, 1.23, 1, 0.088)    // 1 tri
  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3))
  geo.setIndex(indices)
  return geo
}

/** Compact 15-triangle wildflower tuft (stem + leaves + 5 petals) tinted per world cluster in shader. */
function createClipmapFlowerGeometry(): BufferGeometry {
  const positions: number[] = []
  const colors: number[] = []
  const indices: number[] = []
  const stem = new Color('#4d7344')
  const leaf = new Color('#749854')
  const cream = new Color('#f6f0dc')
  const ivory = new Color('#ffffff')
  const pollen = new Color('#e8b848')
  const addPoint = (x: number, y: number, z: number, c: Color) => {
    positions.push(x, y, z)
    colors.push(c.r, c.g, c.b)
    return positions.length / 3 - 1
  }
  // Crossed stem (4 tris) + 2 leaves (2 tris)
  for (const d of [-1, 1]) {
    const a = addPoint(0.018, 0, 0.018 * d, stem)
    const b = addPoint(-0.018, 0, -0.018 * d, stem)
    const c = addPoint(0.075, 0.82, 0.014 * d, stem)
    const e = addPoint(0.052, 0.82, -0.014 * d, stem)
    indices.push(a, b, c, b, e, c,
      addPoint(0.024, 0.36, 0, stem), addPoint(0.16 * d, 0.50, -0.06, leaf), addPoint(0.12 * d, 0.44, 0.06, leaf))
  }
  const center = addPoint(0.064, 0.87, 0, pollen)
  for (let k = 0; k < 5; k += 1) {
    const a = (k * tau) / 5
    const rim = (r: number, offset: number, y: number, c: Color) =>
      addPoint(0.064 + r * Math.cos(a + offset), y, r * Math.sin(a + offset), c)
    const l = rim(0.135, -0.51, 0.865, cream)
    const r = rim(0.135, 0.51, 0.865, ivory)
    const tip = rim(0.19, 0, 0.895, ivory)
    indices.push(center, l, r, l, tip, r)
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3))
  geo.setIndex(indices)
  return geo
}

const slotHash = (n: number) => {
  let x = Math.imul(n ^ 0x9e3779b9, 0x7feb352d)
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b)
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296
}

/** Builds a static stratified jittered toroidal slot table once on mount (zero per-frame CPU work). */
function buildClipmapInstancedGeometry(base: BufferGeometry, tiers: Array<{ grid: number; tierId: number }>): InstancedBufferGeometry {
  const geo = new InstancedBufferGeometry()
  geo.index = base.index
  geo.attributes.position = base.attributes.position
  geo.attributes.color = base.attributes.color
  let total = 0
  for (const t of tiers) total += t.grid * t.grid
  const slots = new Float32Array(total * 4)
  let offset = 0
  for (const { grid, tierId } of tiers) {
    for (let i = 0; i < grid; i += 1) {
      for (let j = 0; j < grid; j += 1) {
        const idx = offset * 4
        const hIdx = offset * 3 + tierId * 100003
        slots[idx] = (i + 0.12 + 0.76 * slotHash(hIdx + 1)) / grid
        slots[idx + 1] = (j + 0.12 + 0.76 * slotHash(hIdx + 2)) / grid
        slots[idx + 2] = tierId
        slots[idx + 3] = slotHash(hIdx + 3)
        offset += 1
      }
    }
  }
  geo.setAttribute('aSlot', new InstancedBufferAttribute(slots, 4))
  geo.instanceCount = total
  return geo
}

/**
 * Rasterizes all ground-level bricks and open water once into a 1024² RGBA texture:
 * - Red channel (R): blocked footprint (0.65-stud pad) — zero grass pokes through bricks/water.
 * - Green channel (G): outer 2.6-stud wall-hugging ring — grass grows lusher hugging walls.
 */
function buildExclusionMaskTexture(
  bricks: readonly PlacedBrick[],
  cx: number,
  cz: number,
  radius: number,
  openWater?: Pick<Footprint, 'minX' | 'maxX' | 'minZ' | 'maxZ'>,
): CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const pixels = 1024
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = pixels
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, pixels, pixels)

  const footprints: Footprint[] = []
  for (const brick of bricks) {
    const b = getBrickBounds(brick)
    if (b && b.minY <= 1.2 && b.maxY >= 0) footprints.push(b)
  }

  ctx.save()
  ctx.translate(pixels / 2, pixels / 2)
  ctx.scale(pixels / (2 * radius), pixels / (2 * radius))
  ctx.translate(-cx, -cz)

  // First pass: green channel outer foundation hug ring (2.6 studs).
  ctx.fillStyle = '#00ff00'
  for (const b of footprints) {
    ctx.fillRect(b.minX - 2.6, b.minZ - 2.6, b.maxX - b.minX + 5.2, b.maxZ - b.minZ + 5.2)
  }

  // Second pass: red channel exact exclusion (0.75-stud pad so wide tufts never clip bricks).
  ctx.fillStyle = '#ff0000'
  for (const b of footprints) {
    ctx.fillRect(b.minX - 0.75, b.minZ - 0.75, b.maxX - b.minX + 1.5, b.maxZ - b.minZ + 1.5)
  }
  if (openWater) {
    ctx.fillRect(
      openWater.minX - 0.8,
      openWater.minZ - 0.8,
      openWater.maxX - openWater.minX + 1.6,
      openWater.maxZ - openWater.minZ + 1.6,
    )
  }
  ctx.restore()

  const tex = new CanvasTexture(canvas)
  tex.flipY = false
  tex.minFilter = LinearFilter
  tex.magFilter = LinearFilter
  tex.needsUpdate = true
  return tex
}

const SHARED_NOISE_GLSL = `
  float fieldHash(vec2 p) {
    vec3 k = fract(vec3(p.xyx) * 0.1031);
    k += dot(k, k.yzx + 33.33);
    return fract((k.x + k.y) * k.z);
  }
  float fieldNoise(vec2 p) {
    vec2 cell = floor(p);
    vec2 blend = smoothstep(vec2(0.0), vec2(1.0), fract(p));
    return mix(
      mix(fieldHash(cell), fieldHash(cell + vec2(1.0, 0.0)), blend.x),
      mix(fieldHash(cell + vec2(0.0, 1.0)), fieldHash(cell + vec2(1.0, 1.0)), blend.x),
      blend.y
    );
  }
`

const clipmapVertexShader = (isFlower: boolean) => `
  in vec3 color;
  in vec4 aSlot;

  uniform float uMeadowTime;
  uniform float uMeadowWindStrength;
  uniform vec4 uMeadowLiveFocus;
  uniform vec4 uClipTier1;
  uniform vec4 uClipTier2;
  uniform vec4 uMeadowCursor;
  uniform vec4 uMeadowActors[${MAX_MEADOW_ACTORS}];
  uniform int uMeadowActorCount;
  uniform sampler2D uMeadowMaskTex;
  uniform vec3 uMaskFrame;
  uniform float uHasMask;
  uniform vec3 uMeadowShadeFrame;

  out vec3 vColor;
  out float vMeadowTip;
  out float vMeadowFade;
  out float vMeadowWindGust;
  out vec3 vPlantWorldPos;
  out vec2 vMeadowShadeUv;

  ${SHARED_NOISE_GLSL}
  ${MEADOW_WIND_GLSL}

  void main() {
    float isTier2 = step(0.5, aSlot.z);
    vec2 tierCenter = mix(uClipTier1.xy, uClipTier2.xy, isTier2);
    float tierSize = mix(uClipTier1.z, uClipTier2.z, isTier2);
    ${isFlower ? `
      tierCenter = mix(uClipTier1.xy, uClipTier2.xy, 0.35);
      tierSize = 180.0;
    ` : ''}

    // Exact world-locked toroidal wrap: blades never slide with camera motion and
    // wrap seamlessly at the outer edge where tierEdgeFade is already 0.0.
    vec2 base = aSlot.xy * tierSize;
    vec2 worldXZ = base + floor((tierCenter + tierSize * 0.5 - base) / tierSize) * tierSize;

    // Fast clip-space frustum cull: discards ~70% of offscreen tufts in 4 ALU ops!
    vec4 clipRoot = projectionMatrix * viewMatrix * vec4(worldXZ.x, 0.0, worldXZ.y, 1.0);
    if (clipRoot.w <= 0.0 || clipRoot.z > clipRoot.w * 1.05 || abs(clipRoot.x) > clipRoot.w * 1.18 || abs(clipRoot.y) > clipRoot.w * 1.32) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }

    // Brick & open water exclusion + wall-hugging lushness from pre-baked 1024² mask.
    float wallHug = 0.0;
    if (uHasMask > 0.5) {
      vec2 maskUv = (worldXZ - uMaskFrame.xy) / max(0.001, 2.0 * uMaskFrame.z) + 0.5;
      if (all(greaterThanEqual(maskUv, vec2(0.0))) && all(lessThanEqual(maskUv, vec2(1.0)))) {
        vec2 m = texture(uMeadowMaskTex, maskUv).rg;
        if (m.r > 0.22) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        wallHug = smoothstep(0.12, 0.72, m.g);
      }
    }

    // Smooth elliptical edge fade inside the toroidal tile box (zero edge popping).
    vec2 rel = abs(worldXZ - tierCenter) / max(1.0, tierSize * 0.5);
    float boxEdge = max(rel.x, rel.y);
    float radialEdge = length(rel);
    float edgeDist = max(boxEdge, radialEdge * 0.88);
    float tierEdgeFade = 1.0 - smoothstep(0.62, 0.96, edgeDist);

    // Avoid over-stacking Tier 2 directly inside Tier 1's dense inner core.
    ${isFlower ? '' : `
      if (isTier2 > 0.5) {
        vec2 rel1 = abs(worldXZ - uClipTier1.xy) / max(1.0, uClipTier1.z * 0.5);
        float insideT1 = 1.0 - smoothstep(0.55, 0.88, max(rel1.x, rel1.y));
        tierEdgeFade *= (1.0 - insideT1 * 0.82);
      }
    `}

    float camDist = length(vec3(worldXZ.x, 0.0, worldXZ.y) - cameraPosition);
    float distFade = 1.0 - smoothstep(185.0, 315.0, camDist);
    float zoomFade = clamp(uMeadowLiveFocus.z, 0.0, 1.0);

    // Organic world-space clumping matching SceneGround's exact noise frequencies.
    float moss = fieldNoise(worldXZ * 0.31 + vec2(4.3, 11.2));
    float dry = smoothstep(0.60, 0.85, fieldNoise(worldXZ * 0.15 + vec2(37.0, 11.0)) * 0.71 + moss * 0.29);
    float growth = smoothstep(0.22, 0.76, moss * 0.61 + fieldNoise(worldXZ * 0.81 + vec2(9.4, 4.5)) * 0.39);
    float randA = fieldHash(floor(worldXZ * 3.7) + vec2(aSlot.w * 19.3, 7.1));
    float randB = fieldHash(floor(worldXZ * 3.7) + vec2(11.7, aSlot.w * 29.1));

    ${isFlower ? `
      float patchMask = smoothstep(0.56, 0.84, fieldNoise(worldXZ * 0.11 + vec2(19.4, 5.2)));
      float survival = patchMask * (1.0 - dry * 0.8) * (1.0 + 0.35 * wallHug);
      if (aSlot.w > survival * 0.85) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        return;
      }
    ` : `
      float survival = (0.30 + 0.70 * growth) * (1.0 - dry * 0.58) * (1.0 + 0.28 * wallHug);
      if (aSlot.w > survival) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        return;
      }
    `}

    float totalScale = tierEdgeFade * distFade * zoomFade;
    if (totalScale <= 0.005) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }

    float broad = fieldNoise(worldXZ * 0.085 + vec2(8.7, 4.0));
    float banks = fieldNoise(vec2(worldXZ.x + worldXZ.y * 0.28, worldXZ.y - worldXZ.x * 0.28) * 0.039 + vec2(21.0, 14.0));
    float sunPatch = smoothstep(0.14, 0.84, broad * 0.47 + banks * 0.34 + moss * 0.19);

    // Distance-compensated widening & gentle height lift keep midground tufts plush and readable.
    float distFatten = (1.0 + smoothstep(28.0, 175.0, camDist) * 1.25) * mix(1.0, 1.38, isTier2);
    float distLift = (1.0 + smoothstep(35.0, 180.0, camDist) * 0.42) * mix(1.0, 1.18, isTier2);

    float angle = (broad - 0.5) * 1.9 + (moss - 0.5) * 0.85 + (randA - 0.5) * 1.1;
    float cA = cos(angle);
    float sA = sin(angle);

    float baseHeight = ${isFlower ? '(0.92 + 0.48 * randB)' : '(0.50 + 0.70 * growth) * (0.76 + 0.42 * randB) * (1.0 + 0.26 * wallHug)'};
    float baseWidth = ${isFlower ? '(0.95 + 0.42 * randA)' : '(0.74 + 0.54 * randA)'};
    float xzScale = sqrt(totalScale) * baseWidth * distFatten;
    float yScale = totalScale * baseHeight * distLift;

    vec3 localPos = vec3(position.x * xzScale, position.y * yScale, position.z * xzScale);
    vec3 rotPos = vec3(localPos.x * cA + localPos.z * sA, localPos.y, -localPos.x * sA + localPos.z * cA);

    float tipFactor = clamp(position.y / ${isFlower ? '0.84' : '0.72'}, 0.0, 1.3);
    float bendWeight = tipFactor * tipFactor * totalScale;
    vMeadowTip = clamp(tipFactor, 0.0, 1.0);
    vMeadowFade = totalScale;

    // Rolling diagonal wind waves + crisp high-frequency flutter.
    vec2 wind = meadowWindSample(worldXZ, uMeadowTime);
    vMeadowWindGust = wind.x * uMeadowWindStrength;
    vec2 windDir = vec2(0.84, 0.54);
    vec2 windCross = vec2(-0.54, 0.84);
    float gustPush = (0.14 + 0.56 * wind.x) * uMeadowWindStrength;
    float flutterPush = (wind.y - 0.5) * 0.16 * uMeadowWindStrength;
    vec2 worldDisp = windDir * gustPush + windCross * flutterPush;

    // Interactive Tiny Glade mouse-cursor parting.
    if (uMeadowCursor.w > 0.005) {
      vec2 fromCursor = worldXZ - uMeadowCursor.xz;
      float cDist = length(fromCursor);
      if (cDist < 3.8) {
        float cPush = (1.0 - smoothstep(0.25, 3.8, cDist)) * uMeadowCursor.w * 0.88;
        vec2 cDir = cDist > 0.01 ? fromCursor / cDist : windDir;
        worldDisp += cDir * cPush;
      }
    }

    // World characters gently part grass as they stand/walk in the meadow.
    for (int i = 0; i < ${MAX_MEADOW_ACTORS}; i++) {
      if (i >= uMeadowActorCount) break;
      vec4 actor = uMeadowActors[i];
      vec2 fromActor = worldXZ - actor.xz;
      float aDist = length(fromActor);
      if (aDist < actor.w && actor.w > 0.1) {
        float aPush = (1.0 - smoothstep(0.15, actor.w, aDist)) * 0.92;
        vec2 aDir = aDist > 0.01 ? fromActor / aDist : windDir;
        worldDisp += aDir * aPush;
      }
    }

    // View-aligned micro-widening prevents edge-on blades from turning razor-thin.
    vec3 camRightWorld = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    float lateralSign = sign(position.x);
    worldDisp += camRightWorld.xz * (lateralSign * (0.025 * distFatten) * (1.0 - vMeadowTip * 0.65) * totalScale);

    vec3 worldPos = vec3(worldXZ.x + rotPos.x + worldDisp.x * bendWeight,
                         max(0.0, rotPos.y - min(0.26, length(worldDisp) * 0.22) * bendWeight),
                         worldXZ.y + rotPos.z + worldDisp.y * bendWeight);

    ${isFlower ? `
      // 5 harmonious wildflower cluster hues chosen by coarse world-space patch cell.
      float species = fieldHash(floor(worldXZ * 0.12) + vec2(3.1, 17.4));
      vec3 petalTint = species < 0.26 ? vec3(1.00, 0.99, 0.94)
        : species < 0.48 ? vec3(1.00, 0.90, 0.50)
        : species < 0.68 ? vec3(1.00, 0.80, 0.85)
        : species < 0.85 ? vec3(0.78, 0.86, 1.00)
        : vec3(0.89, 0.81, 1.00);
      vColor = color * mix(vec3(1.0), petalTint, step(0.55, position.y));
    ` : `
      vec3 coolCol = vec3(0.231, 0.455, 0.267);
      vec3 warmCol = vec3(0.557, 0.722, 0.290);
      vColor = color * mix(coolCol, warmCol, sunPatch) * (0.93 + 0.14 * randB);
    `}

    vPlantWorldPos = worldPos;
    vMeadowShadeUv = (worldPos.xz - uMeadowShadeFrame.xy) / max(0.001, 2.0 * uMeadowShadeFrame.z) + 0.5;
    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`

const clipmapFragmentShader = (hasShadows: boolean, hasLanterns: boolean) => `
  in vec3 vColor;
  in float vMeadowTip;
  in float vMeadowFade;
  in float vMeadowWindGust;
  in vec3 vPlantWorldPos;
  in vec2 vMeadowShadeUv;
  out vec4 outColor;

  uniform vec3 uMeadowSunDir;
  uniform vec3 uMeadowSunColor;
  uniform vec3 uMeadowAmbientColor;
  uniform vec3 uMeadowHorizonColor;
  uniform float uMeadowBacklight;
  uniform float uMeadowGroundBrightness;
  ${hasShadows ? `
    uniform sampler2D uMeadowShadeMap;
    uniform float uMeadowShadeActive;
  ` : ''}
  ${hasLanterns ? TILED_NIGHT_LAMP_GLSL : ''}

  void main() {
    vec3 col = vColor;
    float tipPresence = vMeadowTip * smoothstep(0.05, 0.80, vMeadowFade);
    vec3 bladeLight = mix(uMeadowAmbientColor, uMeadowSunColor, 0.28 + 0.72 * tipPresence);
    col = mix(col * bladeLight * 1.04, col, uMeadowGroundBrightness * 0.44);
    col *= mix(0.42, 1.0, uMeadowGroundBrightness);

    // Hue-preserving golden-chartreuse wind-wave shimmer.
    vec3 windCrest = mix(vec3(0.62, 0.80, 0.26), uMeadowSunColor, 0.20);
    col = mix(col, max(col, windCrest), vMeadowWindGust * tipPresence * 0.28 * uMeadowGroundBrightness);

    // Warm golden-chartreuse backlit subsurface translucency with soft highlight shoulder.
    vec3 plantViewDir = normalize(vPlantWorldPos - cameraPosition);
    float sss = pow(max(0.0, dot(plantViewDir, -uMeadowSunDir)), 3.2);
    col += vec3(0.62, 0.74, 0.16) * (sss * tipPresence * uMeadowBacklight * 0.26 * uMeadowGroundBrightness);
    col = col / (vec3(1.0) + max(vec3(0.0), col - vec3(0.76)) * 1.15);

    ${hasShadows ? `
      if (uMeadowShadeActive > 0.5) {
        float shade = textureLod(uMeadowShadeMap, vMeadowShadeUv, 1.0).a;
        col *= mix(vec3(1.0), vec3(0.49, 0.58, 0.86), shade);
      }
    ` : ''}

    ${hasLanterns ? `
      if (uLanternGlow > 0.001 && uLampCount > 0) {
        vec3 warmRaw = evalTiledNightLamps(vPlantWorldPos + vec3(0.0, 0.25, 0.0), vec3(0.0, 1.0, 0.0), 0.58);
        vec3 cappedWarm = warmRaw / (vec3(1.0) + warmRaw * 0.32);
        col += (col + vec3(0.09, 0.065, 0.032)) * cappedWarm * (1.90 * min(1.5, uLanternGlow));
      }
    ` : ''}

    float plantDist = length(cameraPosition.xz - vPlantWorldPos.xz);
    float plantAerial = smoothstep(85.0, 260.0, plantDist);
    col = mix(col, uMeadowHorizonColor, plantAerial * 0.36);

    outColor = vec4(col, 1.0);
  }
`

export function buildGpuMeadowClipmap({
  centerX,
  centerZ,
  radius,
  bricks,
  meadowEnv,
  meadowShadows,
  lanternRig,
  openWater,
}: GpuMeadowClipmapProps) {
  const maskTex = buildExclusionMaskTexture(bricks, centerX, centerZ, radius, openWater)
  const hasShadows = Boolean(meadowShadows)
  const hasLanterns = Boolean(lanternRig)

  const createSharedUniforms = () => ({
    uMeadowTime: meadowEnv.uMeadowTime,
    uMeadowWindStrength: meadowEnv.uMeadowWindStrength,
    uMeadowSunDir: meadowEnv.uMeadowSunDir,
    uMeadowSunColor: meadowEnv.uMeadowSunColor,
    uMeadowAmbientColor: meadowEnv.uMeadowAmbientColor,
    uMeadowHorizonColor: meadowEnv.uMeadowHorizonColor,
    uMeadowBacklight: meadowEnv.uMeadowBacklight,
    uMeadowGroundBrightness: meadowEnv.uMeadowGroundBrightness,
    uMeadowLiveFocus: meadowEnv.uMeadowLiveFocus,
    uClipTier1: meadowEnv.uClipTier1,
    uClipTier2: meadowEnv.uClipTier2,
    uMeadowCursor: meadowEnv.uMeadowCursor,
    uMeadowActors: meadowEnv.uMeadowActors,
    uMeadowActorCount: meadowEnv.uMeadowActorCount,
    uMeadowMaskTex: { value: maskTex },
    uMaskFrame: { value: new Vector3(centerX, centerZ, radius) },
    uHasMask: { value: maskTex ? 1 : 0 },
    uMeadowShadeFrame: meadowShadows ? meadowShadows.uMeadowShadeFrame : { value: new Vector3(centerX, centerZ, radius) },
    ...(meadowShadows ? {
      uMeadowShadeMap: meadowShadows.uMeadowShadeMap,
      uMeadowShadeActive: meadowShadows.uMeadowShadeActive,
    } : {}),
    ...(lanternRig ? {
      uLanternGlow: lanternRig.uLanternGlow,
      uLampCount: lanternRig.uLampCount,
      uLampDataTex: lanternRig.uLampDataTex,
      uLampGridTex: lanternRig.uLampGridTex,
      uLampGridOrigin: lanternRig.uLampGridOrigin,
      uLampGridSize: lanternRig.uLampGridSize,
      uLampGridInvCell: lanternRig.uLampGridInvCell,
    } : {}),
  })

  const grassBase = createClipmapGrassGeometry()
  const grassGeo = buildClipmapInstancedGeometry(grassBase, [
    { grid: TIER1_GRID, tierId: 0 },
    { grid: TIER2_GRID, tierId: 1 },
  ])
  const grassMat = new ShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: clipmapVertexShader(false),
    fragmentShader: clipmapFragmentShader(hasShadows, hasLanterns),
    uniforms: createSharedUniforms(),
    side: DoubleSide,
    toneMapped: false,
  })
  const grass = new Mesh(grassGeo, grassMat)
  grass.name = 'scene-meadow-clipmap-grass'
  grass.frustumCulled = false
  grass.raycast = () => {}

  const flowerBase = createClipmapFlowerGeometry()
  const flowerGeo = buildClipmapInstancedGeometry(flowerBase, [{ grid: FLOWER_GRID, tierId: 0 }])
  const flowerMat = new ShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: clipmapVertexShader(true),
    fragmentShader: clipmapFragmentShader(hasShadows, hasLanterns),
    uniforms: createSharedUniforms(),
    side: DoubleSide,
    toneMapped: false,
  })
  const flowers = new Mesh(flowerGeo, flowerMat)
  flowers.name = 'scene-meadow-clipmap-flowers'
  flowers.frustumCulled = false
  flowers.raycast = () => {}

  return {
    grass,
    flowers,
    dispose() {
      for (const mesh of [grass, flowers]) mesh.removeFromParent()
      grassGeo.dispose()
      grassBase.dispose()
      grassMat.dispose()
      flowerGeo.dispose()
      flowerBase.dispose()
      flowerMat.dispose()
      maskTex?.dispose()
    },
  }
}
