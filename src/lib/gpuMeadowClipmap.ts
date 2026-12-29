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
import { createMeadowDynamicField } from './meadowDynamicField'

type Footprint = NonNullable<ReturnType<typeof getBrickBounds>>

export type MeadowClipmapQuality = 'ultra' | 'balanced'

export type GpuMeadowClipmapProps = {
  centerX: number
  centerZ: number
  radius: number
  bricks: readonly PlacedBrick[]
  meadowEnv: MeadowEnvironmentUniforms
  meadowShadows?: MeadowProjectedShade
  lanternRig?: LanternLightRigUniforms
  openWater?: Pick<Footprint, 'minX' | 'maxX' | 'minZ' | 'maxZ'>
  quality?: MeadowClipmapQuality
}

const QUALITY_PRESETS: Record<MeadowClipmapQuality, {
  tier0: number
  tier1: number
  tier2: number
  flowers: number
  rows: number
  blades: number
}> = {
  ultra: { tier0: 240, tier1: 224, tier2: 180, flowers: 36, rows: 3, blades: 7 },
  balanced: { tier0: 160, tier1: 148, tier2: 120, flowers: 24, rows: 2, blades: 5 },
}

const tau = Math.PI * 2

function createClipmapGrassGeometry(rows: number, blades: number): BufferGeometry {
  const positions: number[] = []
  const colors: number[] = []
  const domeNormals: number[] = []
  const bladeUvs: number[] = []
  const indices: number[] = []

  const addPoint = (
    x: number, y: number, z: number,
    heightT: number, across: number,
    nx: number, ny: number, nz: number,
  ) => {
    positions.push(x, y, z)
    // Deep shadowed root AO -> luminous sunlit tips (fieldwork-style depth contrast).
    const lift = 0.62 + 0.62 * Math.pow(heightT, 0.74)
    colors.push(lift * (0.90 + 0.14 * heightT), lift * (0.96 + 0.08 * heightT), lift * (0.94 - 0.18 * heightT))
    const nLen = Math.hypot(nx, ny, nz) || 1
    domeNormals.push(nx / nLen, ny / nLen, nz / nLen)
    bladeUvs.push(across, heightT)
    return positions.length / 3 - 1
  }

  const addPlushBlade = (
    ox: number, oz: number,
    h: number, arch: number,
    azimuth: number, baseW: number,
  ) => {
    const dirX = Math.cos(azimuth)
    const dirZ = Math.sin(azimuth)
    const sideX = -dirZ
    const sideZ = dirX
    let last = 0
    for (let row = 0; row < rows; row += 1) {
      const t = row / rows
      // Slender, sharply-tapered fieldwork blade with graceful 4-stage parabolic arch.
      const w = baseW * (1 - t * t * 0.76)
      const px = ox + dirX * (arch * t * t)
      const pz = oz + dirZ * (arch * t * t)
      const py = h * (t - 0.13 * t * t)
      // Spherical dome normal: mostly up with soft outward tilt for velvety plush shading!
      const dnx = ox * 1.3 + dirX * (0.35 + 0.45 * t)
      const dny = 1.42 - 0.18 * t
      const dnz = oz * 1.3 + dirZ * (0.35 + 0.45 * t)
      const left = addPoint(px - sideX * w, py, pz - sideZ * w, t, -1, dnx - sideX * 0.22, dny, dnz - sideZ * 0.22)
      addPoint(px + sideX * w, py, pz + sideZ * w, t, 1, dnx + sideX * 0.22, dny, dnz + sideZ * 0.22)
      if (row > 0) indices.push(last, last + 1, left, left, last + 1, left + 1)
      last = left
    }
    const tipX = ox + dirX * arch
    const tipZ = oz + dirZ * arch
    const tipY = h * 0.87
    const tipIdx = addPoint(tipX, tipY, tipZ, 1, 0, ox * 1.3 + dirX * 0.76, 1.32, oz * 1.3 + dirZ * 0.76)
    indices.push(last, last + 1, tipIdx)
  }

  // Dense 5- or 7-blade slender arching tuft: preserves tuned height while gently curving outer blades over gaps.
  addPlushBlade(0.00, 0.00, 2.16, 0.44+0.5, 0.22, 0.064)
  addPlushBlade(-0.13, 0.10, 1.98, 0.50+0.5, 1.18, 0.060)
  addPlushBlade(0.14, 0.09, 1.92, 0.52+0.5, -0.78, 0.058)
  addPlushBlade(-0.12, -0.12, 2.06, 0.48+0.5, 2.38, 0.062)
  addPlushBlade(0.13, -0.11, 1.86, 0.54+0.5, -2.05, 0.058)
  if (blades >= 7) {
    addPlushBlade(0.02, 0.16, 1.94, 0.56+0.5, 0.68, 0.056)
    addPlushBlade(-0.17, -0.01, 1.88, 0.58+0.5, -2.85, 0.056)
  }

  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3))
  geo.setAttribute('aDomeNorm', new Float32BufferAttribute(domeNormals, 3))
  geo.setAttribute('aBladeUv', new Float32BufferAttribute(bladeUvs, 2))
  geo.setIndex(indices)
  return geo
}

