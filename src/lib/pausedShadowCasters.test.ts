import { BasicShadowMap, PCFShadowMap, PCFSoftShadowMap, VSMShadowMap, BoxGeometry, DirectionalLight, DoubleSide, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, ShaderMaterial } from 'three'
import { expect, it } from 'vitest'
import { canTrackPausedShadowMap, createPausedShadowCasterTracker } from './pausedShadowCasters'

it('does not rerender static opaque depth on orbit, but invalidates after any caster mutation', () => {
  const scene = new Scene(), camera = new PerspectiveCamera()
  const geometry = new BoxGeometry(), material = new MeshStandardMaterial()
  const wall = new Mesh(geometry, material)
  const actor = new InstancedMesh(geometry, material, 2)
  const zone = new Group()
  wall.castShadow = actor.castShadow = true
  scene.add(zone, actor)
  zone.add(wall)
  const tracker = createPausedShadowCasterTracker()
  const exists = () => { scene.updateMatrixWorld(true); return tracker(scene, camera) }
  expect(exists()).toBe(true)
  expect(exists()).toBe(false)
  camera.position.set(10, 20, 30)
  camera.lookAt(0, 0, 0)
  expect(exists()).toBe(false)
  zone.position.x += 3
  expect(exists()).toBe(true)
  expect(exists()).toBe(false)
  actor.setMatrixAt(1, new Matrix4().makeTranslation(0, 0, 5))
  actor.instanceMatrix.needsUpdate = true
  expect(exists()).toBe(true)
  expect(exists()).toBe(false)
  actor.count = 1
  expect(exists()).toBe(true)
  zone.visible = false
  expect(exists()).toBe(true)
  expect(exists()).toBe(false)
  zone.visible = true
  expect(exists()).toBe(true)
  material.visible = false
  expect(exists()).toBe(true)
  expect(exists()).toBe(false)
  actor.dispose(); geometry.dispose(); material.dispose()
})

it('never reuses unknown depth shaders or geometry changes', () => {
  const scene = new Scene(), camera = new PerspectiveCamera()
  const geometry = new BoxGeometry(), material = new MeshStandardMaterial()
  const wall = new Mesh(geometry, material)
  wall.castShadow = true
  scene.add(wall)
  const changed = () => create(scene, camera)
  const create = createPausedShadowCasterTracker()
  expect(changed()).toBe(true)
  expect(changed()).toBe(false)
  geometry.attributes.position.needsUpdate = true
  expect(changed()).toBe(true)
  expect(changed()).toBe(false)
  geometry.setAttribute('position', geometry.attributes.position.clone())
  expect(changed()).toBe(true)
  expect(changed()).toBe(false)
  const custom = new ShaderMaterial()
  wall.customDepthMaterial = custom
  expect(changed()).toBe(true)
  expect(changed()).toBe(true)
  geometry.dispose(); material.dispose(); custom.dispose()
})

it('reuses paused directional depth across colour revisions and tracks light changes', () => {
  const scene = new Scene(), camera = new PerspectiveCamera()
  const light = new DirectionalLight()
  const wall = new Mesh(new BoxGeometry(), new MeshStandardMaterial())
  light.castShadow = wall.castShadow = true
  scene.add(light, light.target, wall)
  const tracker = createPausedShadowCasterTracker()
  const changed = () => { scene.updateMatrixWorld(true); return tracker(scene, camera) }
  expect(changed()).toBe(true)
  wall.material.color.set('red')
  wall.material.needsUpdate = true
  expect(changed()).toBe(false)
  for (const mutate of [
    () => { light.position.x++ },
    () => { light.target.position.z++ },
    () => { light.shadow.camera.far++; light.shadow.camera.updateProjectionMatrix() },
    () => { light.shadow.mapSize.x *= 2 },
    () => { wall.material.shadowSide = DoubleSide },
    () => { wall.material.wireframe = true },
    () => { wall.position.y++ },
  ]) {
    mutate()
    expect(changed()).toBe(true)
    expect(changed()).toBe(false)
  }
  wall.material.alphaTest = 0.5
  expect(changed()).toBe(true)
  expect(changed()).toBe(true)
  wall.geometry.dispose()
  wall.material.dispose()
  light.dispose()
})

it('refreshes on roof hide and restore, light replacement, and new caster bounds', () => {
  const scene = new Scene(), camera = new PerspectiveCamera()
  const material = new MeshStandardMaterial(), geometry = new BoxGeometry()
  const roof = new InstancedMesh(geometry, material, 1)
  const light = new DirectionalLight()
  roof.castShadow = light.castShadow = true
  scene.add(roof, light)
  roof.computeBoundingSphere()
  const track = createPausedShadowCasterTracker()
  const changed = () => { scene.updateMatrixWorld(true); return track(scene, camera) }
  expect(changed()).toBe(true)
  expect(changed()).toBe(false)
  for (const change of [
    () => { roof.count = 0 },
    () => { roof.count = 1 },
    () => { roof.boundingSphere!.radius *= 2 },
    () => { light.castShadow = false },
    () => { light.castShadow = true },
  ]) {
    change()
    expect(changed()).toBe(true)
    expect(changed()).toBe(false)
  }
  const replacement = new DirectionalLight()
  replacement.castShadow = true
  scene.remove(light).add(replacement)
  expect(changed()).toBe(true)
  expect(changed()).toBe(false)
  roof.onBeforeShadow = () => {}
  expect(changed()).toBe(true)
  expect(changed()).toBe(true)
  roof.dispose(); geometry.dispose(); material.dispose(); light.dispose(); replacement.dispose()
})

it('does not infer a VSM shadow pass from ordinary casters', () => {
  for (const mode of [BasicShadowMap, PCFShadowMap, PCFSoftShadowMap]) expect(canTrackPausedShadowMap(mode)).toBe(true)
  expect(canTrackPausedShadowMap(VSMShadowMap)).toBe(false)
})
