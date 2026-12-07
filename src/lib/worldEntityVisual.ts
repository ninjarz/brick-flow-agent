import { BufferAttribute, BufferGeometry, CircleGeometry, Color, BoxGeometry, CylinderGeometry, Group, Matrix3, Mesh, MeshStandardMaterial, OctahedronGeometry, Quaternion, SphereGeometry, TorusGeometry, Vector3 } from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { getMinifigurePrint, MINIFIGURE_EXPRESSIONS, type MinifigureExpression } from './minifigurePrints'
import { getWorldFactionPalette } from './worldFactionStyle'
import { loadLDrawPartGeometry } from './ldrawVisualGeometry'

const sharedVertexColorMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: .32, metalness: .02 })
const sharedFaceGeometry = new CylinderGeometry(.652, .652, .91, 40, 1, true, -.95, 1.9)
const sharedFaceMaterials = new Map<string, MeshStandardMaterial>()

const getSharedFaceMaterial = (role: string, faction: string, expression: MinifigureExpression) => {
  const key = `${role}:${expression}`
  let mat = sharedFaceMaterials.get(key)
  if (!mat) {
    const map = getMinifigurePrint(role, 'face', faction, expression)
    if (!map) return undefined
    mat = new MeshStandardMaterial({
      map,
      transparent: true,
      alphaTest: .02,
      roughness: .42,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
    sharedFaceMaterials.set(key, mat)
  }
  return mat
}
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
const distantModels = new Map<string, Mesh>()

export function getDistantWorldEntityVisual(role: string, faction: string) {
  const key = `${role}:${faction}`
  const cached = distantModels.get(key)
  if (cached) return cached
  const palette = getWorldFactionPalette(faction)
  const parts: Mesh[] = []
  const piece = (geometry: BufferGeometry, color: string, x: number, y: number, z: number) => {
    const mesh = new Mesh(geometry, new MeshStandardMaterial({ color }))
    mesh.position.set(x, y, z)
    parts.push(mesh)
    return mesh
  }
  const box = (w: number, h: number, d: number, color: string, x: number, y: number, z: number) =>
    piece(new BoxGeometry(w, h, d), color, x, y, z)
  if (role === 'catapult') {
    box(2.5, .58, 3.35, palette.catapultHull, 0, .73, 0)
    for (const x of [-1.23, 1.23]) for (const z of [-.96, .96]) {
      piece(new CylinderGeometry(.56, .56, .31, 8), '#34323a', x, .56, z).rotation.z = Math.PI / 2
    }
    box(.31, 2.1, .29, '#855735', 0, 1.58, -.35).rotation.x = -.55
    piece(new SphereGeometry(.43, 7, 5), '#616e80', 0, 2.55, -.88)
    box(1, .8, .63, palette.knightTunic, 0, 1.43, .88)
    piece(new CylinderGeometry(.31, .31, .5, 7), '#efc59c', 0, 2.05, .88)
  } else {
    const archer = role === 'archer'
    const mage = role === 'mage'
    const priest = role === 'priest'
    const pikeman = role === 'pikeman'
    const shirt = mage ? '#413361' : priest ? '#e7ddc1' : pikeman ? '#3b4856' : archer ? palette.archerTunic : palette.knightTunic
    const trousers = archer ? '#55402d' : '#293443'
    for (const x of [-.43, .43]) box(.76, 1.94, .85, trousers, x, .97, 0)
    box(1.67, 1.65, .97, shirt, 0, 2.7, 0)
    for (const x of [-1, 1]) box(.42, 1.3, .49, shirt, x, 2.73, .18)
    box(archer ? 1.81 : 2.13, archer ? 1.72 : 2.45, .16, palette.cape, 0, archer ? 2.42 : 2.05, -.55)
    piece(new CylinderGeometry(.66, .66, .98, 8), '#efc59c', 0, 4.1, 0)
    piece(new CylinderGeometry(.67, .76, .37, 8), archer ? '#456445'
      : mage ? '#423361' : priest ? '#d1ccc0' : pikeman ? '#64748b' : '#47332b', 0, 4.8, -.06)
    if (archer) {
      piece(new TorusGeometry(.68, .085, 4, 8, Math.PI), '#73492b', -1.03, 2.65, .34).rotation.z = -Math.PI / 2
      box(.29, 1.67, .41, '#73492b', .7, 3.1, -.72).rotation.z = -.23
    } else if (mage || priest) {
      box(.15, 2.5, .15, '#73492b', -.98, 2.52, .45)
      piece(new OctahedronGeometry(.23), mage ? '#a674ed' : '#70c7cf', -.98, 3.86, .45)
      if (mage) piece(new CylinderGeometry(.08, .76, .78, 8), '#423361', 0, 5.06, -.06)
    } else if (pikeman) {
      piece(new CylinderGeometry(.96, 1.04, .12, 10), '#475569', 0, 4.66, 0)
      box(.13, 3.6, .13, '#6c4025', -1.04, 3.25, .48)
      box(.22, .62, .12, '#cbd5e1', -1.04, 5.2, .48)
    } else {
      box(.17, 1.4, .1, '#c9d1d6', -1.08, 3.1, .48).rotation.z = .24
      piece(new CylinderGeometry(.66, .66, .13, 8), '#b49657', .97, 2.47, .43).rotation.x = Math.PI / 2
    }
  }
  const model = mergeColoredMeshes(parts, false)
  for (const part of parts) {
    part.geometry.dispose()
    const material = part.material as MeshStandardMaterial
    material.dispose()
  }
  distantModels.set(key, model)
  return model
}
const mouldCenters = new Map<string, Vector3>()
// Source frames for the wrist and grip references in 3818/3819/3820.dat.
const handPartOrigins: Record<string, [number, number, number]> = {
  '3818': [-10.0652, 22.436, -13.436],
  '3819': [-7, 22.436, -13.436],
  '3820': [-6, 4.6128, -15.517837],
}
const mouldPoint = (part: string, x: number, y: number, z: number) => {
  const [minX, maxY, minZ] = handPartOrigins[part]
  return new Vector3((x - minX) / 20, (maxY - y) / 20, (z - minZ) / 20).sub(mouldCenters.get(part)!)
}
let loading: Promise<void> | undefined
const templates = new Map<string, Group>()
const parts = ['3626c', '973', '3815b', '3816c', '3817c', '3818', '3819', '3820', '21269', '64807', '95225', '50231c01']
export const catapultLoadedArmAngle = 0.16

export const loadMinifigureMoulds = () => {
  loading ??= Promise.all(parts.map(async part => {
    const geometry = await loadLDrawPartGeometry(part, { widthStuds: 0, heightStuds: 0, depthStuds: 0 })
    if (!geometry) throw new Error(`Missing minifigure mould ${part}`)
    // Own the centred copy. The shared LDraw geometry retains its original frame.
    const centered = geometry.clone()
    centered.computeBoundingBox()
    const center = centered.boundingBox!.getCenter(new Vector3())
    if (handPartOrigins[part]) mouldCenters.set(part, center)
    centered.translate(-center.x, -center.y, -center.z)
    moulds.set(part, centered)
  })).then(() => {}).catch(error => { loading = undefined; throw error })
  return loading
}

/** Shared mould geometry and materials, independent articulated groups per actor. */
export const createWorldEntityVisual = (definitionId: string, factionId = 'blue', ghost = false) => {
  const crewReady = moulds.size === parts.length
  if (definitionId !== 'catapult' && !crewReady) throw new Error('Minifigure moulds are not ready')
  const key = `${definitionId}:${factionId}:${ghost}:${crewReady}`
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
    const timber = '#925735'
    const endGrain = '#c39156'
    const iron = '#29323c'
    const brass = '#d6a251'
    const livery = getWorldFactionPalette(factionId).catapultHull
    const box = (parent: Group, color: string, size: [number, number, number], x: number, y: number, z: number) =>
      add(parent, new RoundedBoxGeometry(...size, 1, Math.min(.045, Math.min(...size) * .2)), color, x, y, z)
    const across = (parent: Group, color: string, radius: number, width: number, x: number, y: number, z: number, sides = 12) => {
      const mesh = add(parent, new CylinderGeometry(radius, radius, width, sides), color, x, y, z)
      mesh.rotation.z = Math.PI / 2
      return mesh
    }
    const merge = (parent: Group, meshes: Mesh[]) => {
      const combined = mergeColoredMeshes(meshes, ghost)
      for (const mesh of meshes) {
        mesh.removeFromParent()
        mesh.geometry.dispose()
      }
      parent.add(combined)
    }

    // Actors move and face +Z. The footboard and seated crew face forward,
    // while the loaded throwing cup rests behind the axle and swings forward.
    const chassis = [
      box(root, timber, [2.65, .24, 4], 0, .91, 0),
      box(root, endGrain, [2.4, .15, .71], 0, 1.12, 1.58),
      box(root, livery, [2.24, .34, .18], 0, 1.23, 1.99),
      box(root, iron, [.27, .36, .19], 0, 1.24, 2.01),
      box(root, timber, [1.64, .19, .72], 0, 1.24, .97),
      box(root, livery, [1.57, .14, .61], 0, 1.4, .97),
      box(root, timber, [2.45, .19, .32], 0, 1.28, -1.57),
      across(root, iron, .15, 2.2, 0, 1.79, -.37),
      box(root, endGrain, [2.09, .18, .12], 0, 1.04, -2.06),
      box(root, livery, [.63, .25, .11], 0, 1.21, -2.1),
    ]
    for (const x of [-.76, -.26, .26, .76]) {
      chassis.push(box(root, endGrain, [.46, .08, 1.42], x, 1.065, -1.23))
    }
    for (const side of [-1, 1]) {
      chassis.push(
        box(root, timber, [.22, .34, 4.12], side * 1.15, 1.01, 0),
        box(root, livery, [.09, .27, .8], side * 1.27, 1.06, .74),
        box(root, endGrain, [.25, 1, .29], side * .86, 1.42, -.37),
        across(root, brass, .21, .12, side * 1.01, 1.79, -.37),
        box(root, iron, [.055, .29, .21], side * 1.27, 1.02, -1.72),
      )
      for (const z of [-1.84, -1.56, -.28, .57, 1.73]) {
        chassis.push(across(root, brass, .047, .031, side * 1.285, 1.025, z, 8))
      }
      chassis.push(box(root, timber, [.21, 1.16, .2], side * .86, 1.43, -.73))
      chassis[chassis.length - 1].rotation.x = .68
    }
    merge(root, chassis)

    for (const [name, z] of [['front-axle', 1.37], ['rear-axle', -1.38]] as const) {
      const axle = new Group()
      axle.name = name
      axle.position.set(0, .62, z)
      for (const [side, x] of [['left', 1.36], ['right', -1.36]] as const) {
        const wheel = new Group()
        wheel.name = `${name}-${side}-wheel`
        wheel.position.x = x
        const outside = Math.sign(x)
        const parts = [
          across(wheel, iron, .62, .22, 0, 0, 0, 24),
          across(wheel, '#43454a', .589, .29, 0, 0, 0, 24),
          across(wheel, timber, .51, .045, outside * .146, 0, 0, 24),
          across(wheel, brass, .155, .08, outside * .176, 0, 0, 16),
          across(wheel, iron, .079, .1, outside * .183, 0, 0, 12),
        ]
        for (let spoke = 0; spoke < 3; spoke += 1) {
          const crossbar = box(wheel, endGrain, [.035, .98, .095], outside * .18, 0, 0)
          crossbar.rotation.x = spoke * Math.PI / 3
          parts.push(crossbar)
        }
        merge(wheel, parts)
        axle.add(wheel)
      }
      root.add(axle)
    }

    const arm = new Group()
    arm.name = 'throwing-arm'
    arm.position.set(0, 1.79, -.37)
    arm.rotation.x = catapultLoadedArmAngle
    merge(arm, [
      box(arm, endGrain, [.27, .26, 2.34], 0, 0, -.63),
      box(arm, timber, [.42, .3, .54], 0, 0, .45),
      add(arm, new CylinderGeometry(.49, .28, .25, 20), iron, 0, .1, -1.66),
      add(arm, new CylinderGeometry(.51, .51, .075, 20), brass, 0, .235, -1.66),
    ])
    const stone = add(arm, new SphereGeometry(.37, 16, 12), '#616e80', 0, .4, -1.66)
    stone.name = 'loaded-stone'
    root.add(arm)

    const handle = new Group()
    handle.name = 'crew-handle'
    handle.position.set(0, 2.32, 1.78)
    let handleWidth = 1.65
    if (crewReady) {
      const crew = createWorldEntityVisual('knight', factionId, ghost)
      crew.name = 'catapult-crew'
      crew.scale.setScalar(.66)
      crew.position.set(0, .33, 1.03)
      crew.getObjectByName('weapon')?.removeFromParent()
      crew.getObjectByName('shield')?.removeFromParent()
      for (const leg of ['left-leg', 'right-leg']) crew.getObjectByName(leg)!.rotation.x = -Math.PI / 2
      for (const side of ['left', 'right']) {
        crew.getObjectByName(`${side}-arm`)!.rotation.x = -.62
        const hand = crew.getObjectByName(`${side}-grip`)!
        // Turn the claws around the transverse control bar.
        const wrist = hand.getObjectByName(`${side}-wrist`)!.position
        const socket = wrist.clone().applyQuaternion(hand.quaternion).add(hand.position)
        const previousAxis = new Vector3(0, 1, 0).applyQuaternion(hand.quaternion)
        hand.quaternion.premultiply(new Quaternion().setFromUnitVectors(previousAxis, new Vector3(side === 'left' ? -1 : 1, 0, 0)))
        hand.position.copy(socket).sub(wrist.clone().applyQuaternion(hand.quaternion))
      }
      root.add(crew)
      const leftGrip = crew.getObjectByName('left-grip')!.getWorldPosition(new Vector3())
      const rightGrip = crew.getObjectByName('right-grip')!.getWorldPosition(new Vector3())
      handle.position.copy(leftGrip).lerp(rightGrip, .5)
      handleWidth = Math.max(handleWidth, leftGrip.distanceTo(rightGrip) + .36)
    }
    merge(handle, [
      across(handle, brass, .082, handleWidth, 0, 0, 0, 20),
      box(handle, iron, [.12, handle.position.y - 1.16, .12], -handleWidth * .36, (1.16 - handle.position.y) / 2, 0),
      box(handle, iron, [.12, handle.position.y - 1.16, .12], handleWidth * .36, (1.16 - handle.position.y) / 2, 0),
    ])
    root.add(handle)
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
  const mage = definitionId === 'mage'
  const pikeman = definitionId === 'pikeman'
  const palette = getWorldFactionPalette(factionId)
  const faction = palette.printAccent
  const shirt = mage ? '#413361' : priest ? '#e7ddc1' : pikeman ? '#3b4856' : archer ? palette.archerTunic : palette.knightTunic
  const capeColor = factionId === 'red' || factionId === 'blue'
    ? palette.cape
    : (priest ? '#243952' : archer ? '#344f42' : palette.cape)
  const trousers = mage ? '#272237' : archer ? '#55402d' : '#293443'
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
    const torsoMap = getMinifigurePrint(definitionId, 'torso', faction)
    if (torsoMap) {
      const print = new Mesh(torso, new MeshStandardMaterial({ map: torsoMap, transparent: true, alphaTest: .02, roughness: .42, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }))
      root.add(print)
    }
    const faceGroup = new Group()
    faceGroup.name = 'face-expressions'
    faceGroup.position.y = 4.12
    for (const expression of MINIFIGURE_EXPRESSIONS) {
      const mat = getSharedFaceMaterial(definitionId, faction, expression)
      if (!mat) continue
      const faceMesh = new Mesh(sharedFaceGeometry, mat)
      faceMesh.name = `face-${expression}`
      faceMesh.visible = expression === 'idle'
      faceGroup.add(faceMesh)
    }
    if (faceGroup.children.length > 0) root.add(faceGroup)
  }
  const hair = archer ? '64807' : (priest || mage) ? '95225' : '21269'
  const hairGeometry = moulds.get(hair)!
  hairGeometry.computeBoundingBox()
  const hairHeight = hairGeometry.boundingBox!.max.y - hairGeometry.boundingBox!.min.y
  staticBodyMeshes.push(native(root, hair, archer ? '#83472b' : (priest || mage) ? '#d1ccc0' : '#47332b', 0,
    (archer ? 4.96 : 5.08) - hairHeight / 2, -.025))
  if (archer) {
    const cap = add(root, new SphereGeometry(.78, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2), '#456445', 0, 4.77, -.08)
    cap.scale.set(1.02, .41, 1.07)
    const brim = add(root, new CylinderGeometry(.83, .89, .1, 16), '#334e36', 0, 4.78, -.04)
    brim.rotation.z = -.09
    staticBodyMeshes.push(cap, brim)
  }
  if (mage) {
    staticBodyMeshes.push(
      add(root, new CylinderGeometry(.98, 1.06, .13, 24), '#302448', 0, 4.79, .035),
      add(root, new CylinderGeometry(.66, .72, .14, 24), '#d6ae66', 0, 4.92, -.025),
    )
    const crown = add(root, new CylinderGeometry(.06, .68, .79, 20), '#423361', -.11, 5.28, -.08)
    crown.rotation.z = .25
    staticBodyMeshes.push(crown)
    const clasp = add(root, new OctahedronGeometry(.16), '#c7a5f6', 0, 4.93, .68)
    clasp.scale.set(.75, 1, .35)
    staticBodyMeshes.push(clasp)
  } else if (pikeman) {
    // Steel kettle helmet with golden rim band
    staticBodyMeshes.push(
      add(root, new CylinderGeometry(.94, 1.05, .11, 20), '#475569', 0, 4.65, 0),
      add(root, new CylinderGeometry(.66, .75, .36, 20), '#64748b', 0, 4.86, 0),
      add(root, new CylinderGeometry(.74, .76, .08, 20), '#d6ae66', 0, 4.73, 0),
    )
  }
  const capeGeometry = moulds.get('50231c01')!
  capeGeometry.computeBoundingBox()
  const capeSize = capeGeometry.boundingBox!.getSize(new Vector3())
  const cape = native(root, '50231c01', capeColor, 0, 2.2, -.48)
  cape.scale.set((archer ? 1.98 : 2.45) / capeSize.x, (archer ? 1.88 : 2.55) / capeSize.y, 1)
  staticBodyMeshes.push(cape)
  // Minifigure faces +Z: character's right side is -X (holds weapon), left side is +X (holds shield).
  for (const [side, x, part] of [['left', .96, '3818'], ['right', -.96, '3819']] as const) {
    const arm = new Group()
    arm.name = `${side}-arm`
    arm.position.set(x, 3.28, 0)
    root.add(arm)
    // Align the original LDraw wrist post with the mould's hand socket.
    const sleeve = native(arm, part, shirt, 0, -.48, .22)
    sleeve.name = `${side}-sleeve`
    const socket = mouldPoint(part, side === 'left' ? -5 : 5, 18.9, -9.9)
    socket.applyQuaternion(sleeve.quaternion).add(sleeve.position)
    const hand = native(arm, '3820', '#efc59c', 0, 0, 0)
    hand.rotation.order = 'YXZ'
    hand.rotation.x = -Math.PI / 4
    hand.position.copy(socket).sub(mouldPoint('3820', 0, 0, 0).applyQuaternion(hand.quaternion))

    const grip = new Group()
    grip.name = `${side}-grip`
    grip.position.copy(mouldPoint('3820', 0, -.8229, -9.8948).applyQuaternion(hand.quaternion).add(hand.position))
    const clawAxis = new Vector3(0, Math.cos(Math.PI * 14.5 / 180), -Math.sin(Math.PI * 14.5 / 180))
      .applyQuaternion(hand.quaternion)
    grip.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), clawAxis)
    arm.add(grip)
    // Keep the hand independent from the sleeve so the same grip can be
    // moved into a first-person pose together with its equipment.
    grip.attach(hand)
    const wrist = new Group()
    wrist.name = `${side}-wrist`
    wrist.position.copy(socket).sub(grip.position).applyQuaternion(grip.quaternion.clone().invert())
    grip.add(wrist)
    hand.name = `${side}-hand`
    if (side === 'right') {
      const weapon = new Group()
      weapon.name = 'weapon'
      const weaponParts: Mesh[] = []
      if (archer) {
        const bowRadius = .68
        // Rotate the half ring so its endpoints sit on the vertical string.
        // The rounded midpoint rests at the hand with the string behind it.
        const bow = add(weapon, new TorusGeometry(bowRadius, .065, 6, 20, Math.PI), '#704325', 0, 0, -bowRadius)
        bow.rotation.set(0, Math.PI / 2, Math.PI / 2)
        const string = add(weapon, new CylinderGeometry(.014, .014, bowRadius * 2, 5), '#e6d6b0', 0, 0, -bowRadius)
        weaponParts.push(bow, string)
      } else if (mage) {
        weaponParts.push(
          add(weapon, new CylinderGeometry(.075, .11, 2.9, 10), '#503658', 0, .18, 0),
          add(weapon, new CylinderGeometry(.15, .12, .37, 10), '#caa367', 0, 1.57, 0),
        )
        const ring = add(weapon, new TorusGeometry(.29, .053, 8, 18), '#d7b782', 0, 1.92, 0)
        const crystal = add(weapon, new OctahedronGeometry(.235), '#a674ed', 0, 1.92, 0)
        crystal.scale.y = 1.42
        weaponParts.push(ring, crystal)
      } else if (priest) {
        weaponParts.push(
          add(weapon, new CylinderGeometry(.07, .07, 3.1, 8), '#6c4025', 0, .25, 0),
          add(weapon, new SphereGeometry(.24, 10, 8), '#70c7cf', 0, 1.85, 0),
          add(weapon, new CylinderGeometry(.17, .17, .1, 10), '#d3ad54', 0, 1.65, 0),
        )
      } else if (pikeman) {
        // Long steel-tipped halberd/pike (wooden shaft, gold collar, spear point + side axe blade)
        const spearTip = add(weapon, new OctahedronGeometry(.2), '#dbe2e8', 0, 2.38, 0)
        spearTip.scale.set(.62, 2.1, .36)
        weaponParts.push(
          add(weapon, new CylinderGeometry(.068, .074, 3.85, 8), '#6c4025', 0, .42, 0),
          add(weapon, new CylinderGeometry(.14, .12, .18, 10), '#d6ae66', 0, 1.98, 0),
          spearTip,
          add(weapon, new RoundedBoxGeometry(.44, .48, .08, 1, .02), '#cbd5e1', .22, 1.78, 0),
        )
      } else {
        weaponParts.push(
          add(weapon, new BoxGeometry(.16, 1.35, .1), '#c9d1d6', 0, 1.02, 0),
          add(weapon, new BoxGeometry(.58, .12, .2), '#b9a06a', 0, .34, 0),
          add(weapon, new CylinderGeometry(.10, .10, .58, 8), '#493628', 0, 0, 0),
        )
      }
      for (const wp of weaponParts) wp.removeFromParent()
      weapon.add(mergeColoredMeshes(weaponParts, ghost))
      grip.add(weapon)
    } else if (!archer && !priest && !mage && !pikeman) {
      const shieldGroup = new Group()
      shieldGroup.name = 'shield'
      // A rear handle runs through the claw; two mounts attach it to the shield.
      add(shieldGroup, new CylinderGeometry(.085, .085, .56, 8), '#493628', 0, 0, 0)
      for (const y of [-.23, .23]) add(shieldGroup, new BoxGeometry(.14, .12, .23), '#755434', 0, y, .13)
      const shield = add(shieldGroup, new CylinderGeometry(.64, .64, .14, 32), '#b49657', 0, .12, .28)
      shield.rotation.x = Math.PI / 2
      if (!ghost) {
        const map = getMinifigurePrint(definitionId, 'shield', faction)
        if (map) {
          const crest = new Mesh(new CircleGeometry(.635, 40), new MeshStandardMaterial({ map, roughness: .4 }))
          crest.position.set(0, .12, .357)
          shieldGroup.add(crest)
        }
      }
      grip.add(shieldGroup)
    }
  }
  if (archer) {
    const quiver = add(root, new CylinderGeometry(.25, .19, 1.57, 10), '#73492b', .6, 3.01, -.84)
    quiver.rotation.z = -.31
    const rim = add(root, new CylinderGeometry(.27, .27, .12, 10), '#c09356', .83, 3.75, -.84)
    rim.rotation.z = quiver.rotation.z
    staticBodyMeshes.push(quiver, rim)
    for (const [x, z] of [[.78, -.94], [.9, -.78], [.99, -.9]]) {
      staticBodyMeshes.push(
        add(root, new CylinderGeometry(.023, .023, .78, 5), '#c8b58a', x, 3.98, z),
        add(root, new BoxGeometry(.13, .27, .045), '#ece0b8', x, 4.31, z),
      )
    }
  }
  for (const m of staticBodyMeshes) m.removeFromParent()
  root.add(mergeColoredMeshes(staticBodyMeshes, ghost))
  templates.set(key, root)
  return root.clone(true)
}
