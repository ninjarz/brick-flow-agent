import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import { Vector3, type Fog } from 'three'
import { getHazeRange, sunDirection } from '../../lib/sceneLighting'

// A full-screen triangle pair reconstructs sky rays from the current camera.
// It never participates in picking, depth, shadow casting or camera fitting.
const sun = { uSun: { value: new Vector3(sunDirection.x, sunDirection.y, sunDirection.z).normalize() } }
const vertex = `
  varying vec3 vRay;
  void main() {
    vRay = vec3(position.x / projectionMatrix[0][0], position.y / projectionMatrix[1][1], -1.) * mat3(viewMatrix);
    gl_Position = vec4(position.xy, 1., 1.);
  }
`
const fragment = `
  varying vec3 vRay;
  uniform vec3 uSun;
  void main() {
    vec3 ray = normalize(vRay);
    #ifdef MODEL_DAYLIGHT
    vec3 sky = mix(vec3(.93,.94,.93), vec3(.54,.72,.86), smoothstep(-.16,.52,ray.y));
    sky = mix(sky, vec3(.81,.85,.89), smoothstep(.04,.75,-ray.y));
    #else
    vec3 sky = mix(vec3(.98,.87,.73), vec3(.40,.69,.89), smoothstep(-.16,.52,ray.y));
    sky = mix(sky, vec3(.66,.78,.81), smoothstep(.04,.75,-ray.y));
    #endif
    float glow = max(0.,dot(ray, uSun));
    sky += vec3(.47,.28,.12) * pow(glow, 12.) + vec3(.55,.55,.48) * smoothstep(.999,.9995,glow);
    gl_FragColor = vec4(sky, 1.);
  }
`

export function SceneAtmosphere({ x, y, z, span, modelDaylight = false }: { x: number; y: number; z: number; span: number; modelDaylight?: boolean }) {
  const fog = useRef<Fog>(null)
  useFrame(({ camera }) => {
    if (!fog.current) return
    const p = camera.position
    const range = getHazeRange(Math.hypot(p.x - x, p.y - y, p.z - z), span)
    fog.current.near = range.near
    fog.current.far = range.far
  })
  return <>
    <fog ref={fog} attach="fog" args={['#d4e4ec', 10, 200]} />
    <mesh renderOrder={-2000} frustumCulled={false} raycast={() => null}>
      <planeGeometry args={[2, 2]} />
      <shaderMaterial key={modelDaylight ? 'model' : 'stage'} uniforms={sun} vertexShader={vertex}
        fragmentShader={modelDaylight ? '#define MODEL_DAYLIGHT\n' + fragment : fragment} depthTest={false} depthWrite={false} toneMapped={false} />
    </mesh>
  </>
}
