import { memo, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { CanvasTexture, CustomBlending, DoubleSide, OneFactor, OneMinusSrcAlphaFactor, SrcAlphaFactor, Vector2, Vector3, type Group, type ShaderMaterial } from 'three'
import { getBrickBounds } from '../../lib/planUtils'
import { colorOpacity } from '../../data/basicBricks'
import { projectSunShadow } from '../../lib/sceneLighting'
import { groundGridCoverageGLSL, sceneGroundMaterialIndex, type MeadowProjectedShade, type SceneGroundMode } from '../../lib/sceneGround'
import type { PlacedBrick } from '../../types/bricks'

const vertexShader = `
  varying vec2 vWorldGridPosition;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorldGridPosition = world.xz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`
const fragmentShader = `
  varying vec2 vWorldGridPosition;
  uniform vec2 uCenter;
  uniform float uFadeStart;
  uniform float uFadeEnd;
  uniform int uGroundMode;
  uniform bool uMeadowContact;
  uniform sampler2D uContact;
  #ifdef SUNLIT
  uniform sampler2D uShade;
  uniform bool uProjected;
  #ifdef VESSEL_SHADOW
  uniform sampler2D uVesselShade;
  uniform vec3 uVesselFrame, uVesselOffset;
  #endif
  #endif
  float fieldHash(vec2 p) {
    vec3 k = fract(vec3(p.xyx) * .1031);
    k += dot(k,k.yzx + 33.33);
    return fract((k.x + k.y) * k.z);
  }
  float fieldNoise(vec2 p) {
    vec2 cell = floor(p);
    vec2 blend = smoothstep(vec2(0.), vec2(1.), fract(p));
    return mix(mix(fieldHash(cell), fieldHash(cell + vec2(1.,0.)), blend.x),
               mix(fieldHash(cell + vec2(0.,1.)), fieldHash(cell + vec2(1.,1.)), blend.x), blend.y);
  }
  ${groundGridCoverageGLSL}
  void main() {
    float distanceFromCenter = length(vWorldGridPosition - uCenter);
    float fade = 1.0 - smoothstep(uFadeStart, uFadeEnd, distanceFromCenter);
    // A meadow extends behind the vegetation; don't show a grassy disc
    // floating on the editor background during a low-angle view.
    if (uGroundMode == 3 && cameraPosition.y > 0.) {
      fade = 1. - smoothstep(max(76.,uFadeEnd*1.32),max(128.,uFadeEnd*2.5),distanceFromCenter);
    }
    if (fade <= 0.001) discard;
    vec2 uv = (vWorldGridPosition - uCenter) / (2. * uFadeEnd) + .5;
    float shade = 0.;
    #ifdef SUNLIT
    if (uProjected) {
      #ifdef SOFT_MODEL_SHADOWS
      // Reuse the existing 1024² union mask's mip chain. The fine level
      // anchors the feet and the wider level softens the outer silhouette.
      shade = mix(textureLod(uShade, uv, 1.5).a, textureLod(uShade, uv, 3.).a, .55);
      #else
      vec2 d = vec2(.0008, .0008);
      shade = (texture2D(uShade, uv+d).a + texture2D(uShade, uv-d).a
        + texture2D(uShade, uv+vec2(d.x,-d.y)).a + texture2D(uShade, uv+vec2(-d.x,d.y)).a) * .25;
      #endif
    }
    #ifdef VESSEL_SHADOW
    vec2 hullUV = (vWorldGridPosition - uVesselFrame.xy - uVesselOffset.xz) / (2. * uVesselFrame.z) + .5;
    if (all(greaterThan(hullUV, vec2(0.))) && all(lessThan(hullUV, vec2(1.)))) {
      shade = max(shade, textureLod(uVesselShade, hullUV, 1.3).a);
    }
    #endif
    #endif
    // Ground material is a choice. Lighting only overlays shadows; it no
    // longer replaces the edit grid or changes the selected material.
    if (uGroundMode == 1) {
      vec3 toEye = cameraPosition - vec3(vWorldGridPosition.x, 0., vWorldGridPosition.y);
      float slope = abs(toEye.y) * inversesqrt(max(.0001, dot(toEye, toEye)));
      vec3 floorTint = mix(vec3(.69,.78,.76), vec3(.51,.66,.73), smoothstep(-.14,.73,uv.x-uv.y*.44));
      floorTint = mix(vec3(.82,.85,.83), floorTint, smoothstep(.04,.76,slope));
      gl_FragColor = vec4(mix(floorTint, vec3(.30,.40,.50), shade*.65), fade*.95);
      return;
    }
    if (uGroundMode == 3) {
      vec2 p = vWorldGridPosition;
      float broad = fieldNoise(p * .085 + vec2(8.7,4.0));
      float banks = fieldNoise(vec2(p.x+p.y*.28, p.y-p.x*.28)*.039 + vec2(21.,14.));
      float moss = fieldNoise(p*.31 + vec2(4.3,11.2));
      float tufts = fieldNoise(p*.81 + vec2(9.4,4.5));
      vec2 sweep = vec2(p.x-p.y*.24, p.y+p.x*.24);
      float pixel = max(length(dFdx(p)), length(dFdy(p)));
      // Painted short strokes in the surface, not blurred streaks under
      // the taller meshes. Jitter breaks up the math grid; mip-style
      // attenuation keeps the pattern from crawling in distant views.
      vec2 brushSpace = sweep * vec2(5.8,4.1);
      vec2 brushCell = floor(brushSpace);
      float seed = fieldHash(brushCell + vec2(11.,9.));
      vec2 tip = fract(brushSpace) - .5 - (vec2(seed,fieldHash(brushCell+8.4))-.5)*.43;
      float mark = (1.-smoothstep(.045,.17,abs(tip.x-(seed-.14)*tip.y)))
        * (1.-smoothstep(.10,.43,abs(tip.y)));
      float nap = mark*(seed*.096-.054)*mix(.46,1.,tufts)*(1.-smoothstep(.09,.32,pixel));
      float turfBlend = smoothstep(.14,.84,broad*.47+banks*.34+moss*.19);
      vec3 shadedTurf = vec3(.315,.476,.309);
      vec3 brightTurf = vec3(.565,.679,.395);
      vec3 surface = mix(shadedTurf,brightTurf,turfBlend) + (tufts-.5)*vec3(.026,.030,.019) + nap;
      // Broken soil-coloured flecks where natural grass cover thins.
      float dry = smoothstep(.59,.83,fieldNoise(p*.15+vec2(37.,11.))*.71+moss*.29);
      surface = mix(surface,vec3(.570,.516,.356),dry*.23);
      if (uMeadowContact && all(greaterThan(uv,vec2(0.))) && all(lessThan(uv,vec2(1.)))) {
        float contact = mix(textureLod(uContact,uv,1.5).a,textureLod(uContact,uv,2.9).a,.55);
        surface = mix(surface,vec3(.373,.365,.254),contact*(.42+moss*.18));
      }
      surface = mix(surface,vec3(.255,.393,.329),shade*.69);
      float depth = length(cameraPosition.xz-p);
      float aerial = smoothstep(max(24.,uFadeStart*.22),max(95.,uFadeEnd*.78),depth);
      surface = mix(surface,vec3(.57,.67,.574),aerial*.54);
      gl_FragColor = vec4(surface,fade);
      return;
    }
    if (uGroundMode == 2) {
      vec2 p = vWorldGridPosition;
      float clouds = fieldNoise(p * .085 + vec2(8.7,4.0));
      float detail = fieldNoise(p * .55);
      float grain = (fieldNoise(p * 3.1) - .5) * (1. - smoothstep(.16,.52,max(length(dFdx(p)),length(dFdy(p)))));
      float brush = smoothstep(.18,.86,clouds*.77+detail*.23);
      vec3 surface = mix(vec3(.70,.58,.42),vec3(.86,.76,.56),brush) + grain*.055;
      vec3 shadowTint = vec3(.40,.39,.40);
      gl_FragColor = vec4(mix(surface, shadowTint, shade*.60), fade*.97);
      return;
    }
    vec2 pixelSize = fwidth(vWorldGridPosition);
    float minor = gridLine(vWorldGridPosition, pixelSize, 1.0);
    float major = gridLine(vWorldGridPosition, pixelSize, 5.0);
    vec3 color = mix(vec3(0.843,0.871,0.902), vec3(0.710,0.757,0.804), minor * 0.58);
    color = mix(color, vec3(0.514,0.588,0.663), major * 0.82);
    gl_FragColor = vec4(mix(color, vec3(.36,.43,.53), shade*.57), (0.72 + minor * 0.12 + major * 0.13) * fade);
  }
`

function projectedShade(shadowBricks: PlacedBrick[], centerX: number, centerZ: number, radius: number, pixels: number) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = pixels
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.translate(pixels / 2, pixels / 2)
  ctx.scale(pixels / (2 * radius), pixels / (2 * radius))
  ctx.translate(-centerX, -centerZ)
  for (const brick of shadowBricks) {
    if (colorOpacity[brick.color] < 1) continue
    const bounds = getBrickBounds(brick)
    if (!bounds || bounds.maxY <= 0) continue
    ctx.beginPath()
    for (const [x, z] of projectSunShadow(bounds)) ctx.lineTo(x, z)
    ctx.fill()
  }
  const texture = new CanvasTexture(canvas)
  texture.flipY = false
  return texture
}

