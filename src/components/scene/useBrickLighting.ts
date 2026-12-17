import { createContext, useContext, useLayoutEffect, useMemo } from 'react'
import { Data3DTexture, LinearFilter, RGFormat, Vector2, Vector3, type InstancedMesh, type MeshStandardMaterial, type WebGLProgramParametersWithUniforms } from 'three'
import { getBrickLightField } from '../../lib/brickLightField'
import { applyBuildingShadow } from '../../lib/buildingShadow'
import { sunDirection } from '../../lib/sceneLighting'
import type { PlacedBrick } from '../../types/bricks'

const createLighting = (softModelShadows: boolean, warm: boolean) => {
  const key = warm ? 'brick-hearth-v2' : 'brick-contact-v4'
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
      reflectedLight.indirectDiffuse *= contact;
      // The rig has no environment map. A restrained sky reflection on
      // grazing plastic keeps a black hull legible without lifting whites.
      float rim = 1. - saturate(dot(normal, geometryViewDir));
      vec3 skyFill = mix(vec3(.91,.68,.50), vec3(.62,.78,.92), .5 + .5 * probeNormal.y);
      reflectedLight.indirectSpecular += skyFill * contact * (.014 + .024 * rim * rim);
      ${warm ? `
        // A faint neutral reflection keeps the black moulds around a
        // flame legible. No additive screen-space bloom or extra light.
        reflectedLight.indirectDiffuse += (diffuseColor.rgb + .06) * vec3(.88,.31,.065) * shade.g;
        reflectedLight.directDiffuse *= contact;
      ` : `
        float sunBlock = shade.g * smoothstep(.0,.5,dot(probeNormal, uBrickSun));
        vec3 sunlight = mix(vec3(1.), vec3(.20,.32,.48), sunBlock);
        reflectedLight.directDiffuse *= contact * sunlight;
        reflectedLight.directSpecular *= sunlight;
      `}
    `)
  }
  return { softModelShadows, uniforms, localOrigin: new Vector3(), hooks: { onBeforeCompile, customProgramCacheKey: () => key } }
}

// Large worlds can skip the contact volume and still receive sun shadows.
export const BuildingShadows = createContext(false)
export const BrickLighting = createContext<ReturnType<typeof createLighting> | null>(null)

export const useBrickLighting = (bricks: PlacedBrick[] | undefined, directional: boolean, softModelShadows = false) => {
  const field = useMemo(() => bricks && getBrickLightField(bricks, directional, softModelShadows), [bricks, directional, softModelShadows])
  const active = Boolean(field)
  const warm = field?.warm ?? false
  const lighting = useMemo(() => active ? createLighting(softModelShadows, warm) : null, [active, softModelShadows, warm])
  useLayoutEffect(() => {
    if (!field || !lighting) return
    const { width, height, depth, originX, originY, originZ, dy, data } = field
    const texture = new Data3DTexture(data, width, depth, height)
    texture.format = RGFormat
    texture.minFilter = texture.magFilter = LinearFilter
    texture.needsUpdate = true
    const { uniforms } = lighting
    uniforms.uBrickLight.value = texture
    lighting.localOrigin.set(originX, originY, originZ)
    uniforms.uProbeOrigin.value.copy(lighting.localOrigin)
    uniforms.uProbeScale.value.set(1 / width, 1 / (height * dy), 1 / depth)
    uniforms.uProbeOffset.value.set(.62 / width, .62 / height, .62 / depth)
    return () => { uniforms.uBrickLight.value = null; texture.dispose() }
  }, [field, lighting])
  return lighting
}

// Keep the cache's studio material pristine, including its camera cutaway
// and picking behaviour. Visibility changes update the shared volume only.
export const useLitBrickBatch = (mesh: InstancedMesh, print: boolean) => {
  const lighting = useContext(BrickLighting)
  const building = useContext(BuildingShadows)
  useLayoutEffect(() => {
    if ((!lighting && !building) || print) return
    const studio = mesh.material as MeshStandardMaterial
    const lit = studio.clone()
    lit.onBeforeCompile = (shader, renderer) => {
      studio.onBeforeCompile(shader, renderer)
      lighting?.hooks.onBeforeCompile(shader)
      if (building) applyBuildingShadow(shader)
    }
    lit.customProgramCacheKey = () => studio.customProgramCacheKey()
      + (lighting ? '-' + lighting.hooks.customProgramCacheKey() : '') + (building ? '-plane' : '')
    mesh.material = lit
    return () => { mesh.material = studio; lit.dispose() }
  }, [mesh, print, lighting, building])
}
