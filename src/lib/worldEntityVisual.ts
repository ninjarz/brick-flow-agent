import { BufferAttribute, BufferGeometry, CircleGeometry, Color, BoxGeometry, CylinderGeometry, Group, Matrix3, Mesh, MeshStandardMaterial, SphereGeometry, TorusGeometry, Vector3 } from 'three'
import { getMinifigurePrint } from './minifigurePrints'
import { loadLDrawPartGeometry } from './ldrawVisualGeometry'

const sharedVertexColorMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: .32, metalness: .02 })
const sharedGhostVertexColorMaterial = new MeshStandardMaterial({
  vertexColors: true,
  roughness: .32,
  metalness: .02,
  transparent: true,
  opacity: .38,
  depthWrite: false,
})

/**
 * Merges multiple un-printed colored meshes (sharing identical roughness/metalness)
 * into a single vertex-colored BufferGeometry, cutting minifigure draw calls ~3x
 * without changing visual appearance or limb articulation.
 */
const mergeColoredMeshes = (meshes: Mesh[], ghost: boolean): Mesh => {
  const parts: Array<{ pos: Float32Array; norm: Float32Array; color: Color; count: number }> = []
  let totalVertices = 0
  const tempVec = new Vector3()
  const normalMatrix = new Matrix3()

  for (const mesh of meshes) {
    mesh.updateMatrix()
    const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry
    const posAttr = src.getAttribute('position')
    if (!posAttr) continue
    const normAttr = src.getAttribute('normal')
    const count = posAttr.count
    const pos = new Float32Array(count * 3)
    const norm = new Float32Array(count * 3)
    normalMatrix.getNormalMatrix(mesh.matrix)
    for (let i = 0; i < count; i += 1) {
      tempVec.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrix)
      pos[i * 3] = tempVec.x
      pos[i * 3 + 1] = tempVec.y
      pos[i * 3 + 2] = tempVec.z
      if (normAttr) {
        tempVec.fromBufferAttribute(normAttr, i).applyMatrix3(normalMatrix).normalize()
      } else {
        tempVec.set(0, 1, 0)
      }
      norm[i * 3] = tempVec.x
      norm[i * 3 + 1] = tempVec.y
      norm[i * 3 + 2] = tempVec.z
    }
    const mat = mesh.material as MeshStandardMaterial
    parts.push({ pos, norm, color: mat.color.clone(), count })
    totalVertices += count
    if (src !== mesh.geometry) src.dispose()
  }

  const mergedPos = new Float32Array(totalVertices * 3)
  const mergedNorm = new Float32Array(totalVertices * 3)
  const mergedColor = new Float32Array(totalVertices * 3)
  let offset = 0
  for (const part of parts) {
    mergedPos.set(part.pos, offset * 3)
    mergedNorm.set(part.norm, offset * 3)
    for (let i = 0; i < part.count; i += 1) {
      const idx = (offset + i) * 3
      mergedColor[idx] = part.color.r
      mergedColor[idx + 1] = part.color.g
      mergedColor[idx + 2] = part.color.b
    }
    offset += part.count
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(mergedPos, 3))
  geometry.setAttribute('normal', new BufferAttribute(mergedNorm, 3))
  geometry.setAttribute('color', new BufferAttribute(mergedColor, 3))
  const merged = new Mesh(geometry, ghost ? sharedGhostVertexColorMaterial : sharedVertexColorMaterial)
  merged.castShadow = !ghost
  return merged
}

const moulds = new Map<string, BufferGeometry>()
let loading: Promise<void> | undefined
const templates = new Map<string, Group>()
const parts = ['3626c', '973', '3815b', '3816c', '3817c', '3818', '3819', '3820', '21269', '64807', '95225', '50231c01']

export const loadMinifigureMoulds = () => {
  loading ??= Promise.all(parts.map(async part => {
    const geometry = await loadLDrawPartGeometry(part, { widthStuds: 0, heightStuds: 0, depthStuds: 0 })
    if (!geometry) throw new Error(`Missing minifigure mould ${part}`)
    // Own the centred copy. The shared LDraw geometry retains its original frame.
    const centered = geometry.clone()
    centered.computeBoundingBox()
    const center = centered.boundingBox!.getCenter(new Vector3())
    centered.translate(-center.x, -center.y, -center.z)
    moulds.set(part, centered)
  })).then(() => {}).catch(error => { loading = undefined; throw error })
  return loading
}