/** Two triangles keep background picking available across the visible ground.
 * The world-aligned grid fades only beyond the padded scene bounds. */
export const SceneGround = memo(function SceneGround({ receiveShadow, fade, onBackgroundClick, sunlit, mode = 'grid', shadowBricks, vesselShadow, vesselOffset, meadowBricks, meadowShadows, softModelShadows = false }: {
  receiveShadow: boolean
  sunlit?: boolean
  mode?: SceneGroundMode
  softModelShadows?: boolean
  shadowBricks?: PlacedBrick[]
  vesselShadow?: PlacedBrick[]
  vesselOffset?: Vector3
  meadowBricks?: readonly PlacedBrick[]
  meadowShadows?: MeadowProjectedShade
  fade: { centerX: number; centerZ: number; start: number; end: number }
  onBackgroundClick: () => boolean
}) {
  const hasVessel = Boolean(vesselShadow?.length && vesselOffset)
  const variant = hasVessel ? 'voyage' : softModelShadows ? 'model' : sunlit ? 'sun' : 'studio'
  const invalidate = useThree(state => state.invalidate)
  const group = useRef<Group>(null)
  const material = useRef<ShaderMaterial>(null)
  const uniforms = useMemo(() => ({
    uCenter: { value: new Vector2() },
    uFadeStart: { value: 0 },
    uFadeEnd: { value: 1 },
    uProjected: { value: false },
    uGroundMode: { value: 0 },
    uShade: { value: null as CanvasTexture | null },
    uVesselShade: { value: null as CanvasTexture | null },
    uVesselFrame: { value: new Vector3(0, 0, 1) },
    uVesselOffset: { value: new Vector3() },
    uMeadowContact: { value: false },
    uContact: { value: null as CanvasTexture | null },
  }), [])
  // A single small mask gives the set a soft soil/skirt along its footing.
  // No grass pass, brick geometry or collision is changed by this decal.
  useLayoutEffect(() => {
    if (!meadowBricks?.length) return
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 512
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.translate(256, 256)
    ctx.scale(256 / fade.end, 256 / fade.end)
    ctx.translate(-fade.centerX, -fade.centerZ)
    for (const brick of meadowBricks) {
      if ((colorOpacity[brick.color] ?? 1) < 1) continue
      const b = getBrickBounds(brick)
      if (!b || b.minY > .50 || b.maxY < -.02) continue
      ctx.fillRect(b.minX - .40, b.minZ - .40, b.maxX - b.minX + .80, b.maxZ - b.minZ + .80)
    }
    const texture = new CanvasTexture(canvas)
    texture.flipY = false
    uniforms.uContact.value = texture
    uniforms.uMeadowContact.value = true
    if (material.current) material.current.uniformsNeedUpdate = true
    invalidate()
    return () => {
      uniforms.uMeadowContact.value = false
      uniforms.uContact.value = null
      texture.dispose()
    }
  }, [meadowBricks, fade.centerX, fade.centerZ, fade.end, uniforms, invalidate])
  // Keep the moving silhouette out of the stationary atlas. Bake a small
  // local mask once; motion changes only the shared offset uniform.
  useLayoutEffect(() => {
    if (!vesselShadow?.length || !vesselOffset) return
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
    for (const brick of vesselShadow) {
      const bounds = getBrickBounds(brick)
      if (!bounds) continue
      for (const [x, z] of projectSunShadow(bounds)) {
        minX = Math.min(minX, x); maxX = Math.max(maxX, x)
        minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z)
      }
    }
    if (!Number.isFinite(minX)) return
    const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2
    const radius = Math.max(maxX - minX, maxZ - minZ) / 2 + 1
    const texture = projectedShade(vesselShadow, cx, cz, radius, 256)
    if (!texture) return
    uniforms.uVesselShade.value = texture
    uniforms.uVesselFrame.value.set(cx, cz, radius)
    uniforms.uVesselOffset.value = vesselOffset
    if (material.current) material.current.uniformsNeedUpdate = true
    invalidate()
    return () => { uniforms.uVesselShade.value = null; texture.dispose() }
  }, [vesselShadow, vesselOffset, uniforms, invalidate])
  // One union mask, not thousands of translucent decals. Rebuilt when the
  // visible plan changes, never for camera motion, actor updates or hovering.
  useLayoutEffect(() => {
    if (!shadowBricks?.length) return
    const texture = projectedShade(shadowBricks, fade.centerX, fade.centerZ, fade.end, 1024)
    if (!texture) return
    uniforms.uShade.value = texture
    uniforms.uProjected.value = true
    if (meadowShadows) {
      meadowShadows.uMeadowShadeMap.value = texture
      meadowShadows.uMeadowShadeFrame.value.set(fade.centerX, fade.centerZ, fade.end)
      meadowShadows.uMeadowShadeActive.value = 1
      invalidate()
    }
    if (material.current) material.current.uniformsNeedUpdate = true
    return () => {
      uniforms.uShade.value = null
      uniforms.uProjected.value = false
      if (meadowShadows) {
        meadowShadows.uMeadowShadeActive.value = 0
        meadowShadows.uMeadowShadeMap.value = null
      }
      texture.dispose()
    }
  }, [shadowBricks, fade.centerX, fade.centerZ, fade.end, meadowShadows, uniforms, invalidate])
  useLayoutEffect(() => {
    // Keep the uniform container stable: replacing it can leave the compiled
    // material uploading the original scene's small fade radius.
    uniforms.uCenter.value.set(fade.centerX, fade.centerZ)
    uniforms.uFadeStart.value = fade.start
    uniforms.uFadeEnd.value = fade.end
    uniforms.uGroundMode.value = sceneGroundMaterialIndex[mode]
    if (material.current) material.current.uniformsNeedUpdate = true
    invalidate()
  }, [fade.centerX, fade.centerZ, fade.start, fade.end, mode, uniforms, invalidate])
  useFrame(({ camera }) => {
    if (!group.current) return
    group.current.position.set(camera.position.x, 0, camera.position.z)
    group.current.scale.set(camera.far * 2 + 2, 1, camera.far * 2 + 2)
  })
  const release = (event: ThreeEvent<PointerEvent>) => {
    // The plane is also behind every brick. Only a release whose nearest hit
    // is the ground is a background gesture, regardless of click synthesis.
    if (event.button === 0 && event.intersections[0]?.object === event.object && onBackgroundClick()) event.stopPropagation()
  }
  return <group ref={group}>
    {receiveShadow && <mesh rotation={[-Math.PI/2,0,0]} position={[0,-.02,0]} receiveShadow raycast={() => null}>
      <planeGeometry args={[1,1]} /><shadowMaterial transparent color={sunlit ? '#243957' : '#000000'} opacity={sunlit ? .39 : .14} depthWrite={false} />
    </mesh>}
    {/* Draw the faded grid as a background before all model surfaces. Keeping
        it out of the transparent queue avoids depth competition with bottom
        faces when viewing the ground from below. Custom alpha blending keeps
        the existing soft edge while using the opaque queue's stable order. */}
    <mesh rotation={[-Math.PI/2,0,0]} position={[0,-.01,0]} renderOrder={-1000} onPointerUp={release}>
      <planeGeometry args={[1,1]} />
      <shaderMaterial key={variant} ref={material} uniforms={uniforms} vertexShader={vertexShader}
        fragmentShader={(hasVessel ? '#define VESSEL_SHADOW\n' : '') + (sunlit ? '#define SUNLIT\n' : '') + (softModelShadows ? '#define SOFT_MODEL_SHADOWS\n' : '') + fragmentShader}
        transparent={false} blending={CustomBlending} blendSrc={SrcAlphaFactor} blendDst={OneMinusSrcAlphaFactor} blendSrcAlpha={OneFactor} blendDstAlpha={OneMinusSrcAlphaFactor} depthTest={false} depthWrite={false} side={DoubleSide} toneMapped={false} />
    </mesh>
  </group>
})