/** Compact 15-triangle wildflower tuft (stem + leaves + 5 petals) tinted per world cluster in shader. */
function createClipmapFlowerGeometry(): BufferGeometry {
  const positions: number[] = []
  const colors: number[] = []
  const domeNormals: number[] = []
  const bladeUvs: number[] = []
  const indices: number[] = []
  const stem = new Color('#55804a')
  const leaf = new Color('#7ba356')
  const cream = new Color('#f6f0dc')
  const ivory = new Color('#ffffff')
  const pollen = new Color('#e8b848')
  const addPoint = (x: number, y: number, z: number, c: Color) => {
    positions.push(x, y, z)
    colors.push(c.r, c.g, c.b)
    domeNormals.push(x * 1.2, 1.4, z * 1.2)
    bladeUvs.push(0, Math.min(1, y / 0.85))
    return positions.length / 3 - 1
  }
  for (const d of [-1, 1]) {
    const a = addPoint(0.018, 0, 0.018 * d, stem)
    const b = addPoint(-0.018, 0, -0.018 * d, stem)
    const c = addPoint(0.075, 0.78, 0.014 * d, stem)
    const e = addPoint(0.052, 0.78, -0.014 * d, stem)
    indices.push(a, b, c, b, e, c,
      addPoint(0.024, 0.34, 0, stem), addPoint(0.16 * d, 0.48, -0.06, leaf), addPoint(0.12 * d, 0.42, 0.06, leaf))
  }
  const center = addPoint(0.064, 0.83, 0, pollen)
  for (let k = 0; k < 5; k += 1) {
    const a = (k * tau) / 5
    const rim = (r: number, offset: number, y: number, c: Color) =>
      addPoint(0.064 + r * Math.cos(a + offset), y, r * Math.sin(a + offset), c)
    const l = rim(0.135, -0.51, 0.825, cream)
    const r = rim(0.135, 0.51, 0.825, ivory)
    const tip = rim(0.19, 0, 0.855, ivory)
    indices.push(center, l, r, l, tip, r)
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3))
  geo.setAttribute('aDomeNorm', new Float32BufferAttribute(domeNormals, 3))
  geo.setAttribute('aBladeUv', new Float32BufferAttribute(bladeUvs, 2))
  geo.setIndex(indices)
  return geo
}

const slotHash = (n: number) => {
  let x = Math.imul(n ^ 0x9e3779b9, 0x7feb352d)
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b)
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296
}