/** Shared mould geometry and materials, independent articulated groups per actor. */
export const createWorldEntityVisual = (definitionId: string, factionId = 'blue', ghost = false) => {
  if (definitionId !== 'catapult' && moulds.size !== parts.length) throw new Error('Minifigure moulds are not ready')
  const key = `${definitionId}:${factionId}:${ghost}`
  const cached = templates.get(key)
  if (cached) return cached.clone(true)
  const root = new Group()
  const materials = new Map<string, MeshStandardMaterial>()
  const material = (color: string) => {
    let value = materials.get(color)
    if (!value) {
      value = new MeshStandardMaterial({ color: ghost ? '#22d3ee' : color, roughness: .32, metalness: .02, transparent: ghost, opacity: ghost ? .38 : 1, depthWrite: !ghost })
      materials.set(color, value)
    }
    return value
  }
  const add = (parent: Group, geometry: BufferGeometry, color: string, x: number, y: number, z: number) => {
    const mesh = new Mesh(geometry, material(color))
    mesh.position.set(x, y, z)
    mesh.castShadow = !ghost
    parent.add(mesh)
    return mesh
  }
  if (definitionId === 'catapult') {
    const bodyMeshes: Mesh[] = []
    for (const x of [-1.45, 1.45]) for (const z of [-1.7, 1.7]) {
      const wheel = add(root, new CylinderGeometry(.72, .72, .42, 16), '#334155', x, .82, z)
      wheel.rotation.z = Math.PI / 2
      bodyMeshes.push(wheel)
    }
    const faction = factionId === 'red' ? '#b91c1c' : factionId === 'blue' ? '#1d4ed8' : '#92400e'
    bodyMeshes.push(add(root, new BoxGeometry(3.2, .72, 4.7), faction, 0, 1.15, 0))
    for (const m of bodyMeshes) m.removeFromParent()
    root.add(mergeColoredMeshes(bodyMeshes, ghost))
    // Keep throwing arm & stone as the last 2 children for first-person viewmodel reuse
    add(root, new BoxGeometry(.42, .42, 4.3), '#78350f', 0, 2.25, -.2).rotation.x = -.7
    add(root, new SphereGeometry(.58, 14, 14), '#64748b', 0, 3.5, 1.25)
    templates.set(key, root)
    return root.clone(true)
  }
  const native = (parent: Group, part: string, color: string, x: number, y: number, z = 0) => {
    const mesh = add(parent, moulds.get(part)!, color, x, y, z)
    mesh.rotation.y = Math.PI // LDraw minifigures face -Z; actors move toward +Z.
    return mesh
  }
  const archer = definitionId === 'archer'
  const priest = definitionId === 'priest'
  const isRed = factionId === 'red'
  const isBlue = factionId === 'blue'
  const faction = isRed ? '#b52b24' : isBlue ? '#245aa5' : '#536357'
  const shirt = priest
    ? '#e7ddc1'
    : archer
      ? (isRed ? '#7f1d1d' : isBlue ? '#1e4e6e' : '#345745')
      : (isRed ? '#991b1b' : isBlue ? '#1d4ed8' : '#6b2330')
  const capeColor = isRed
    ? '#dc2626'
    : isBlue
      ? '#2563eb'
      : (priest ? '#243952' : archer ? '#344f42' : '#57212b')
  const trousers = archer ? '#55402d' : '#293443'
  for (const [side, x, part] of [['left', -.45, '3817c'], ['right', .45, '3816c']] as const) {
    const leg = new Group()
    leg.name = `${side}-leg`
    leg.position.set(x, 1.65, 0)
    root.add(leg)
    native(leg, part, trousers, 0, -1.65 + 1.8375 / 2)
  }
  const staticBodyMeshes: Mesh[] = [
    native(root, '3815b', trousers, 0, 2.15),
    native(root, '973', shirt, 0, 2.9),
    native(root, '3626c', '#efc59c', 0, 4.1),
  ]
  if (!ghost) {
    const torso = new BufferGeometry()
    torso.setAttribute('position', new BufferAttribute(new Float32Array([
      -.95, 1.8, .507, .95, 1.8, .507, .7, 3.4, .507,
      -.95, 1.8, .507, .7, 3.4, .507, -.7, 3.4, .507,
    ]), 3))
    torso.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]), 2))
    torso.computeVertexNormals()
    for (const [surface, geometry, y] of [
      ['torso', torso, 0],
      ['face', new CylinderGeometry(.652, .652, .91, 40, 1, true, -.95, 1.9), 4.12],
    ] as const) {
      const map = getMinifigurePrint(definitionId, surface, faction)
      if (!map) continue
      const print = new Mesh(geometry, new MeshStandardMaterial({ map, transparent: true, alphaTest: .02, roughness: .42, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }))
      print.position.y = y
      root.add(print)
    }
  }
  const hair = archer ? '64807' : priest ? '95225' : '21269'
  const hairGeometry = moulds.get(hair)!
  hairGeometry.computeBoundingBox()
  const hairHeight = hairGeometry.boundingBox!.max.y - hairGeometry.boundingBox!.min.y
  staticBodyMeshes.push(native(root, hair, archer ? '#83472b' : priest ? '#d1ccc0' : '#47332b', 0, 5.08 - hairHeight / 2, -.025))
  const capeGeometry = moulds.get('50231c01')!
  capeGeometry.computeBoundingBox()
  const capeSize = capeGeometry.boundingBox!.getSize(new Vector3())
  const cape = native(root, '50231c01', capeColor, 0, 2.2, -.48)
  cape.scale.set(2.45 / capeSize.x, 2.55 / capeSize.y, 1)
  staticBodyMeshes.push(cape)
  // Minifigure faces +Z: character's right side is -X (holds weapon), left side is +X (holds shield).
  for (const [side, x, part] of [['left', .96, '3818'], ['right', -.96, '3819']] as const) {
    const arm = new Group()
    arm.name = `${side}-arm`
    arm.position.set(x, 3.28, 0)
    root.add(arm)
    // Merge arm + hand into 1 vertex-colored mesh per articulated limb
    const armMesh = native(arm, part, shirt, 0, -.48, .22)
    const hand = native(arm, '3820', '#efc59c', 0, -1.04, .54)
    hand.rotation.order = 'YXZ'
    hand.rotation.x = -.78
    armMesh.removeFromParent()
    hand.removeFromParent()
    arm.add(mergeColoredMeshes([armMesh, hand], ghost))
    if (side === 'right') {
      // Unified weapon grip mount anchored at the C-clamp palm center, merged into 1 draw call
      const weapon = new Group()
      weapon.name = 'weapon'
      weapon.position.set(-.04, -1.12, .8)
      weapon.rotation.x = .65
      const weaponParts: Mesh[] = []
      if (archer) {
        const bow = add(weapon, new TorusGeometry(.68, .065, 6, 20, Math.PI), '#704325', 0, 0, 0)
        bow.rotation.y = Math.PI / 2
        weaponParts.push(bow, add(weapon, new CylinderGeometry(.014, .014, 1.36, 5), '#e6d6b0', 0, 0, 0))
      } else if (priest) {
        weaponParts.push(
          add(weapon, new CylinderGeometry(.07, .07, 3.1, 8), '#6c4025', 0, .25, 0),
          add(weapon, new SphereGeometry(.24, 10, 8), '#70c7cf', 0, 1.85, 0),
          add(weapon, new CylinderGeometry(.17, .17, .1, 10), '#d3ad54', 0, 1.65, 0),
        )
      } else {
        weaponParts.push(
          add(weapon, new BoxGeometry(.16, 1.35, .1), '#c9d1d6', 0, .75, 0),
          add(weapon, new BoxGeometry(.58, .12, .2), '#b9a06a', 0, .05, 0),
          add(weapon, new CylinderGeometry(.09, .09, .4, 8), '#493628', 0, -.2, 0),
        )
      }
      for (const wp of weaponParts) wp.removeFromParent()
      weapon.add(mergeColoredMeshes(weaponParts, ghost))
      arm.add(weapon)
    } else if (!archer && !priest) {
      const shieldGroup = new Group()
      shieldGroup.name = 'shield'
      const shield = add(shieldGroup, new CylinderGeometry(.64, .64, .14, 32), '#b49657', .12, -.85, .84)
      shield.rotation.x = Math.PI / 2
      if (!ghost) {
        const map = getMinifigurePrint(definitionId, 'shield', faction)
        if (map) {
          const crest = new Mesh(new CircleGeometry(.635, 40), new MeshStandardMaterial({ map, roughness: .4 }))
          crest.position.set(.12, -.85, .917)
          shieldGroup.add(crest)
        }
      }
      arm.add(shieldGroup)
    }
  }
  if (archer) {
    const quiver = add(root, new CylinderGeometry(.23, .2, 1.3, 10), '#6c4025', .65, 2.8, -.78)
    quiver.rotation.z = -.2
    staticBodyMeshes.push(quiver)
    for (const x of [.55, .7, .85]) {
      staticBodyMeshes.push(
        add(root, new CylinderGeometry(.018, .018, .75, 5), '#c8b58a', x, 3.5, -.78),
        add(root, new BoxGeometry(.09, .23, .04), '#ddd0ad', x, 3.85, -.78),
      )
    }
  }
  for (const m of staticBodyMeshes) m.removeFromParent()
  root.add(mergeColoredMeshes(staticBodyMeshes, ghost))
  templates.set(key, root)
  return root.clone(true)
}
