import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { Vector2, Vector4, type Vector3 } from 'three'
import type { PlacedBrick } from '../../types/bricks'
import type { WorldVoyage } from '../../types/world'
import type { VoyageChannel } from '../../lib/voyageRender'

const vertexShader = /* glsl */ `
  varying vec2 vWater;
  void main() {
    vWater = vec2(position.x, -position.y);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }
`

const fragmentShader = /* glsl */ `
  varying vec2 vWater;
  uniform vec2 uHalfSpan, uMotion;
  uniform vec4 uDeck;
  uniform vec3 uOffset;
  void main() {
    float t = uMotion.x;
    vec2 p = vWater;
    float tide = sin(p.x*.43 + p.y*.61 - t*.87);
    float swell = sin(p.y*1.1 + sin(p.x*.77 - t*.65) + t*.47);
    // A soft, irregular bank, not a second rectangular base plate.
    float bank = length(max(abs(p) - uHalfSpan + 7., vec2(0.))) + tide*.35 + swell*.22;
    float water = 1. - smoothstep(1.7, 6.8, bank);
    float px = max(length(dFdx(p)), length(dFdy(p)));
    if (water < .003) discard;
    float facet = sin(p.y * 4.3 + p.x * .43 + swell * 1.6 - t * 2.7);
    float light = smoothstep(.79, .99, facet) * smoothstep(.53, .89, tide) *
      (1. - smoothstep(.1, .44, px));
    vec3 sea = mix(vec3(.055,.32,.52), vec3(.15,.66,.73),
      clamp(.25 + tide*.06 + swell*.055 + bank*.10, 0., 1.));
    sea += light * vec3(.23,.21,.18);

    // The hull is rigid, so the wake can follow its local rails and
    // broaden towards the stern. Only a moving ship makes white water.
    vec2 deck = p - uDeck.xy - uOffset.xz;
    vec2 halfBoat = uDeck.zw + vec2(.8,.95);
    float hull = length(max(abs(deck) - halfBoat, vec2(0.)));
    sea *= .68 + .32 * smoothstep(.0, 1.9, hull);
    float aft = halfBoat.x - deck.x;
    float trail = smoothstep(-1.2, .4, aft) * (1. - smoothstep(1.45, 2.65, aft / halfBoat.x));
    float edge = abs(deck.y) - halfBoat.y - .06 * max(aft, 0.) + .19 * swell + .11 * tide;
    float foam = (1. - smoothstep(.05, .54 + px*.4, abs(edge))) * (.68 + .28 * facet);
    sea = mix(sea, vec3(.84,.97,.98), uMotion.y * foam * trail);
    gl_FragColor = vec4(sea, .86 * water);
  }
`

/** Two triangles under the voyage corridor only. No collider, picks, texture
 * uploads or animation loop; paused worlds hold their last ripple phase. */
export function VoyageWater({ channel, voyage, offset, bricks }: {
  bricks: readonly PlacedBrick[]
  channel: VoyageChannel
  voyage: WorldVoyage
  offset: Vector3
}) {
  const { minX, maxX, minZ, maxZ } = channel
  const cx = (maxX + minX) / 2, cz = (maxZ + minZ) / 2
  const width = maxX - minX, depth = maxZ - minZ
  // Keep the water just below the keel and adjacent plates, even if the
  // entire scenario was imported at a different elevation.
  const waterY = useMemo(() => bricks.reduce((y, b) => Math.min(y, b.pose.yStud), Infinity) - .04, [bricks])
  const uniforms = useMemo(() => ({
    uHalfSpan: { value: new Vector2(width / 2, depth / 2) },
    uDeck: { value: new Vector4() },
    uOffset: { value: offset },
    uMotion: { value: new Vector2() },
  }), [width, depth, offset])
  useFrame(() => {
    const { deck, elapsedSeconds, durationSeconds, phase } = voyage
    const t = elapsedSeconds / durationSeconds
    const speed = phase === 'sailing' ? Math.max(0, Math.min(1, t * 5, (1 - t) * 5)) : 0
    uniforms.uMotion.value.set(elapsedSeconds, speed)
    uniforms.uDeck.value.set((deck.minX + deck.maxX) / 2 - cx, (deck.minZ + deck.maxZ) / 2 - cz,
      (deck.maxX - deck.minX) / 2, (deck.maxZ - deck.minZ) / 2)
  })
  return <mesh name="voyage-channel" position={[cx, waterY, cz]} rotation={[-Math.PI / 2, 0, 0]}
    userData={{ ignoreFirstPersonRaycast: true }} raycast={() => null}>
    <planeGeometry args={[width, depth]} />
    <shaderMaterial uniforms={uniforms} vertexShader={vertexShader} fragmentShader={fragmentShader}
      transparent depthWrite={false} toneMapped={false} />
  </mesh>
}
