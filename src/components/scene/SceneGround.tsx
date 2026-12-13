import { memo, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { CanvasTexture, CustomBlending, DoubleSide, OneFactor, OneMinusSrcAlphaFactor, SrcAlphaFactor, Vector2, type Group, type ShaderMaterial } from 'three'
import { getBrickBounds } from '../../lib/planUtils'
import { colorOpacity } from '../../data/basicBricks'
import { projectSunShadow } from '../../lib/sceneLighting'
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
  #ifdef SUNLIT
  uniform sampler2D uShade;
  uniform bool uProjected;
  uniform bool uStage;
  uniform float uShadowStrength;
  #endif
  float gridLine(vec2 coordinate, float spacing) {
    vec2 scaled = coordinate / spacing;
    vec2 width = max(fwidth(scaled), vec2(0.0001));
    vec2 distanceToLine = abs(fract(scaled - 0.5) - 0.5) / width;
    return 1.0 - min(min(distanceToLine.x, distanceToLine.y), 1.0);
  }
  void main() {
    float distanceFromCenter = length(vWorldGridPosition - uCenter);
    float fade = 1.0 - smoothstep(uFadeStart, uFadeEnd, distanceFromCenter);
    if (fade <= 0.001) discard;
    #ifdef SUNLIT
    vec2 uv = (vWorldGridPosition - uCenter) / (2. * uFadeEnd) + .5;
    float shade = 0.;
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
    if (uStage) {
      // A fixed mineral wash under the model; at grazing angles it merges
      // softly with the existing sky. Leave the cast shadows on the same plane.
      vec3 toEye = cameraPosition - vec3(vWorldGridPosition.x, 0., vWorldGridPosition.y);
      float slope = abs(toEye.y) * inversesqrt(max(.0001, dot(toEye, toEye)));
      vec3 floorTint = mix(vec3(.69,.78,.76), vec3(.51,.66,.73), smoothstep(-.14,.73,uv.x-uv.y*.44));
      floorTint = mix(vec3(.82,.85,.83), floorTint, smoothstep(.04,.76,slope));
      gl_FragColor = vec4(mix(floorTint, vec3(.30,.40,.50), shade*.65*uShadowStrength), fade*.95);
      return;
    }
    #endif
    float pixelSize = max(fwidth(vWorldGridPosition.x), fwidth(vWorldGridPosition.y));
    float minor = gridLine(vWorldGridPosition, 1.0) * (1.0 - smoothstep(0.5, 1.5, pixelSize));
    float major = gridLine(vWorldGridPosition, 5.0) * (1.0 - smoothstep(2.5, 7.5, pixelSize));
    #ifdef SUNLIT
    vec3 sand = mix(vec3(.94,.86,.72), vec3(.65,.76,.79), smoothstep(.08,.83,uv.x-uv.y*.44));
    sand = mix(sand, vec3(.34,.43,.56), shade*.65*uShadowStrength);
    sand *= 1. - minor*.05 - major*.11;
    gl_FragColor = vec4(sand, fade*.95);
    #else
    vec3 color = mix(vec3(0.843,0.871,0.902), vec3(0.710,0.757,0.804), minor * 0.58);
    color = mix(color, vec3(0.514,0.588,0.663), major * 0.82);
    gl_FragColor = vec4(color, (0.72 + minor * 0.12 + major * 0.13) * fade);
    #endif
  }
`

/** Two triangles keep background picking available across the visible ground.
 * The world-aligned grid fades only beyond the padded scene bounds. */
export const SceneGround = memo(function SceneGround({ receiveShadow, fade, onBackgroundClick, sunlit, stage = false, shadowBricks, softModelShadows = false, shadowStrength = 1 }: {
  receiveShadow: boolean
  sunlit?: boolean
  stage?: boolean
  softModelShadows?: boolean
  shadowStrength?: number
  shadowBricks?: PlacedBrick[]
  fade: { centerX: number; centerZ: number; start: number; end: number }
  onBackgroundClick: () => boolean
}) {
  const variant = softModelShadows ? 'model' : sunlit ? 'sun' : 'studio'
  const group = useRef<Group>(null)
  const material = useRef<ShaderMaterial>(null)
  const uniforms = useMemo(() => ({
    uCenter: { value: new Vector2() },
    uFadeStart: { value: 0 },
    uFadeEnd: { value: 1 },
    uProjected: { value: false },
    uStage: { value: false },
    uShadowStrength: { value: 1 },
    uShade: { value: null as CanvasTexture | null },
  }), [])
  // One union mask, not thousands of translucent decals. Rebuilt when the
  // visible plan changes, never for camera motion, actor updates or hovering.
  useLayoutEffect(() => {
    if (!shadowBricks?.length) return
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1024
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.translate(512, 512)
    ctx.scale(512 / fade.end, 512 / fade.end)
    ctx.translate(-fade.centerX, -fade.centerZ)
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
    uniforms.uShade.value = texture
    uniforms.uProjected.value = true
    if (material.current) material.current.uniformsNeedUpdate = true
    return () => {
      uniforms.uShade.value = null
      uniforms.uProjected.value = false
      texture.dispose()
    }
  }, [shadowBricks, fade.centerX, fade.centerZ, fade.end, uniforms])
  useLayoutEffect(() => {
    // Keep the uniform container stable: replacing it can leave the compiled
    // material uploading the original scene's small fade radius.
    uniforms.uCenter.value.set(fade.centerX, fade.centerZ)
    uniforms.uFadeStart.value = fade.start
    uniforms.uFadeEnd.value = fade.end
    uniforms.uStage.value = stage
    uniforms.uShadowStrength.value = shadowStrength
    if (material.current) material.current.uniformsNeedUpdate = true
  }, [fade.centerX, fade.centerZ, fade.start, fade.end, stage, shadowStrength, uniforms])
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
        fragmentShader={(sunlit ? '#define SUNLIT\n' : '') + (softModelShadows ? '#define SOFT_MODEL_SHADOWS\n' : '') + fragmentShader}
        transparent={false} blending={CustomBlending} blendSrc={SrcAlphaFactor} blendDst={OneMinusSrcAlphaFactor} blendSrcAlpha={OneFactor} blendDstAlpha={OneMinusSrcAlphaFactor} depthTest={false} depthWrite={false} side={DoubleSide} toneMapped={false} />
    </mesh>
  </group>
})