/** Builds a static stratified jittered toroidal slot table once on mount (zero per-frame CPU work). */
function buildClipmapInstancedGeometry(base: BufferGeometry, tiers: Array<{ grid: number; tierId: number; seedOffset: number }>): InstancedBufferGeometry {
  const geo = new InstancedBufferGeometry()
  geo.index = base.index
  geo.attributes.position = base.attributes.position
  geo.attributes.color = base.attributes.color
  geo.attributes.aDomeNorm = base.attributes.aDomeNorm
  geo.attributes.aBladeUv = base.attributes.aBladeUv
  let total = 0
  for (const t of tiers) total += t.grid * t.grid
  const slots = new Float32Array(total * 4)
  let offset = 0
  for (const { grid, tierId, seedOffset } of tiers) {
    for (let i = 0; i < grid; i += 1) {
      for (let j = 0; j < grid; j += 1) {
        const idx = offset * 4
        const hIdx = (seedOffset + i * grid + j) * 3 + tierId * 100003
        slots[idx] = (i + 0.08 + 0.84 * slotHash(hIdx + 1)) / grid
        slots[idx + 1] = (j + 0.08 + 0.84 * slotHash(hIdx + 2)) / grid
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
 * Rasterizes all ground-level bricks and open water once into a 2048² RGBA texture:
 * - Red channel (R): tight blocked footprint (0.18-stud pad) — hugs brick edges tightly with minimal bare gap.
 * - Green channel (G): outer 2.2-stud wall-hugging ring — grass grows naturally up to walls & paths.
 */
function paintExclusionMaskCanvas(
  ctx: CanvasRenderingContext2D,
  pixels: number,
  bricks: readonly PlacedBrick[],
  cx: number,
  cz: number,
  radius: number,
  openWater?: Pick<Footprint, 'minX' | 'maxX' | 'minZ' | 'maxZ'>,
) {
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

  ctx.fillStyle = '#00ff00'
  for (const b of footprints) {
    ctx.fillRect(b.minX - 2.2, b.minZ - 2.2, b.maxX - b.minX + 4.4, b.maxZ - b.minZ + 4.4)
  }

  ctx.fillStyle = '#ff0000'
  for (const b of footprints) {
    ctx.fillRect(b.minX - 0.18, b.minZ - 0.18, b.maxX - b.minX + 0.36, b.maxZ - b.minZ + 0.36)
  }
  if (openWater) {
    ctx.fillRect(
      openWater.minX - 0.45,
      openWater.minZ - 0.45,
      openWater.maxX - openWater.minX + 0.9,
      openWater.maxZ - openWater.minZ + 0.9,
    )
  }
  ctx.restore()
}

function createExclusionMaskHandle(
  bricks: readonly PlacedBrick[],
  cx: number,
  cz: number,
  radius: number,
  openWater?: Pick<Footprint, 'minX' | 'maxX' | 'minZ' | 'maxZ'>,
) {
  if (typeof document === 'undefined') return null
  const pixels = 2048
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = pixels
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  paintExclusionMaskCanvas(ctx, pixels, bricks, cx, cz, radius, openWater)
  const texture = new CanvasTexture(canvas)
  texture.flipY = false
  texture.minFilter = LinearFilter
  texture.magFilter = LinearFilter
  texture.needsUpdate = true
  return {
    texture,
    update: (nextBricks: readonly PlacedBrick[], nextWater?: Pick<Footprint, 'minX' | 'maxX' | 'minZ' | 'maxZ'>) => {
      paintExclusionMaskCanvas(ctx, pixels, nextBricks, cx, cz, radius, nextWater)
      texture.needsUpdate = true
    },
    dispose: () => texture.dispose(),
  }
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
  in vec3 aDomeNorm;
  in vec2 aBladeUv;
  in vec4 aSlot;

  uniform float uMeadowTime;
  uniform float uMeadowWindStrength;
  uniform vec3 uMeadowSunDir;
  uniform float uMeadowGroundBrightness;
  uniform vec4 uMeadowLiveFocus;
  uniform vec4 uClipTier0;
  uniform vec4 uClipTier1;
  uniform vec4 uClipTier2;
  uniform vec4 uMeadowCursor;
  uniform vec4 uMeadowActors[${MAX_MEADOW_ACTORS}];
  uniform int uMeadowActorCount;
  uniform sampler2D uMeadowMaskTex;
  uniform sampler2D uMeadowDynamicTex;
  uniform vec3 uMaskFrame;
  uniform float uHasMask;
  uniform vec3 uMeadowShadeFrame;

  out vec3 vColor;
  out vec3 vDomeNorm;
  out vec2 vBladeUv;
  out float vMeadowTip;
  out float vMeadowFade;
  out float vMeadowWindGust;
  out float vCloudShadow;
  out vec3 vPlantWorldPos;
  out vec2 vMeadowShadeUv;

  ${SHARED_NOISE_GLSL}
  ${MEADOW_WIND_GLSL}

  void main() {
    float tierId = aSlot.z;
    // Fast Tier 0 early-out when camera is high/far (0ms cost in mid/far overview!).
    ${isFlower ? '' : `
      if (tierId < 0.5 && uClipTier0.w <= 0.005) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        return;
      }
    `}

    vec2 tierCenter = tierId < 0.5 ? uClipTier0.xy : (tierId < 1.5 ? uClipTier1.xy : uClipTier2.xy);
    float tierSize = tierId < 0.5 ? uClipTier0.z : (tierId < 1.5 ? uClipTier1.z : uClipTier2.z);
    ${isFlower ? `
      tierCenter = mix(uClipTier0.xy, uClipTier1.xy, 0.42);
      tierSize = 150.0;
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

    // Brick & open water exclusion + tight edge trim + wall-hugging contact shadow from 2048² mask,
    // plus persistent directional trample trails (R/B/A) and battle scorch charring (G) from 256² dynamic field.
    float wallHug = 0.0;
    float edgeTrim = 0.0;
    float trample = 0.0;
    float scorch = 0.0;
    vec2 trampleDir = vec2(0.84, 0.54);
    vec2 maskUv = (worldXZ - uMaskFrame.xy) / max(0.001, 2.0 * uMaskFrame.z) + 0.5;
    if (all(greaterThanEqual(maskUv, vec2(0.0))) && all(lessThanEqual(maskUv, vec2(1.0)))) {
      if (uHasMask > 0.5) {
        vec2 m = texture(uMeadowMaskTex, maskUv).rg;
        if (m.r > 0.55) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        edgeTrim = smoothstep(0.04, 0.55, m.r);
        wallHug = smoothstep(0.12, 0.72, m.g);
      }
      vec4 dyn = texture(uMeadowDynamicTex, maskUv);
      trample = dyn.r;
      scorch = dyn.g;
      if (trample > 0.02) {
        vec2 rawDir = dyn.ba * 2.0 - 1.0;
        float dirLen = length(rawDir);
        if (dirLen > 0.05) trampleDir = rawDir / dirLen;
      }
    }

    // Match SceneGround's EXACT world-space noise & biomes so grass roots melt
    // 100% seamlessly into sunlit and cloud-shadowed ground with zero dark smudges!
    float broad = fieldNoise(worldXZ * 0.078 + vec2(8.7, 4.0));
    float banks = fieldNoise(vec2(worldXZ.x + worldXZ.y * 0.28, worldXZ.y - worldXZ.x * 0.28) * 0.036 + vec2(21.0, 14.0));
    float moss = fieldNoise(worldXZ * 0.29 + vec2(4.3, 11.2));

    // Per-tuft stochastic boundary jitter breaks up geometric clipmap rings into an organic meadow blend.
    float seamJitter = (aSlot.w - 0.5) * 0.16 + (broad - 0.5) * 0.08;

    // Unified elliptical metric for all tiers + overlapping full-height transition bands:
    // outer tier reaches 1.0 BEFORE inner tier drops below 1.0, eliminating hollow seam moats.
    vec2 rel = abs(worldXZ - tierCenter) / max(1.0, tierSize * 0.5);
    float edgeDist = max(max(rel.x, rel.y), length(rel) * 0.88);
    float outerStart = 0.72 + seamJitter * 0.85;
    float outerEnd = min(0.985, outerStart + 0.18);
    float tierEdgeFade = 1.0 - smoothstep(outerStart, outerEnd, edgeDist);

    float camDist = length(vec3(worldXZ.x, 0.0, worldXZ.y) - cameraPosition);
    ${isFlower ? '' : `
      // Smooth seamless cross-fade with overlapping plateau + early-out inner overlap culling.
      if (tierId < 0.5) {
        tierEdgeFade *= uClipTier0.w * (1.0 - smoothstep(160.0, 240.0, camDist));
      } else if (tierId < 1.5) {
        vec2 rel0 = abs(worldXZ - uClipTier0.xy) / max(1.0, uClipTier0.z * 0.5);
        float edgeDist0 = max(max(rel0.x, rel0.y), length(rel0) * 0.88);
        float innerStart0 = 0.56 + seamJitter * 0.85;
        float innerEnd0 = innerStart0 + 0.18;
        float insideT0 = (1.0 - smoothstep(innerStart0, innerEnd0, edgeDist0)) * uClipTier0.w * (1.0 - smoothstep(130.0, 200.0, camDist));
        if (insideT0 > 0.98) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        tierEdgeFade *= (1.0 - insideT0);
      } else {
        vec2 rel1 = abs(worldXZ - uClipTier1.xy) / max(1.0, uClipTier1.z * 0.5);
        float edgeDist1 = max(max(rel1.x, rel1.y), length(rel1) * 0.88);
        float innerStart1 = 0.56 + seamJitter * 0.85;
        float innerEnd1 = innerStart1 + 0.18;
        float insideT1 = 1.0 - smoothstep(innerStart1, innerEnd1, edgeDist1);
        if (insideT1 > 0.98) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        tierEdgeFade *= (1.0 - insideT1);
      }
    `}

    float distFade = 1.0 - smoothstep(420.0, 680.0, camDist);
    float zoomFade = clamp(uMeadowLiveFocus.z, 0.0, 1.0);

    float totalScale = tierEdgeFade * distFade * zoomFade;
    if (totalScale <= 0.005) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }

    float dry = smoothstep(0.62, 0.86, fieldNoise(worldXZ * 0.14 + vec2(37.0, 11.0)) * 0.71 + moss * 0.29);
    float growth = smoothstep(0.18, 0.78, moss * 0.58 + fieldNoise(worldXZ * 0.84 + vec2(9.4, 4.5)) * 0.42);
    float randA = fieldHash(floor(worldXZ * 4.1) + vec2(aSlot.w * 19.3, 7.1));
    float randB = fieldHash(floor(worldXZ * 4.1) + vec2(11.7, aSlot.w * 29.1));

    ${isFlower ? `
      float patchMask = smoothstep(0.54, 0.84, fieldNoise(worldXZ * 0.11 + vec2(19.4, 5.2)));
      float survival = patchMask * (1.0 - dry * 0.8) * (1.0 + 0.35 * wallHug);
      if (aSlot.w > survival * 0.88) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        return;
      }
    ` : `
      // Uniform high density (~0.88..1.0) across all 3 tiers so midground and horizon never look patchy!
      float minDensity = tierId < 0.5 ? 0.90 : 0.86;
      float survival = (minDensity + (1.0 - minDensity) * growth) * (1.0 - dry * 0.14) * (1.0 + 0.14 * wallHug);
      if (aSlot.w > survival) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        return;
      }
    `}

    // Spacing-matched fullness across shifted tiers (150 / 360 / 720):
    // each tier widens smoothly to interlock edge-to-edge with zero bare-ground gaps.
    float tierScaleW = tierId < 0.5 ? 1.42 : (tierId < 1.5 ? 3.20 : 5.50);
    float tierScaleH = tierId < 0.5 ? 1.02 : (tierId < 1.5 ? 1.12 : 1.28);
    float distFatten = (1.0 + smoothstep(48.0, 380.0, camDist) * 1.10) * tierScaleW;
    float distLift = (1.0 + smoothstep(65.0, 380.0, camDist) * 0.30) * tierScaleH;

    float angle = (broad - 0.5) * 1.6 + (moss - 0.5) * 0.9 + (randA - 0.5) * 2.2;
    float cA = cos(angle);
    float sA = sin(angle);

    // Preset-driven multi-biome flora (zero extra draw calls):
    // golden wheat fields and tall flexible wetland reeds blend organically with meadow grass.
    float wheatField = ${isFlower ? '0.0' : 'smoothstep(0.64, 0.84, fieldNoise(worldXZ * 0.014 + vec2(41.2, 19.8))) * (1.0 - dry * 0.65)'};
    float reedField = ${isFlower ? '0.0' : 'smoothstep(0.56, 0.82, banks) * (0.45 + 0.55 * wallHug) * smoothstep(0.52, 0.78, fieldNoise(worldXZ * 0.024 + vec2(7.5, 63.1))) * (1.0 - wheatField)'};
    float floraHeightMult = 1.0 + wheatField * 0.44 + reedField * 0.78;
    float floraWidthMult = 1.0 - reedField * 0.22 + wheatField * 0.06;
    float floraFlex = 1.0 + wheatField * 0.35 + reedField * 0.55;

    float edgeHeightScale = mix(1.0, 0.62, edgeTrim) * mix(1.0, 0.42, trample) * mix(1.0, 0.36, scorch);
    float edgeWindDamp = mix(1.0, 0.35, edgeTrim) * mix(1.0, 0.25, trample) * mix(1.0, 0.2, scorch);
    float baseHeight = ${isFlower ? '(1.18 + 0.52 * randB) * edgeHeightScale' : '(0.76 + 0.58 * growth) * (0.82 + 0.36 * randB) * (1.0 + 0.16 * wallHug) * floraHeightMult * edgeHeightScale'};
    float baseWidth = ${isFlower ? '(1.02 + 0.42 * randA)' : '(0.94 + 0.38 * randA) * floraWidthMult'};
    float xzScale = sqrt(totalScale) * baseWidth * distFatten;
    float yScale = totalScale * baseHeight * distLift;

    vec3 localPos = vec3(position.x * xzScale, position.y * yScale, position.z * xzScale);
    vec3 rotPos = vec3(localPos.x * cA + localPos.z * sA, localPos.y, -localPos.x * sA + localPos.z * cA);
    vec3 rotNorm = normalize(vec3(aDomeNorm.x * cA + aDomeNorm.z * sA, aDomeNorm.y, -aDomeNorm.x * sA + aDomeNorm.z * cA));

    float tipFactor = clamp(aBladeUv.y, 0.0, 1.0);
    float bendWeight = tipFactor * tipFactor * totalScale * floraFlex * edgeWindDamp;
    vMeadowTip = tipFactor;
    vMeadowFade = totalScale;
    vBladeUv = aBladeUv;

    // Smooth rolling diagonal wind waves + gentle fluffy breeze shimmer.
    vec2 wind = meadowWindSample(worldXZ, uMeadowTime);
    vMeadowWindGust = wind.x * uMeadowWindStrength;
    vec2 windDir = vec2(0.84, 0.54);
    vec2 windCross = vec2(-0.54, 0.84);
    float gustPush = (0.15 + 0.58 * wind.x) * uMeadowWindStrength;
    float flutterPush = (wind.y - 0.5) * 0.15 * uMeadowWindStrength;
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

    // Persistent trample lay-down along marching direction (recovers smoothly over ~4.5s).
    if (trample > 0.02) {
      worldDisp += trampleDir * (trample * 1.15);
    }

    // Arc-preserving cylindrical wind bend: blades bow smoothly downward as they lean
    // instead of stretching unnaturally in strong gusts.
    vec2 bentXZ = worldDisp * bendWeight;
    float hSq = rotPos.y * rotPos.y;
    float bentY = sqrt(max(0.0, hSq - min(hSq * 0.72, dot(bentXZ, bentXZ) * 0.55)));
    vec3 worldPos = vec3(
      worldXZ.x + rotPos.x + bentXZ.x,
      bentY,
      worldXZ.y + rotPos.z + bentXZ.y
    );

    // Tilt dome normal softly with wind so wind waves catch silky velvety highlights!
    vDomeNorm = normalize(rotNorm + vec3(worldDisp.x, 0.0, worldDisp.y) * (0.45 * tipFactor));

    // Coherent 2-octave drifting cloud-shadow wave synced 1:1 with SceneGround.
    vec2 cloudDrift = vec2(uMeadowTime * 0.026, uMeadowTime * 0.014);
    float cloudField = fieldNoise(worldXZ * 0.0072 + cloudDrift) * 0.68
      + fieldNoise(worldXZ * 0.0175 + cloudDrift * 1.45 + vec2(11.3, 5.7)) * 0.32;
    float cloudDapple = smoothstep(0.45, 0.78, cloudField) * smoothstep(0.30, 0.88, uMeadowGroundBrightness);
    vCloudShadow = cloudDapple;

    ${isFlower ? `
      float species = fieldHash(floor(worldXZ * 0.14) + vec2(3.1, 17.4));
      vec3 petalTint = species < 0.26 ? vec3(1.00, 0.99, 0.94)
        : species < 0.48 ? vec3(1.00, 0.90, 0.50)
        : species < 0.68 ? vec3(1.00, 0.80, 0.85)
        : species < 0.85 ? vec3(0.78, 0.86, 1.00)
        : vec3(0.89, 0.81, 1.00);
      vColor = color * mix(vec3(1.0), petalTint, step(0.52, position.y));
    ` : `
      // Exact ground turf color matching (macro biomes + hill sun + cloud dapple)
      // so roots merge invisibly into the meadow and tips glow with soft sunlit fluff!
      float macro = fieldNoise(worldXZ * 0.0075 + vec2(3.1, 12.7));
      float macroSwell = smoothstep(0.18, 0.84, macro * 0.62 + banks * 0.38);
      float turfBlend = smoothstep(0.10, 0.86, broad * 0.44 + banks * 0.32 + moss * 0.24);
      vec3 shadedTurf = mix(vec3(0.185, 0.385, 0.265), vec3(0.245, 0.455, 0.285), macroSwell);
      vec3 brightTurf = mix(vec3(0.455, 0.645, 0.315), vec3(0.585, 0.715, 0.310), macroSwell);
      vec3 groundCol = mix(shadedTurf, brightTurf, turfBlend);

      float broadSun = fieldNoise((worldXZ + uMeadowSunDir.xz * 2.2) * 0.078 + vec2(8.7, 4.0));
      float hillSun = clamp(0.55 + (broad - broadSun) * 1.45, 0.0, 1.0);
      groundCol *= 0.89 + 0.22 * hillSun;

      groundCol = mix(groundCol, groundCol * vec3(0.76, 0.86, 0.89), cloudDapple * 0.26);

      // Blend subtly with per-tuft organic variation + soft wall-base contact AO.
      vec3 tuftVar = mix(vec3(0.88, 0.99, 0.95), vec3(1.12, 1.06, 0.88), randB);
      float wallAo = mix(1.0, 0.80, edgeTrim * (1.0 - tipFactor * 0.65));
      vec3 baseCol = groundCol * color * tuftVar * wallAo;
      // Preserve root-to-turf seamless blend, then transition upper stalks into biome tips.
      float stalkBlend = smoothstep(0.18, 0.92, tipFactor);
      vec3 wheatCol = mix(vec3(0.62, 0.56, 0.24), vec3(0.95, 0.79, 0.34), smoothstep(0.42, 1.0, tipFactor));
      vec3 reedCol = mix(vec3(0.22, 0.38, 0.24), vec3(0.76, 0.68, 0.44), smoothstep(0.65, 1.0, tipFactor));
      baseCol = mix(baseCol, wheatCol * (0.90 + 0.18 * hillSun), wheatField * stalkBlend * 0.85);
      baseCol = mix(baseCol, reedCol * (0.88 + 0.20 * hillSun), reedField * stalkBlend * 0.82);
      // Slight shadow on trampled trails and dark charcoal charring on battle scorch craters.
      baseCol *= mix(1.0, 0.84, trample * 0.85);
      baseCol = mix(baseCol, vec3(0.11, 0.09, 0.07), scorch * 0.88);
      vColor = baseCol;
    `}

    vPlantWorldPos = worldPos;
    vMeadowShadeUv = (worldPos.xz - uMeadowShadeFrame.xy) / max(0.001, 2.0 * uMeadowShadeFrame.z) + 0.5;
    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`

const clipmapFragmentShader = (hasShadows: boolean, hasLanterns: boolean) => `
  in vec3 vColor;
  in vec3 vDomeNorm;
  in vec2 vBladeUv;
  in float vMeadowTip;
  in float vMeadowFade;
  in float vMeadowWindGust;
  in float vCloudShadow;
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
    vec3 domeN = normalize(vDomeNorm);
    vec3 viewDir = normalize(cameraPosition - vPlantWorldPos);
    float tipPresence = vMeadowTip * smoothstep(0.04, 0.72, vMeadowFade);

    // 1. Soft spherical-dome wrap lighting modulated by drifting cloud shadows.
    float sunVis = 1.0 - vCloudShadow * 0.72;
    float sunWrap = 0.68 + 0.32 * clamp(dot(domeN, uMeadowSunDir), 0.0, 1.0) * sunVis;
    // Subtle rounded midrib softness across each blade's width.
    float midrib = 0.96 + 0.09 * (1.0 - abs(vBladeUv.x)) * tipPresence;
    col *= sunWrap * midrib;

    // 2. Time-of-day atmospheric light grading matching SceneGround seamlessly.
    vec3 bladeLight = mix(uMeadowAmbientColor, uMeadowSunColor, (0.36 + 0.64 * tipPresence) * (0.45 + 0.55 * sunVis));
    col = mix(col * bladeLight * 1.08, col, uMeadowGroundBrightness * 0.48);
    col *= mix(0.45, 1.0, uMeadowGroundBrightness);
    col = mix(col, col * vec3(0.74, 0.85, 0.91), vCloudShadow * 0.30);

    // 3. Velvety "毛茸茸" grazing fuzz sheen (Charlie/velvet scatter on upper blades).
    float velvetGrazing = pow(1.0 - max(0.0, dot(domeN, viewDir)), 1.85);
    vec3 velvetTint = mix(vec3(0.66, 0.84, 0.40), uMeadowSunColor, 0.38);
    col = mix(col, max(col, velvetTint), velvetGrazing * tipPresence * 0.32 * uMeadowGroundBrightness * (0.35 + 0.65 * sunVis));

    // 4. Coherent sunlit wind-wave streaks: brighter crests, deeper shadowed troughs.
    col *= mix(0.88, 1.10, clamp(vMeadowWindGust, 0.0, 1.0) * tipPresence);
    vec3 windCrest = mix(vec3(0.68, 0.86, 0.32), uMeadowSunColor, 0.28);
    col = mix(col, max(col, windCrest), vMeadowWindGust * tipPresence * 0.34 * uMeadowGroundBrightness * (0.30 + 0.70 * sunVis));

    // 5. True backlit subsurface translucency (boosted at dawn/sunset low sun angles).
    float backDot = max(0.0, dot(-viewDir, uMeadowSunDir));
    float lowSun = 1.0 - smoothstep(0.14, 0.72, max(0.0, uMeadowSunDir.y));
    float sssBroad = pow(backDot, 2.2) * 0.24;
    float sssRim = pow(backDot, 5.5) * (0.34 + 0.48 * lowSun);
    vec3 sssTint = mix(vec3(0.62, 0.82, 0.20), uMeadowSunColor, 0.50 + 0.38 * lowSun);
    col += sssTint * ((sssBroad + sssRim) * tipPresence * uMeadowBacklight * uMeadowGroundBrightness * sunVis);
    col = col / (vec3(1.0) + max(vec3(0.0), col - vec3(0.78)) * 1.10);

    ${hasShadows ? `
      if (uMeadowShadeActive > 0.5) {
        float shade = textureLod(uMeadowShadeMap, vMeadowShadeUv, 1.0).a;
        col *= mix(vec3(1.0), vec3(0.49, 0.58, 0.86), shade);
      }
    ` : ''}

    ${hasLanterns ? `
      if (uLanternGlow > 0.001 && uLampCount > 0) {
        vec3 warmRaw = evalTiledNightLamps(vPlantWorldPos + vec3(0.0, 0.28, 0.0), vec3(0.0, 1.0, 0.0), 0.58);
        vec3 cappedWarm = warmRaw / (vec3(1.0) + warmRaw * 0.30);
        float tipCatch = 1.0 + tipPresence * 0.55;
        col += (col + vec3(0.10, 0.072, 0.036)) * cappedWarm * (1.95 * tipCatch * min(1.5, uLanternGlow));
      }
    ` : ''}

    // Match SceneGround's grazing-angle + far-distance aerial perspective so looking steeply down
    // on large worlds never washes out grass into pale horizon fog while the ground stays rich green.
    float plantDist = length(cameraPosition.xz - vPlantWorldPos.xz);
    float eyeSlope = abs(viewDir.y);
    float aerialDist = smoothstep(320.0, 1050.0, plantDist);
    float aerialAngle = 1.0 - smoothstep(0.006, 0.135, eyeSlope);
    float plantAerial = max(aerialDist * 0.62, aerialAngle * 0.78);
    col = mix(col, uMeadowHorizonColor, clamp(plantAerial, 0.0, 0.86));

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
  quality = 'ultra',
}: GpuMeadowClipmapProps) {
  const preset = QUALITY_PRESETS[quality]
  const maskHandle = createExclusionMaskHandle(bricks, centerX, centerZ, radius, openWater)
  const dynamicField = createMeadowDynamicField(centerX, centerZ, radius)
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
    uClipTier0: meadowEnv.uClipTier0,
    uClipTier1: meadowEnv.uClipTier1,
    uClipTier2: meadowEnv.uClipTier2,
    uMeadowCursor: meadowEnv.uMeadowCursor,
    uMeadowActors: meadowEnv.uMeadowActors,
    uMeadowActorCount: meadowEnv.uMeadowActorCount,
    uMeadowMaskTex: { value: maskHandle?.texture ?? null },
    uMeadowDynamicTex: { value: dynamicField.texture },
    uMaskFrame: { value: new Vector3(centerX, centerZ, radius) },
    uHasMask: { value: maskHandle ? 1 : 0 },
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

  const grassBase = createClipmapGrassGeometry(preset.rows, preset.blades)
  // Keep original seed ranges, but put the near tier last so it can be
  // omitted with a single instanceCount change and no buffer uploads.
  const nearCount = preset.tier0 ** 2
  const outerCount = preset.tier1 ** 2 + preset.tier2 ** 2
  const grassGeo = buildClipmapInstancedGeometry(grassBase, [
    { grid: preset.tier1, tierId: 1, seedOffset: nearCount },
    { grid: preset.tier2, tierId: 2, seedOffset: nearCount + preset.tier1 ** 2 },
    { grid: preset.tier0, tierId: 0, seedOffset: 0 },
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
  const flowerGeo = buildClipmapInstancedGeometry(flowerBase, [{ grid: preset.flowers, tierId: 0, seedOffset: 0 }])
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
    dynamicField,
    updateVisibility() {
      // Match the vertex shader's rejection thresholds. All fade factors are in [0, 1].
      const visible = meadowEnv.uMeadowLiveFocus.value.z > 0.005
      grass.visible = visible
      flowers.visible = visible
      grassGeo.instanceCount = outerCount + (meadowEnv.uClipTier0.value.w > 0.005 ? nearCount : 0)
    },
    updateMask: (nextBricks: readonly PlacedBrick[], nextWater?: Pick<Footprint, 'minX' | 'maxX' | 'minZ' | 'maxZ'>) => {
      maskHandle?.update(nextBricks, nextWater)
    },
    dispose() {
      for (const mesh of [grass, flowers]) mesh.removeFromParent()
      grassGeo.dispose()
      grassBase.dispose()
      grassMat.dispose()
      flowerGeo.dispose()
      flowerBase.dispose()
      flowerMat.dispose()
      maskHandle?.dispose()
      dynamicField.dispose()
    },
  }
}
