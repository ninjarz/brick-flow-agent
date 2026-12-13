import { createContext, useContext, useLayoutEffect, useMemo } from 'react'
import { Data3DTexture, LinearFilter, RGFormat, Vector2, Vector3, type InstancedMesh, type MeshStandardMaterial, type WebGLProgramParametersWithUniforms } from 'three'
import { getBrickLightField } from '../../lib/brickLightField'
import { sunDirection } from '../../lib/sceneLighting'
import type { PlacedBrick } from '../../types/bricks'

const key = 'brick-contact-v3'

const createLighting = (softModelShadows: boolean) => {
  const uniforms = {
    // Rounded moulds can be well inside their box-shaped occupancy cells.
    // Bound the compounded contact and projected shade, not the albedo.
    uProbeStrength: { value: softModelShadows ? new Vector2(.84, .90) : new Vector2(1, 1) },
    uBrickLight: { value: null as Data3DTexture | null },
    uProbeOrigin: { value: new Vector3() },
    uProbeScale: { value: new Vector3() },
    uProbeOffset: { value: new Vector3() },
    uBrickSun: { value: new Vector3(sunDirection.x, sunDirection.y, sunDirection.z).normalize() },
  }
  const onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, uniforms)
    shader.fragmentShader = `
      uniform highp sampler3D uBrickLight;
      uniform vec2 uProbeStrength;
      uniform vec3 uProbeOrigin, uProbeScale, uProbeOffset, uBrickSun;
    ` + shader.fragmentShader.replace('#include <aomap_fragment>', `
      #include <aomap_fragment>
      // Sample just outside the face, in world space. Camera movement never
      // moves the light or requires a bake. Texture order is X, Z, height.
      vec3 probePoint = cameraPosition - vViewPosition * mat3(viewMatrix);
      vec3 probeNormal = normal * mat3(viewMatrix);
      vec3 probe = (probePoint - uProbeOrigin) * uProbeScale + probeNormal * uProbeOffset;
      vec2 shade = texture(uBrickLight, probe.xzy).rg * uProbeStrength;
      vec3 contact = mix(vec3(1.), vec3(.32,.40,.49), shade.r);
      float sunBlock = shade.g * smoothstep(.0,.5,dot(probeNormal, uBrickSun));
      vec3 sunlight = mix(vec3(1.), vec3(.20,.32,.48), sunBlock);
      reflectedLight.indirectDiffuse *= contact;
      reflectedLight.directDiffuse *= contact * sunlight;
      reflectedLight.directSpecular *= sunlight;
    `)
  }
  return { softModelShadows, uniforms, hooks: { onBeforeCompile, customProgramCacheKey: () => key } }
}

export const BrickLighting = createContext<ReturnType<typeof createLighting> | null>(null)

export const useBrickLighting = (bricks: PlacedBrick[] | undefined, directional: boolean, softModelShadows = false, strength = 1) => {
  const field = useMemo(() => bricks && getBrickLightField(bricks, directional, softModelShadows), [bricks, directional, softModelShadows])
  const active = Boolean(field)
  const lighting = useMemo(() => active ? createLighting(softModelShadows) : null, [active, softModelShadows])
  useLayoutEffect(() => {
    if (!field || !lighting) return
    const { width, height, depth, originX, originY, originZ, dy, data } = field
    const texture = new Data3DTexture(data, width, depth, height)
    texture.format = RGFormat
    texture.minFilter = texture.magFilter = LinearFilter
    texture.needsUpdate = true
    const { uniforms } = lighting
    uniforms.uBrickLight.value = texture
    uniforms.uProbeOrigin.value.set(originX, originY, originZ)
    uniforms.uProbeScale.value.set(1 / width, 1 / (height * dy), 1 / depth)
    uniforms.uProbeOffset.value.set(.62 / width, .62 / height, .62 / depth)
    return () => { uniforms.uBrickLight.value = null; texture.dispose() }
  }, [field, lighting])
  useLayoutEffect(() => {
    lighting?.uniforms.uProbeStrength.value.set(
      (softModelShadows ? .84 : 1) * strength,
      (softModelShadows ? .90 : 1) * strength,
    )
  }, [lighting, softModelShadows, strength])
  return lighting
}

// Keep the cache's studio material pristine, including its camera cutaway
// and picking behaviour. Visibility changes update the shared volume only.
export const useLitBrickBatch = (mesh: InstancedMesh, print: boolean) => {
  const lighting = useContext(BrickLighting)
  useLayoutEffect(() => {
    if (!lighting || print) return
    const studio = mesh.material as MeshStandardMaterial
    const lit = studio.clone()
    lit.onBeforeCompile = (shader, renderer) => {
      studio.onBeforeCompile(shader, renderer)
      lighting.hooks.onBeforeCompile(shader)
    }
    lit.customProgramCacheKey = () => studio.customProgramCacheKey() + '-' + key
    mesh.material = lit
    return () => { mesh.material = studio; lit.dispose() }
  }, [mesh, print, lighting])
}
