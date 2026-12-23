import { minifigureMouldPartNumbers as parts } from '../data/minifigureMouldParts'
import { BufferAttribute, BufferGeometry, CircleGeometry, Color, ConeGeometry, BoxGeometry, CylinderGeometry, Group, Matrix3, Mesh, MeshStandardMaterial, OctahedronGeometry, Quaternion, SphereGeometry, TorusGeometry, Vector3 } from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { addMinifigureCostume, getMinifigureCostume } from './minifigureCostumes'
import { getMinifigurePrint, MINIFIGURE_EXPRESSIONS, rakeWarriorComplexion, type MinifigureExpression } from './minifigurePrints'
import { getWorldFactionPalette } from './worldFactionStyle'
import { loadLDrawPartGeometry } from './ldrawVisualGeometry'

const sharedVertexColorMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: .32, metalness: .02 })
const sharedFaceGeometry = new CylinderGeometry(.652, .652, .91, 40, 1, true, -.95, 1.9)
const sharedFaceMaterials = new Map<string, MeshStandardMaterial>()

const getSharedFaceMaterial = (role: string, faction: string, expression: MinifigureExpression) => {
  const key = role === 'skeleton' || role === 'bone-demon' ? `${role}:${faction}:${expression}` : `${role}:${expression}`
  let mat = sharedFaceMaterials.get(key)
  if (!mat) {
    const map = getMinifigurePrint(role, 'face', faction, expression)
    if (!map) return undefined
    mat = new MeshStandardMaterial({
      map,
      transparent: true,
      alphaTest: .02,
      roughness: .42,
      depthWrite: role !== 'shade',
      opacity: role === 'shade' ? .62 : 1,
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
const sharedTranslucentVertexColorMaterial = new MeshStandardMaterial({
  vertexColors: true,
  roughness: .18,
  metalness: .06,
  transparent: true,
  opacity: .48,
  depthWrite: false,
})

/**
 * Merges multiple un-printed colored meshes (sharing identical roughness/metalness)
 * into a single vertex-colored BufferGeometry, cutting minifigure draw calls ~3x
 * without changing visual appearance or limb articulation.
 */
const mergeColoredMeshes = (meshes: Mesh[], ghost: boolean, translucent = false): Mesh => {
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
  const merged = new Mesh(
    geometry,
    ghost ? sharedGhostVertexColorMaterial : translucent ? sharedTranslucentVertexColorMaterial : sharedVertexColorMaterial,
  )
  merged.castShadow = !ghost && !translucent
  return merged
}

const moulds = new Map<string, BufferGeometry>()
const distantModels = new Map<string, Mesh>()

export function getDistantWorldEntityVisual(visualRole: string, faction: string, factionColor?: string) {
  const key = `${visualRole}:${faction}:${factionColor ?? ''}`
  const cached = distantModels.get(key)
  if (cached) return cached
  const costume = getMinifigureCostume(visualRole)
  const role = costume?.base ?? visualRole
  const palette = getWorldFactionPalette(faction, factionColor)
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
    box(.31, 2.4, .29, '#855735', 0, 2.55, -.35).rotation.x = -.45
    piece(new SphereGeometry(.43, 7, 5), '#616e80', 0, 3.65, -.95)
    box(1.36, 1.25, .76, '#5c3a23', 0, 2.45, .64)
    piece(new CylinderGeometry(.43, .43, .7, 7), '#efc59c', 0, 3.55, .64)
    piece(new CylinderGeometry(.47, .49, .24, 7), '#6b4226', 0, 3.92, .64)
  } else if (role === 'golem') {
    const rune = faction === 'blue' ? '#3b82f6' : faction === 'red' ? '#ef4444' : '#f59e0b'
    const stone = '#6f7782'
    const darkStone = '#4e5560'
    for (const x of [-0.72, 0.72]) box(0.92, 2.0, 1.05, darkStone, x, 1.0, 0)
    box(2.75, 2.6, 1.55, stone, 0, 3.3, 0)
    box(0.75, 0.75, 0.28, rune, 0, 3.55, 0.72)
    box(1.15, 1.05, 1.05, darkStone, 0, 5.15, 0.12)
    for (const x of [-1.85, 1.85]) box(0.86, 2.55, 0.92, stone, x, 3.1, 0.18)
  } else if (role === 'dragon') {
    const scaleMain = faction === 'blue' ? '#2563eb' : faction === 'red' ? '#dc2626' : '#16a34a'
    const scaleDark = faction === 'blue' ? '#1e3a8a' : faction === 'red' ? '#991b1b' : '#166534'
    for (const x of [-0.62, 0.62]) box(0.55, 1.55, 0.72, scaleDark, x, 0.775, -0.1)
    box(1.55, 1.35, 2.45, scaleMain, 0, 2.15, 0)
    box(0.85, 0.72, 2.2, scaleDark, 0, 1.65, -2.1)
    box(0.92, 1.15, 1.35, scaleMain, 0, 3.55, 1.55)
    for (const side of [-1, 1]) {
      const wing = box(2.15, 0.16, 1.35, scaleDark, side * 1.75, 3.1, -0.15)
      wing.rotation.z = side * 0.35
    }
  } else if (role === 'bull-demon-king') {
    const goldArmor = '#eab308'
    const iron = '#334155'
    const cape = faction === 'blue' ? '#1d4ed8' : faction === 'red' ? '#b91c1c' : '#991b1b'
    for (const x of [-0.74, 0.74]) box(0.96, 2.0, 1.08, iron, x, 1.0, 0)
    box(2.85, 2.55, 1.6, goldArmor, 0, 3.3, 0)
    box(2.3, 2.4, 0.25, cape, 0, 2.95, -0.95)
    box(1.25, 1.15, 1.2, iron, 0, 5.2, 0.1)
    for (const side of [-1, 1]) {
      const horn = box(0.26, 0.95, 0.26, '#fef3c7', side * 0.95, 5.75, 0.05)
      horn.rotation.z = -side * 0.65
    }
    for (const x of [-1.88, 1.88]) box(0.88, 2.5, 0.94, goldArmor, x, 3.1, 0.16)
    box(0.24, 3.8, 0.24, iron, -1.96, 3.1, 0.92).rotation.x = 0.28
  } else if (role === 'white-horse') {
    const saddle = faction === 'blue' ? '#1d4ed8' : faction === 'red' ? '#b91c1c' : '#991b1b'
    for (const x of [-0.46, 0.46]) for (const z of [-0.88, 0.86]) {
      box(0.36, 1.65, 0.38, '#f8fafc', x, 0.825, z)
    }
    box(1.36, 1.08, 2.32, '#f8fafc', 0, 2.15, 0)
    box(1.44, 0.42, 1.02, saddle, 0, 2.58, -0.05)
    box(0.62, 1.25, 0.76, '#f8fafc', 0, 3.18, 1.02).rotation.x = 0.22
    box(0.64, 0.62, 1.18, '#f8fafc', 0, 3.92, 1.52)
    box(0.32, 1.12, 0.32, '#e2e8f0', 0, 1.98, -1.35).rotation.x = -0.35
  } else if (role === 'green-giant-knight') {
    const greenArmor = '#16a34a'
    const greenDark = '#15803d'
    const greenSkin = '#4ade80'
    for (const x of [-0.78, 0.78]) box(0.98, 2.2, 1.1, greenDark, x, 1.1, 0)
    box(2.95, 2.75, 1.65, greenArmor, 0, 3.6, 0)
    box(2.4, 2.7, 0.24, '#14532d', 0, 3.3, -0.96)
    box(1.32, 1.22, 1.24, greenSkin, 0, 5.75, 0.1)
    box(1.38, 0.48, 1.32, '#166534', 0, 6.45, 0.08)
    for (const x of [-1.95, 1.95]) box(0.92, 2.7, 0.98, greenArmor, x, 3.45, 0.16)
    box(0.22, 4.1, 0.22, '#eab308', -2.02, 3.55, 0.92).rotation.x = 0.28
  } else if (role === 'cyclops') {
    const skin = '#c98f66'
    const wool = '#ede9dd'
    const hair = '#4a3222'
    for (const x of [-0.9, 0.9]) box(1.12, 2.7, 1.24, skin, x, 1.35, 0)
    box(3.1, 1.2, 1.85, wool, 0, 3.2, 0)
    box(3.3, 2.7, 1.9, skin, 0, 5.15, 0)
    box(1.8, 1.75, 1.6, skin, 0, 7.35, 0.12)
    box(0.66, 0.48, 0.28, '#f8fafc', 0, 7.52, 0.96)
    box(1.88, 0.42, 1.66, hair, 0, 8.38, 0.06)
    for (const x of [-2.22, 2.22]) box(1.04, 3.1, 1.08, skin, x, 4.85, 0.18)
    box(0.36, 4.5, 0.36, '#5c3a23', -2.28, 4.35, 0.96).rotation.x = 0.3
  } else if (role === 'swine') {
    const pink = '#f9a8d4'
    const snout = '#f472b6'
    for (const x of [-0.52, 0.52]) for (const z of [-0.68, 0.68]) {
      box(0.36, 0.72, 0.36, pink, x, 0.36, z)
    }
    box(1.66, 1.08, 1.88, pink, 0, 1.24, 0)
    box(1.06, 0.88, 0.76, pink, 0, 1.44, 1.12)
    box(0.54, 0.42, 0.32, snout, 0, 1.32, 1.64)
  } else if (role === 'sacred-cattle') {
    const white = '#f8fafc'
    const horn = '#6b3f23'
    for (const x of [-0.56, 0.56]) for (const z of [-1.1, 1.08]) {
      box(0.4, 1.28, 0.42, white, x, 0.64, z)
    }
    box(1.78, 1.28, 2.9, white, 0, 1.88, 0)
    box(1.26, 1.04, 1.06, white, 0, 2.52, 1.66)
    for (const side of [-1, 1]) {
      const h = box(0.24, 0.88, 0.24, horn, side * 0.78, 3.08, 1.72)
      h.rotation.z = -side * 0.68
    }
  } else if (role === 'six-headed-monster') {
    const rock = '#475569'
    const neck = '#1e293b'
    const head = '#64748b'
    box(3.8, 2.0, 3.6, rock, 0, 1.0, 0)
    for (const [nx, ny, nz] of [
      [-1.35, 5.2, 0.95], [1.35, 5.2, 0.95],
      [-0.68, 6.2, 1.25], [0.68, 6.2, 1.25],
      [-1.55, 4.4, -0.55], [1.55, 4.4, -0.55],
    ] as const) {
      box(0.32, ny - 1.6, 0.32, neck, nx * 0.82, 1.8 + (ny - 1.6) / 2, nz * 0.8)
      box(0.74, 0.62, 1.06, head, nx, ny, nz)
    }
  } else if (role === 'cerberus') {
    const fur = '#5c3a21'
    const furDark = '#3f2614'
    for (const x of [-0.88, 0.88]) for (const z of [-1.25, 1.18]) {
      box(0.48, 1.6, 0.52, furDark, x, 0.8, z)
    }
    box(2.2, 1.38, 3.15, fur, 0, 2.18, 0)
    for (const [hx, hy, hz] of [[-0.92, 3.35, 1.75], [0, 3.65, 2.05], [0.92, 3.35, 1.75]] as const) {
      box(0.76, 0.72, 1.08, fur, hx, hy, hz)
    }
  } else if (role === 'mountain-troll') {
    const trollSkin = '#6b7f6e'
    const trollDark = '#4e5f52'
    const leather = '#6b4226'
    for (const x of [-0.82, 0.82]) box(0.98, 2.2, 1.1, trollDark, x, 1.1, 0)
    box(2.55, 1.05, 1.55, leather, 0, 2.65, 0)
    box(3.15, 2.35, 1.75, trollSkin, 0, 4.3, 0)
    box(1.38, 1.22, 1.28, trollSkin, 0, 6.0, 0.14)
    for (const x of [-1.98, 1.98]) box(0.96, 2.65, 1.0, trollSkin, x, 4.05, 0.18)
    box(0.38, 4.1, 0.38, '#784b2a', -2.05, 3.6, 0.92).rotation.x = 0.3
  } else {
    const archer = role === 'archer'
    const mage = role === 'mage'
    const priest = role === 'priest'
    const pikeman = role === 'pikeman'
    const skeleton = role === 'skeleton'
    const monkeyKing = role === 'monkey-king'
    const rakeWarrior = role === 'rake-warrior'
    const disguiseVillager = role === 'disguise-villager'
    const boneDemon = role === 'bone-demon'
    const fanPrincess = role === 'fan-princess'
    const crownedKnight = role === 'crowned-knight'
    const courtWizard = role === 'court-wizard'
    const enchantress = role === 'enchantress'
    const grailKnight = role === 'grail-knight'
    const lakeSpirit = role === 'lake-spirit'
    const heavyKnight = role === 'heavy-knight'
    const wandererHero = role === 'wanderer-hero'
    const wandererBeggar = role === 'wanderer-beggar'
    const shade = role === 'shade'
    const gryffindorWizard = role === 'gryffindor-wizard'
    const scholarWitch = role === 'scholar-witch'
    const archmage = role === 'archmage'
    const potionsMaster = role === 'potions-master'
    const darkWizard = role === 'dark-wizard'
    const heavyBlack = heavyKnight && faction === 'red'
    const shirt = costume ? costume.shirt : skeleton ? '#e8e4d8'
      : boneDemon ? '#e2e8f0'
        : monkeyKing ? '#d9a441'
          : rakeWarrior ? '#2e5d74'
            : disguiseVillager ? '#a68a64'
              : fanPrincess ? '#0f766e'
                : crownedKnight ? '#1e3a5f'
                  : courtWizard ? '#4b6584'
                    : enchantress ? '#4c1d95'
                      : grailKnight ? '#f8fafc'
                        : lakeSpirit ? '#e0f2fe'
                          : heavyKnight ? (heavyBlack ? '#1f2937' : '#cbd5e1')
                            : wandererHero ? '#b58342'
                              : wandererBeggar ? '#6b5a4d'
                                : shade ? '#dbeafe'
                                  : gryffindorWizard || scholarWitch ? '#1f2937'
                                    : archmage ? '#6d5a8a'
                                      : potionsMaster ? '#111827'
                                        : darkWizard ? '#4c1d95'
                                          : mage ? '#413361'
                                            : priest ? '#e7ddc1'
                                              : pikeman ? '#3b4856'
                                                : archer ? palette.archerTunic : palette.knightTunic
    const trousers = costume ? costume.trousers : skeleton ? '#ded9cb'
      : boneDemon ? '#cbd5e1'
        : monkeyKing ? '#f59e0b'
          : rakeWarrior ? '#1e3a4c'
            : disguiseVillager ? '#574c41'
              : fanPrincess ? '#115e59'
                : crownedKnight ? '#94a3b8'
                  : courtWizard ? '#3c5068'
                    : enchantress ? '#3b0764'
                      : grailKnight ? '#94a3b8'
                        : lakeSpirit ? '#bae6fd'
                          : heavyKnight ? (heavyBlack ? '#111827' : '#64748b')
                            : wandererHero ? '#7c3a21'
                              : wandererBeggar ? '#4a3f37'
                                : shade ? '#cbd5e1'
                                  : gryffindorWizard || scholarWitch || potionsMaster ? '#111827'
                                    : archmage ? '#584874'
                                      : darkWizard ? '#3b0764'
                                        : archer ? '#55402d' : '#293443'
    const headColor = skeleton ? '#e8e4d8'
      : boneDemon ? '#e5e7eb'
        : monkeyKing ? '#c6894b'
          : rakeWarrior ? rakeWarriorComplexion.skin
            : heavyKnight ? (heavyBlack ? '#1f2937' : '#cbd5e1')
              : shade ? '#e2eef8'
                : '#efc59c'
    for (const x of [-.43, .43]) box(.76, 1.94, .85, trousers, x, .97, 0)
    box(1.67, 1.65, .97, shirt, 0, 2.7, 0)
    for (const x of [-1, 1]) box(.42, 1.3, .49, shirt, x, 2.73, .18)
    if (!rakeWarrior && !disguiseVillager) {
      const capeHex = costume ? costume.cape : boneDemon ? '#e2e8f0'
        : monkeyKing ? '#dc2626'
          : fanPrincess ? '#115e59'
            : crownedKnight ? (faction === 'red' ? '#991b1b' : '#1e3a8a')
              : courtWizard ? '#334155'
                : enchantress ? '#18181b'
                  : grailKnight ? '#b91c1c'
                    : lakeSpirit ? '#7dd3fc'
                      : heavyKnight ? (heavyBlack ? '#7f1d1d' : faction === 'blue' ? '#1e3a8a' : '#475569')
                        : wandererHero ? (faction === 'red' ? '#991b1b' : '#8c3222')
                          : wandererBeggar ? '#5a4638'
                            : shade ? '#dbeafe'
                              : gryffindorWizard || scholarWitch ? '#18181b'
                                : archmage ? '#7e6ca0'
                                  : potionsMaster ? '#0f172a'
                                    : darkWizard ? '#3b0764'
                                      : palette.cape
      const shortCape = archer || monkeyKing || wandererHero || costume?.id === 'earth-god' || costume?.id === 'ginger-student'
      box(shortCape ? 1.81 : 2.13, shortCape ? 1.72 : 2.45, .16, capeHex, 0, shortCape ? 2.42 : 2.05, -.55)
    }
    piece(new CylinderGeometry(.66, .66, .98, 8), headColor, 0, 4.1, 0)
    if (costume) {
      addMinifigureCostume(costume, piece, true)
    } else if (!skeleton && !wandererBeggar && !darkWizard) {
      const hairColor = boneDemon ? '#e2e8f0'
        : monkeyKing ? '#eab308'
          : rakeWarrior ? '#27272a'
            : disguiseVillager ? '#cbd5e1'
              : fanPrincess ? '#be123c'
                : crownedKnight ? '#eab308'
                  : courtWizard ? '#3b526b'
                    : enchantress || gryffindorWizard || potionsMaster ? '#18181b'
                      : scholarWitch ? '#6b4226'
                        : archmage ? '#f1f5f9'
                          : grailKnight ? '#94a3b8'
                            : lakeSpirit ? '#dbeafe'
                              : heavyKnight ? (heavyBlack ? '#111827' : '#94a3b8')
                                : wandererHero ? '#4a2e1b'
                                  : shade ? '#f1f5f9'
                                    : archer ? '#456445'
                                      : mage ? '#423361'
                                        : priest ? '#d1ccc0'
                                          : pikeman ? '#64748b' : '#47332b'
      piece(new CylinderGeometry(.67, .76, .37, 8), hairColor, 0, 4.8, -.06)
    }
    if (monkeyKing) {
      box(.14, 3.6, .14, '#991b1b', -1.04, 3.1, .48)
      box(.18, .42, .18, '#eab308', -1.04, 4.78, .48)
      box(.18, .42, .18, '#eab308', -1.04, 1.42, .48)
    } else if (rakeWarrior) {
      box(.14, 3.4, .14, '#5c3a23', -1.04, 3.05, .48)
      box(.86, .24, .22, '#cbd5e1', -1.04, 4.72, .56)
    } else if (disguiseVillager) {
      box(.12, 2.7, .12, '#784b2a', -1.04, 2.6, .48)
      box(.52, .46, .52, '#c49a5c', .98, 2.1, .34)
    } else if (boneDemon) {
      box(.14, 2.9, .14, '#e2e8f0', -1.02, 2.8, .45)
      piece(new OctahedronGeometry(.24), '#a5f3fc', -1.02, 4.3, .45)
    } else if (fanPrincess) {
      box(.14, 1.65, .08, '#99f6e4', -1.06, 3.2, .48).rotation.z = .22
      box(.62, .88, .1, '#16a34a', .98, 2.15, -.16)
    } else if (crownedKnight || grailKnight) {
      box(.16, 1.55, .09, '#e2e8f0', -1.08, 3.15, .48).rotation.z = .22
      if (crownedKnight) box(.2, 1.45, .14, '#1e3a8a', .58, 2.65, -.76).rotation.z = -.32
    } else if (courtWizard || lakeSpirit) {
      box(.14, 2.8, .14, lakeSpirit ? '#bae6fd' : '#6b4423', -1.0, 2.6, .45)
      if (lakeSpirit) piece(new OctahedronGeometry(.22), '#38bdf8', -1.0, 4.05, .45)
    } else if (enchantress) {
      piece(new OctahedronGeometry(.24), '#a855f7', -1.02, 2.85, .52)
    } else if (heavyKnight) {
      box(.18, 1.48, .1, '#e2e8f0', -1.08, 3.12, .48).rotation.z = .22
      box(1.12, 1.88, .14, heavyBlack ? '#1f2937' : '#cbd5e1', .98, 2.48, .45)
    } else if (wandererHero) {
      box(.16, 1.38, .09, '#d4a24c', -1.06, 3.08, .48).rotation.z = .22
      piece(new TorusGeometry(.72, .085, 4, 8, Math.PI), '#6e3c1e', .16, 3.0, -.76).rotation.z = -Math.PI * .36
    } else if (wandererBeggar) {
      box(.13, 2.7, .13, '#6b4423', -1.02, 2.55, .45)
      box(.58, .72, .22, '#f1f5f9', 0, 3.32, .62)
    } else if (shade) {
      box(.12, 2.8, .12, '#e2eef8', -1.0, 2.6, .45)
    } else if (gryffindorWizard) {
      box(.09, 1.25, .09, '#6b4226', -1.04, 2.95, .52).rotation.x = .35
      if (!costume) box(1.1, .28, .92, '#b91c1c', 0, 3.52, .08)
    } else if (scholarWitch) {
      box(.09, 1.25, .09, '#784b2a', -1.04, 2.95, .52).rotation.x = .35
      box(.48, .62, .22, '#92400e', .98, 2.52, .45)
    } else if (archmage) {
      box(.14, 3.1, .14, '#5c3a23', -.98, 2.65, .45)
      piece(new OctahedronGeometry(.24), '#facc15', -.98, 4.25, .45)
      piece(new CylinderGeometry(.08, .78, .86, 8), '#581c87', 0, 5.15, -.04)
    } else if (potionsMaster) {
      box(.09, 1.25, .09, '#18181b', -1.04, 2.95, .52).rotation.x = .35
      piece(new CylinderGeometry(.16, .2, .42, 8), '#10b981', .98, 2.48, .44)
    } else if (darkWizard) {
      box(.09, 1.25, .09, '#7f1d1d', -1.04, 2.95, .52).rotation.x = .35
      piece(new CylinderGeometry(.76, .74, .68, 8), '#581c87', 0, 4.78, 0)
    } else if (archer) {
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
    } else if (skeleton) {
      box(.16, 1.35, .1, '#94a3b8', -1.08, 3.1, .48).rotation.z = .28
      piece(new CylinderGeometry(.55, .55, .12, 8), '#475569', .97, 2.47, .43).rotation.x = Math.PI / 2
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
export const catapultLoadedArmAngle = 0.42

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
export const createWorldEntityVisual = (visualRole: string, factionId = 'blue', ghost = false, scale = 1, factionColor?: string) => {
  const costume = getMinifigureCostume(visualRole)
  const definitionId = costume?.base ?? visualRole
  const crewReady = moulds.size === parts.length
  if (definitionId !== 'catapult' && !crewReady) throw new Error('Minifigure moulds are not ready')
  const finish = (template: Group) => {
    const instance = template.clone(true)
    if (scale !== 1) instance.scale.setScalar(scale)
    return instance
  }
  const key = `${visualRole}:${factionId}:${factionColor ?? ''}:${ghost}:${crewReady}`
  const cached = templates.get(key)
  if (cached) return finish(cached)
  const root = new Group()
  const isTranslucentActor = definitionId === 'shade'
  const materials = new Map<string, MeshStandardMaterial>()
  const material = (color: string) => {
    let value = materials.get(color)
    if (!value) {
      const transparent = ghost || isTranslucentActor
      value = new MeshStandardMaterial({
        color: ghost ? '#22d3ee' : color,
        roughness: isTranslucentActor ? .18 : .32,
        metalness: isTranslucentActor ? .06 : .02,
        transparent,
        opacity: ghost ? .38 : isTranslucentActor ? .48 : 1,
        depthWrite: !transparent,
      })
      materials.set(color, value)
    }
    return value
  }
  const add = (parent: Group, geometry: BufferGeometry, color: string, x: number, y: number, z: number) => {
    const mesh = new Mesh(geometry, material(color))
    mesh.position.set(x, y, z)
    mesh.castShadow = !ghost && !isTranslucentActor
    parent.add(mesh)
    return mesh
  }
  if (definitionId === 'catapult') {
    const timber = '#925735'
    const endGrain = '#c39156'
    const iron = '#29323c'
    const brass = '#d6a251'
    const livery = getWorldFactionPalette(factionId, factionColor).catapultHull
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
      box(root, timber, [1.86, .19, .74], 0, 1.12, .64),
      box(root, livery, [1.78, .14, .64], 0, 1.25, .64),
      box(root, timber, [2.45, .19, .32], 0, 1.28, -1.57),
      box(root, timber, [1.82, .2, .22], 0, 1.58, -.78),
      across(root, iron, .15, 2.2, 0, 2.88, -.37),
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
        box(root, endGrain, [.26, 2.06, .3], side * .86, 1.97, -.37),
        across(root, brass, .22, .12, side * 1.02, 2.88, -.37),
        box(root, iron, [.055, .29, .21], side * 1.27, 1.02, -1.72),
      )
      for (const z of [-1.84, -1.56, -.28, .57, 1.73]) {
        chassis.push(across(root, brass, .047, .031, side * 1.285, 1.025, z, 8))
      }
      chassis.push(box(root, timber, [.21, 2.08, .21], side * .86, 1.92, -.92))
      chassis[chassis.length - 1].rotation.x = .56
      chassis.push(box(root, timber, [.18, 1.02, .18], side * .86, 1.56, -.05))
      chassis[chassis.length - 1].rotation.x = -.48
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
    arm.position.set(0, 2.88, -.37)
    arm.rotation.x = catapultLoadedArmAngle
    merge(arm, [
      box(arm, endGrain, [.27, .26, 2.38], 0, 0, -.68),
      box(arm, timber, [.42, .3, .4], 0, 0, .34),
      add(arm, new CylinderGeometry(.49, .28, .25, 20), iron, 0, .1, -1.72),
      add(arm, new CylinderGeometry(.51, .51, .075, 20), brass, 0, .235, -1.72),
    ])
    const stone = add(arm, new SphereGeometry(.37, 16, 12), '#616e80', 0, .4, -1.72)
    stone.name = 'loaded-stone'
    root.add(arm)

    const handle = new Group()
    handle.name = 'crew-handle'
    handle.position.set(0, 2.32, 1.78)
    let handleWidth = 1.65
    if (crewReady) {
      const crew = createWorldEntityVisual('engineer', factionId, ghost, 1, factionColor)
      crew.name = 'catapult-crew'
      crew.scale.setScalar(.9)
      crew.position.set(0, .08, .64)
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
  if (definitionId === 'golem') {
    const palette = getWorldFactionPalette(factionId, factionColor)
    const stone = '#747d89'
    const stoneLight = '#9099a6'
    const stoneDark = '#4d5561'
    const rune = factionId === 'blue' ? '#38bdf8' : factionId === 'red' ? '#f87171' : '#fbbf24'
    const trim = factionId === 'blue' ? '#1d4ed8' : factionId === 'red' ? '#b91c1c' : palette.cape
    const addStuds = (parent: Group, list: Mesh[], color: string, xs: number[], y: number, zs: number[]) => {
      for (const sx of xs) for (const sz of zs) list.push(add(parent, new CylinderGeometry(.24, .24, .16, 16), color, sx, y, sz))
    }
    for (const [side, x] of [['left', -.76], ['right', .76]] as const) {
      const leg = new Group()
      leg.name = `${side}-leg`
      leg.position.set(x, 2.15, 0)
      const legParts: Mesh[] = [
        add(leg, new RoundedBoxGeometry(1.04, .56, 1.38, 3, .08), stoneDark, 0, -1.87, .14),
        add(leg, new RoundedBoxGeometry(.88, 1.58, 1.02, 3, .08), stone, 0, -.92, 0),
        add(leg, new RoundedBoxGeometry(.96, .34, 1.1, 2, .06), stoneLight, 0, -1.42, .06),
      ]
      addStuds(leg, legParts, stoneDark, [-.26, .26], -1.52, [.58])
      for (const m of legParts) m.removeFromParent()
      leg.add(mergeColoredMeshes(legParts, ghost))
      root.add(leg)
    }
    const bodyParts: Mesh[] = [
      // Pelvis & waist
      add(root, new RoundedBoxGeometry(2.1, .68, 1.28, 3, .08), stoneDark, 0, 2.25, 0),
      // Massive upper boulder chest
      add(root, new RoundedBoxGeometry(3.05, 2.15, 1.68, 3, .12), stone, 0, 3.62, 0),
      add(root, new RoundedBoxGeometry(2.55, 1.55, 1.82, 3, .1), stoneLight, 0, 3.72, .02),
      // Faction shoulder pauldrons
      add(root, new RoundedBoxGeometry(1.08, .52, 1.55, 3, .08), trim, -1.32, 4.78, 0),
      add(root, new RoundedBoxGeometry(1.08, .52, 1.55, 3, .08), trim, 1.32, 4.78, 0),
      // Glowing rune crystal core on chest
      add(root, new RoundedBoxGeometry(1.04, 1.04, .24, 2, .06), stoneDark, 0, 3.68, .86),
      add(root, new OctahedronGeometry(.44, 1), rune, 0, 3.68, .96),
      // Back stone spine plates
      add(root, new RoundedBoxGeometry(1.65, 1.35, .42, 3, .08), stoneDark, 0, 3.85, -.9),
      // Sculpted blocky stone head & brow
      add(root, new RoundedBoxGeometry(1.32, 1.12, 1.18, 3, .1), stoneDark, 0, 5.26, .1),
      add(root, new RoundedBoxGeometry(1.42, .32, 1.28, 2, .06), stoneLight, 0, 5.72, .16),
      // Glowing rune eyes
      add(root, new RoundedBoxGeometry(.26, .16, .12, 2, .03), rune, -.28, 5.34, .69),
      add(root, new RoundedBoxGeometry(.26, .16, .12, 2, .03), rune, .28, 5.34, .69),
    ]
    addStuds(root, bodyParts, trim, [-1.52, -1.12, 1.12, 1.52], 5.1, [-.32, .32])
    addStuds(root, bodyParts, stoneLight, [-.36, .36], 5.95, [.16])
    for (const m of bodyParts) m.removeFromParent()
    root.add(mergeColoredMeshes(bodyParts, ghost))

    for (const [side, x] of [['left', 1.98], ['right', -1.98]] as const) {
      const arm = new Group()
      arm.name = `${side}-arm`
      arm.position.set(x, 4.35, 0)
      const armParts: Mesh[] = [
        add(arm, new RoundedBoxGeometry(.96, 1.18, .96, 3, .1), stoneDark, 0, -.36, 0),
        add(arm, new RoundedBoxGeometry(1.12, 1.55, 1.12, 3, .12), stone, 0, -1.62, .14),
        add(arm, new RoundedBoxGeometry(1.18, .38, 1.18, 2, .06), trim, 0, -.95, .08),
        add(arm, new RoundedBoxGeometry(1.06, .62, 1.06, 3, .1), stoneLight, 0, -2.42, .22),
      ]
      addStuds(arm, armParts, stoneLight, [side === 'left' ? .22 : -.22], -2.68, [.22])
      for (const m of armParts) m.removeFromParent()
      arm.add(mergeColoredMeshes(armParts, ghost))
      root.add(arm)
    }
    templates.set(key, root)
    return root.clone(true)
  }
  if (definitionId === 'dragon') {
    const scaleMain = factionId === 'blue' ? '#2563eb' : factionId === 'red' ? '#dc2626' : '#16a34a'
    const scaleDark = factionId === 'blue' ? '#1e3a8a' : factionId === 'red' ? '#991b1b' : '#166534'
    const wingMembrane = factionId === 'blue' ? '#60a5fa' : factionId === 'red' ? '#f87171' : '#4ade80'
    const belly = '#eab308'
    const horn = '#fef08a'
    const eye = factionId === 'red' ? '#fde047' : '#f97316'

    for (const [side, x] of [['left', -.66], ['right', .66]] as const) {
      const leg = new Group()
      leg.name = `${side}-leg`
      leg.position.set(x, 1.72, -.12)
      const legParts: Mesh[] = [
        add(leg, new RoundedBoxGeometry(.62, 1.08, .88, 3, .08), scaleDark, 0, -.42, 0),
        add(leg, new RoundedBoxGeometry(.52, .82, .62, 3, .06), scaleMain, 0, -1.16, .12),
        add(leg, new RoundedBoxGeometry(.68, .32, 1.06, 2, .06), scaleDark, 0, -1.56, .28),
        // Three golden talons
        add(leg, new RoundedBoxGeometry(.14, .2, .32, 2, .03), horn, -.22, -1.62, .82),
        add(leg, new RoundedBoxGeometry(.14, .2, .36, 2, .03), horn, 0, -1.62, .86),
        add(leg, new RoundedBoxGeometry(.14, .2, .32, 2, .03), horn, .22, -1.62, .82),
      ]
      for (const m of legParts) m.removeFromParent()
      leg.add(mergeColoredMeshes(legParts, ghost))
      root.add(leg)
    }

    const bodyParts: Mesh[] = [
      // Dragon torso & golden belly plates
      add(root, new RoundedBoxGeometry(1.62, 1.32, 2.38, 3, .12), scaleMain, 0, 2.28, 0),
      add(root, new RoundedBoxGeometry(1.22, .34, 2.12, 2, .06), belly, 0, 1.56, .08),
      // Dorsal ridge spikes along back
      add(root, new ConeGeometry(.22, .56, 8), horn, 0, 3.16, .62),
      add(root, new ConeGeometry(.24, .64, 8), horn, 0, 3.2, 0),
      add(root, new ConeGeometry(.2, .52, 8), horn, 0, 3.12, -.66),
      // Sweeping segmented LEGO tail (-Z)
      add(root, new RoundedBoxGeometry(1.12, .94, 1.12, 3, .08), scaleDark, 0, 2.02, -1.52),
      add(root, new RoundedBoxGeometry(.82, .68, 1.05, 3, .08), scaleMain, 0, 1.72, -2.42),
      add(root, new RoundedBoxGeometry(.54, .46, .95, 2, .06), scaleDark, 0, 1.48, -3.22),
      add(root, new OctahedronGeometry(.42, 1), horn, 0, 1.46, -3.86),
      // Arched neck & sculpted dragon head (+Z)
      add(root, new RoundedBoxGeometry(.96, 1.38, .92, 3, .1), scaleMain, 0, 3.36, 1.08),
      add(root, new RoundedBoxGeometry(.66, 1.12, .26, 2, .05), belly, 0, 3.24, 1.52),
      add(root, new RoundedBoxGeometry(1.14, .88, 1.24, 3, .1), scaleMain, 0, 4.22, 1.42),
      // Upper snout & lower jaw
      add(root, new RoundedBoxGeometry(.84, .46, .98, 3, .08), scaleDark, 0, 4.18, 2.26),
      add(root, new RoundedBoxGeometry(.74, .26, .86, 2, .05), belly, 0, 3.8, 2.14),
      // Glowing dragon eyes
      add(root, new RoundedBoxGeometry(.16, .2, .24, 2, .03), eye, -.58, 4.38, 1.66),
      add(root, new RoundedBoxGeometry(.16, .2, .24, 2, .03), eye, .58, 4.38, 1.66),
    ]
    // Twin swept golden horns
    for (const side of [-1, 1]) {
      const h = add(root, new ConeGeometry(.16, .92, 10), horn, side * .4, 4.92, .88)
      h.rotation.x = -.62
      h.rotation.z = -side * .24
      bodyParts.push(h)
    }
    // LEGO studs on head & back
    for (const sx of [-.28, .28]) bodyParts.push(add(root, new CylinderGeometry(.2, .2, .14, 14), scaleMain, sx, 4.72, 1.45))
    for (const m of bodyParts) m.removeFromParent()
    root.add(mergeColoredMeshes(bodyParts, ghost))

    // Articulated LEGO dragon wings mounted on left-arm / right-arm joints so both
    // individual and batched models flap smoothly!
    for (const [side, x, dir] of [['left', .86, 1], ['right', -.86, -1]] as const) {
      const wing = new Group()
      wing.name = `${side}-arm`
      wing.position.set(x, 2.86, .1)
      const wingParts: Mesh[] = [
        // Inner bone spar & membrane
        add(wing, new RoundedBoxGeometry(1.38, .22, .26, 2, .05), scaleDark, dir * .68, .22, .18),
        add(wing, new RoundedBoxGeometry(1.32, .1, 1.28, 2, .03), wingMembrane, dir * .68, .12, -.42),
        // Outer wingtip spar & membrane
        add(wing, new RoundedBoxGeometry(1.52, .18, .22, 2, .04), scaleDark, dir * 1.98, .54, .06),
        add(wing, new RoundedBoxGeometry(1.44, .08, 1.42, 2, .03), wingMembrane, dir * 1.92, .42, -.56),
        // Wingtip claw spike
        add(wing, new ConeGeometry(.14, .48, 8), horn, dir * 1.38, .44, .32),
      ]
      for (const m of wingParts) m.removeFromParent()
      wing.add(mergeColoredMeshes(wingParts, ghost))
      root.add(wing)
    }
    templates.set(key, root)
    return root.clone(true)
  }
  if (definitionId === 'bull-demon-king') {
    const goldArmor = '#eab308'
    const goldBright = '#facc15'
    const goldDark = '#b45309'
    const iron = '#334155'
    const ironLight = '#475569'
    const hide = '#573624'
    const horn = '#fef3c7'
    const cape = factionId === 'blue' ? '#1d4ed8' : factionId === 'red' ? '#b91c1c' : '#991b1b'
    const addStuds = (parent: Group, list: Mesh[], color: string, xs: number[], y: number, zs: number[]) => {
      for (const sx of xs) for (const sz of zs) list.push(add(parent, new CylinderGeometry(.22, .22, .14, 14), color, sx, y, sz))
    }
    for (const [side, x] of [['left', -.78], ['right', .78]] as const) {
      const leg = new Group()
      leg.name = `${side}-leg`
      leg.position.set(x, 2.15, 0)
      const legParts: Mesh[] = [
        // Armored war boots grounded cleanly at y = 0
        add(leg, new RoundedBoxGeometry(1.06, .56, 1.4, 3, .08), iron, 0, -1.87, .14),
        add(leg, new RoundedBoxGeometry(.9, 1.56, 1.04, 3, .08), goldDark, 0, -.92, 0),
        add(leg, new RoundedBoxGeometry(.98, .44, 1.12, 2, .06), goldArmor, 0, -1.28, .08),
      ]
      addStuds(leg, legParts, goldBright, [-.26, .26], -1.52, [.58])
      for (const m of legParts) m.removeFromParent()
      leg.add(mergeColoredMeshes(legParts, ghost))
      root.add(leg)
    }
    const bodyParts: Mesh[] = [
      // Wrought-iron waist & golden tassets
      add(root, new RoundedBoxGeometry(2.18, .72, 1.32, 3, .08), iron, 0, 2.26, 0),
      add(root, new RoundedBoxGeometry(2.3, .28, 1.42, 2, .05), goldBright, 0, 2.52, .04),
      add(root, new RoundedBoxGeometry(.52, .48, .22, 2, .05), cape, 0, 2.52, .74),
      // Massive golden-armored chest (黄金甲)
      add(root, new RoundedBoxGeometry(3.08, 2.12, 1.66, 3, .12), goldArmor, 0, 3.64, 0),
      add(root, new RoundedBoxGeometry(2.48, 1.48, 1.82, 3, .1), goldBright, 0, 3.74, .04),
      add(root, new RoundedBoxGeometry(1.08, .96, .24, 2, .06), goldDark, 0, 3.74, .88),
      add(root, new OctahedronGeometry(.38, 0), cape, 0, 3.74, 1.0),
      // Armored golden pauldrons
      add(root, new RoundedBoxGeometry(1.16, .58, 1.58, 3, .08), goldDark, -1.36, 4.78, 0),
      add(root, new RoundedBoxGeometry(1.16, .58, 1.58, 3, .08), goldDark, 1.36, 4.78, 0),
      // Crimson battle cape plates at back (-Z)
      add(root, new RoundedBoxGeometry(2.36, 2.86, .24, 3, .06), cape, 0, 3.16, -.96),
      add(root, new RoundedBoxGeometry(2.56, .28, .3, 2, .05), goldArmor, 0, 4.54, -.94),
      // Sculpted bull head & snout (牛首)
      add(root, new RoundedBoxGeometry(1.36, 1.12, 1.24, 3, .1), hide, 0, 5.24, .12),
      add(root, new RoundedBoxGeometry(1.02, .56, .74, 3, .08), '#3f2418', 0, 4.98, .92),
      // Brass nose ring
      add(root, new TorusGeometry(.18, .045, 8, 16), goldBright, 0, 4.74, 1.28),
      // Fiery eyes
      add(root, new RoundedBoxGeometry(.24, .16, .12, 2, .03), '#ef4444', -.32, 5.32, .75),
      add(root, new RoundedBoxGeometry(.24, .16, .12, 2, .03), '#ef4444', .32, 5.32, .75),
      // Wrought-iron war helmet (熟铁盔)
      add(root, new RoundedBoxGeometry(1.48, .54, 1.38, 3, .08), iron, 0, 5.72, .08),
      add(root, new RoundedBoxGeometry(1.56, .18, 1.46, 2, .04), ironLight, 0, 5.5, .14),
      add(root, new RoundedBoxGeometry(.26, .56, 1.28, 2, .05), ironLight, 0, 6.08, .06),
      add(root, new ConeGeometry(.18, .44, 8), cape, 0, 6.38, -.06),
    ]
    // Twin massive curved bull horns (双角)
    for (const side of [-1, 1]) {
      const baseHorn = add(root, new CylinderGeometry(.16, .24, .76, 10), horn, side * .96, 5.66, .08)
      baseHorn.rotation.z = -side * 1.18
      const tipHorn = add(root, new ConeGeometry(.16, .88, 10), horn, side * 1.38, 6.1, .2)
      tipHorn.rotation.z = -side * .32
      tipHorn.rotation.x = .24
      bodyParts.push(baseHorn, tipHorn)
    }
    addStuds(root, bodyParts, goldBright, [-1.54, -1.16, 1.16, 1.54], 5.12, [-.32, .32])
    for (const m of bodyParts) m.removeFromParent()
    root.add(mergeColoredMeshes(bodyParts, ghost))

    for (const [side, x] of [['left', 1.98], ['right', -1.98]] as const) {
      const arm = new Group()
      arm.name = `${side}-arm`
      arm.position.set(x, 4.35, 0)
      const armParts: Mesh[] = [
        add(arm, new RoundedBoxGeometry(.96, 1.18, .96, 3, .1), iron, 0, -.36, 0),
        add(arm, new RoundedBoxGeometry(1.12, 1.52, 1.12, 3, .12), goldArmor, 0, -1.58, .14),
        add(arm, new RoundedBoxGeometry(1.18, .34, 1.18, 2, .06), goldDark, 0, -.92, .08),
        add(arm, new RoundedBoxGeometry(1.04, .6, 1.04, 3, .1), ironLight, 0, -2.38, .22),
      ]
      for (const m of armParts) m.removeFromParent()
      arm.add(mergeColoredMeshes(armParts, ghost))
      if (side === 'right') {
        // Heavy wrought-iron club/staff (混铁棍) held forward in right gauntlet
        const weapon = new Group()
        weapon.name = 'weapon'
        weapon.position.set(0, -2.28, .48)
        weapon.rotation.x = Math.PI * 0.36
        const clubParts: Mesh[] = [
          add(weapon, new CylinderGeometry(.16, .14, 4.1, 12), iron, 0, .55, 0),
          add(weapon, new CylinderGeometry(.24, .24, .34, 12), goldArmor, 0, 2.42, 0),
          add(weapon, new CylinderGeometry(.22, .22, .3, 12), goldArmor, 0, -1.32, 0),
          add(weapon, new CylinderGeometry(.21, .21, .2, 12), ironLight, 0, 1.55, 0),
          add(weapon, new CylinderGeometry(.21, .21, .2, 12), ironLight, 0, -.35, 0),
        ]
        for (const m of clubParts) m.removeFromParent()
        weapon.add(mergeColoredMeshes(clubParts, ghost))
        arm.add(weapon)
      }
      root.add(arm)
    }
    templates.set(key, root)
    return root.clone(true)
  }
  if (definitionId === 'white-horse') {
    const coat = '#f8fafc'
    const coatShade = '#e2e8f0'
    const hoof = '#334155'
    const leather = '#78350f'
    const goldTrim = '#eab308'
    const blanket = factionId === 'blue' ? '#1d4ed8' : factionId === 'red' ? '#b91c1c' : '#991b1b'

    // Quadruped legs mapped onto the 4 standard rig joints for natural diagonal trot animation:
    // hind-left (left-leg), hind-right (right-leg), front-left (left-arm), front-right (right-arm)
    for (const [name, x, z] of [
      ['left-leg', -.46, -.88],
      ['right-leg', .46, -.88],
      ['left-arm', -.46, .86],
      ['right-arm', .46, .86],
    ] as const) {
      const leg = new Group()
      leg.name = name
      leg.position.set(x, 1.65, z)
      const legParts: Mesh[] = [
        add(leg, new RoundedBoxGeometry(.44, .76, .52, 2, .06), coat, 0, -.26, 0),
        add(leg, new RoundedBoxGeometry(.34, .74, .4, 2, .05), coat, 0, -.96, 0),
        // Dark hoof grounded cleanly at y = 0 (1.65 - 1.48 - 0.17 = 0)
        add(leg, new RoundedBoxGeometry(.42, .34, .52, 2, .05), hoof, 0, -1.48, .05),
      ]
      for (const m of legParts) m.removeFromParent()
      leg.add(mergeColoredMeshes(legParts, ghost))
      root.add(leg)
    }

    const bodyParts: Mesh[] = [
      // White horse barrel torso, chest & rump
      add(root, new RoundedBoxGeometry(1.38, 1.08, 2.34, 3, .12), coat, 0, 2.15, 0),
      add(root, new RoundedBoxGeometry(1.18, .92, .56, 3, .1), coatShade, 0, 2.18, 1.1),
      add(root, new RoundedBoxGeometry(1.22, .96, .54, 3, .1), coatShade, 0, 2.18, -1.1),
      // Embroidered saddle blanket & brown leather saddle (鞍)
      add(root, new RoundedBoxGeometry(1.48, .72, 1.08, 2, .06), blanket, 0, 2.26, -.06),
      add(root, new RoundedBoxGeometry(1.52, .12, 1.12, 2, .03), goldTrim, 0, 1.92, -.06),
      add(root, new RoundedBoxGeometry(1.12, .26, .92, 2, .06), leather, 0, 2.74, -.06),
      add(root, new RoundedBoxGeometry(1.06, .34, .22, 2, .05), leather, 0, 2.94, .34),
      add(root, new RoundedBoxGeometry(1.06, .38, .22, 2, .05), leather, 0, 2.96, -.46),
      // Gold stirrups on both flanks
      add(root, new RoundedBoxGeometry(.1, .64, .12, 1, .02), leather, -.76, 1.88, -.02),
      add(root, new RoundedBoxGeometry(.1, .64, .12, 1, .02), leather, .76, 1.88, -.02),
      add(root, new TorusGeometry(.13, .035, 6, 12), goldTrim, -.78, 1.52, -.02),
      add(root, new TorusGeometry(.13, .035, 6, 12), goldTrim, .78, 1.52, -.02),
      // Arched neck & flowing white mane
      add(root, new RoundedBoxGeometry(.7, 1.38, .78, 3, .1), coat, 0, 3.16, 1.06),
      add(root, new RoundedBoxGeometry(.26, 1.24, .34, 2, .05), coatShade, 0, 3.36, .66),
      // Sculpted horse head & muzzle (+Z)
      add(root, new RoundedBoxGeometry(.74, .68, .92, 3, .08), coat, 0, 3.92, 1.34),
      add(root, new RoundedBoxGeometry(.54, .46, .74, 3, .08), coatShade, 0, 3.74, 2.02),
      // Bridle straps & gold cheek rings (辔)
      add(root, new RoundedBoxGeometry(.78, .12, .14, 1, .02), leather, 0, 3.92, 1.56),
      add(root, new RoundedBoxGeometry(.58, .1, .14, 1, .02), leather, 0, 3.74, 2.18),
      add(root, new CylinderGeometry(.08, .08, .08, 10), goldTrim, -.3, 3.74, 2.12),
      add(root, new CylinderGeometry(.08, .08, .08, 10), goldTrim, .3, 3.74, 2.12),
      // Dark expressive eyes
      add(root, new RoundedBoxGeometry(.1, .14, .14, 1, .02), '#1e293b', -.38, 4.02, 1.5),
      add(root, new RoundedBoxGeometry(.1, .14, .14, 1, .02), '#1e293b', .38, 4.02, 1.5),
      // Pointed upright ears
      add(root, new ConeGeometry(.12, .38, 8), coat, -.24, 4.4, 1.12),
      add(root, new ConeGeometry(.12, .38, 8), coat, .24, 4.4, 1.12),
    ]
    // Reins sweeping back from bridle to saddle pommel
    for (const side of [-1, 1]) {
      const rein = add(root, new CylinderGeometry(.028, .028, 1.9, 6), leather, side * .46, 3.34, 1.26)
      rein.rotation.x = 1.12
      rein.rotation.z = side * .12
      bodyParts.push(rein)
    }
    // Flowing segmented brick horse tail (-Z)
    const tailUpper = add(root, new RoundedBoxGeometry(.36, .88, .38, 2, .06), coatShade, 0, 2.14, -1.46)
    tailUpper.rotation.x = -.32
    const tailLower = add(root, new RoundedBoxGeometry(.32, .96, .34, 2, .06), coat, 0, 1.38, -1.68)
    tailLower.rotation.x = -.16
    bodyParts.push(tailUpper, tailLower)
    // Classic LEGO studs on saddle seat
    for (const sx of [-.24, .24]) for (const sz of [-.2, .12]) {
      bodyParts.push(add(root, new CylinderGeometry(.16, .16, .12, 12), leather, sx, 2.91, sz))
    }
    for (const m of bodyParts) m.removeFromParent()
    root.add(mergeColoredMeshes(bodyParts, ghost))
    templates.set(key, root)
    return root.clone(true)
  }
  if (definitionId === 'green-giant-knight') {
    // Sir Gawain and the Green Knight: ~1.5x minifigure height, wholly grass-green skin/hair/beard, green surcoat with gold trim & knightly greataxe
    const greenTunic = '#16a34a'
    const greenDark = '#15803d'
    const greenDeep = '#14532d'
    const greenSkin = '#4ade80'
    const greenHair = '#166534'
    const gold = '#eab308'
    const goldBright = '#facc15'
    const steel = '#cbd5e1'

    for (const [side, x] of [['left', -.82], ['right', .82]] as const) {
      const leg = new Group()
      leg.name = `${side}-leg`
      leg.position.set(x, 2.35, 0)
      const legParts: Mesh[] = [
        // Armored green boots grounded cleanly at y = 0 (2.35 - 2.07 - 0.28 = 0)
        add(leg, new RoundedBoxGeometry(1.1, .56, 1.44, 3, .08), greenDeep, 0, -2.07, .14),
        add(leg, new RoundedBoxGeometry(.94, 1.72, 1.06, 3, .08), greenDark, 0, -1.0, 0),
        add(leg, new RoundedBoxGeometry(1.02, .34, 1.14, 2, .05), gold, 0, -1.36, .06),
      ]
      for (const m of legParts) m.removeFromParent()
      leg.add(mergeColoredMeshes(legParts, ghost))
      root.add(leg)
    }

    const bodyParts: Mesh[] = [
      // Belt & gold-trimmed waist tassets
      add(root, new RoundedBoxGeometry(2.26, .74, 1.36, 3, .08), greenDeep, 0, 2.48, 0),
      add(root, new RoundedBoxGeometry(2.38, .26, 1.46, 2, .05), goldBright, 0, 2.74, .04),
      // Towering emerald-clad chest with gold embroidery
      add(root, new RoundedBoxGeometry(3.16, 2.32, 1.68, 3, .12), greenTunic, 0, 3.98, 0),
      add(root, new RoundedBoxGeometry(2.58, 1.72, 1.82, 3, .1), greenDark, 0, 4.06, .04),
      add(root, new RoundedBoxGeometry(.42, 1.62, .22, 2, .04), gold, 0, 4.06, .92),
      add(root, new RoundedBoxGeometry(1.42, .34, .22, 2, .04), gold, 0, 4.32, .92),
      // Gold-rimmed green knight pauldrons
      add(root, new RoundedBoxGeometry(1.18, .56, 1.62, 3, .08), greenDeep, -1.42, 5.2, 0),
      add(root, new RoundedBoxGeometry(1.18, .56, 1.62, 3, .08), greenDeep, 1.42, 5.2, 0),
      add(root, new RoundedBoxGeometry(1.24, .16, 1.68, 2, .03), goldBright, -1.42, 5.48, 0),
      add(root, new RoundedBoxGeometry(1.24, .16, 1.68, 2, .03), goldBright, 1.42, 5.48, 0),
      // Flowing forest-green cloak at back (-Z)
      add(root, new RoundedBoxGeometry(2.44, 3.2, .24, 3, .06), greenDeep, 0, 3.55, -.98),
      // Wholly green face, eyes, flowing green beard & lush green hair
      add(root, new RoundedBoxGeometry(1.32, 1.18, 1.22, 3, .1), greenSkin, 0, 5.76, .1),
      add(root, new RoundedBoxGeometry(.24, .16, .12, 2, .03), goldBright, -.3, 5.88, .72),
      add(root, new RoundedBoxGeometry(.24, .16, .12, 2, .03), goldBright, .3, 5.88, .72),
      // Lush emerald beard cascading over chest
      add(root, new RoundedBoxGeometry(1.18, .92, .42, 3, .08), greenHair, 0, 5.14, .78),
      add(root, new RoundedBoxGeometry(.82, .68, .36, 2, .06), greenDark, 0, 4.56, .88),
      // Flowing green hair & narrow gold brow circlet
      add(root, new RoundedBoxGeometry(1.46, .58, 1.38, 3, .08), greenHair, 0, 6.46, .04),
      add(root, new RoundedBoxGeometry(1.52, .16, 1.44, 2, .03), goldBright, 0, 6.24, .06),
      add(root, new RoundedBoxGeometry(1.36, 1.18, .44, 3, .08), greenHair, 0, 5.78, -.64),
    ]
    for (const sx of [-.34, .34]) {
      bodyParts.push(add(root, new CylinderGeometry(.2, .2, .14, 14), greenHair, sx, 6.82, .04))
    }
    for (const m of bodyParts) m.removeFromParent()
    root.add(mergeColoredMeshes(bodyParts, ghost))

    for (const [side, x] of [['left', 2.04], ['right', -2.04]] as const) {
      const arm = new Group()
      arm.name = `${side}-arm`
      arm.position.set(x, 4.82, 0)
      const armParts: Mesh[] = [
        add(arm, new RoundedBoxGeometry(.96, 1.24, .96, 3, .1), greenDark, 0, -.38, 0),
        add(arm, new RoundedBoxGeometry(1.1, 1.56, 1.1, 3, .12), greenTunic, 0, -1.66, .14),
        add(arm, new RoundedBoxGeometry(1.16, .3, 1.16, 2, .05), gold, 0, -1.04, .08),
        add(arm, new RoundedBoxGeometry(1.02, .62, 1.02, 3, .1), greenSkin, 0, -2.52, .22),
      ]
      for (const m of armParts) m.removeFromParent()
      arm.add(mergeColoredMeshes(armParts, ghost))
      if (side === 'right') {
        // Knightly long-handled greataxe (骑士式长斧)
        const weapon = new Group()
        weapon.name = 'weapon'
        weapon.position.set(0, -2.42, .48)
        weapon.rotation.x = Math.PI * 0.34
        const axeParts: Mesh[] = [
          add(weapon, new CylinderGeometry(.14, .14, 4.2, 12), greenDeep, 0, .55, 0),
          add(weapon, new CylinderGeometry(.2, .2, .32, 12), gold, 0, 2.35, 0),
          add(weapon, new CylinderGeometry(.19, .19, .26, 12), gold, 0, -1.35, 0),
          // Curved emerald-steel greataxe blade + gold collar
          add(weapon, new RoundedBoxGeometry(.22, 1.38, 1.28, 2, .06), steel, 0, 2.15, .64),
          add(weapon, new RoundedBoxGeometry(.26, .92, .76, 2, .04), greenTunic, 0, 2.15, .42),
          add(weapon, new ConeGeometry(.2, .56, 8), goldBright, 0, 2.86, 0),
        ]
        for (const m of axeParts) m.removeFromParent()
        weapon.add(mergeColoredMeshes(axeParts, ghost))
        arm.add(weapon)
      }
      root.add(arm)
    }
    templates.set(key, root)
    return root.clone(true)
  }
  if (definitionId === 'cyclops') {
    // Polyphemus: ~8.6-stud multi-brick giant, single central forehead eye, sheepskin kilt, barefoot & rough wooden club
    const skin = '#c98f66'
    const skinShade = '#b07850'
    const wool = '#ede9dd'
    const woolShade = '#d6cfc0'
    const belt = '#5c3a23'
    const hair = '#4a3222'
    const clubWood = '#6b4226'
    const clubDark = '#4a2c18'

    for (const [side, x] of [['left', -.92], ['right', .92]] as const) {
      const leg = new Group()
      leg.name = `${side}-leg`
      leg.position.set(x, 2.8, 0)
      const legParts: Mesh[] = [
        // Barefoot giant feet grounded cleanly at y = 0 (2.8 - 2.52 - 0.28 = 0)
        add(leg, new RoundedBoxGeometry(1.18, .56, 1.54, 3, .1), skinShade, 0, -2.52, .18),
        // Sculpted bare toes protruding slightly forward
        add(leg, new RoundedBoxGeometry(.36, .26, .34, 2, .06), skin, -.32, -2.66, .92),
        add(leg, new RoundedBoxGeometry(.26, .24, .3, 2, .05), skin, .04, -2.68, .9),
        add(leg, new RoundedBoxGeometry(.24, .22, .26, 2, .05), skin, .34, -2.69, .86),
        // Muscular bare shins & knees
        add(leg, new RoundedBoxGeometry(1.06, 2.08, 1.18, 3, .12), skin, 0, -1.24, 0),
        add(leg, new RoundedBoxGeometry(1.12, .42, 1.24, 2, .06), skinShade, 0, -.52, .06),
      ]
      for (const m of legParts) m.removeFromParent()
      leg.add(mergeColoredMeshes(legParts, ghost))
      root.add(leg)
    }

    const bodyParts: Mesh[] = [
      // Ragged sheepskin kilt (羊皮短裙) & thick leather waist belt
      add(root, new RoundedBoxGeometry(2.88, 1.18, 1.82, 3, .12), wool, 0, 3.06, 0),
      add(root, new RoundedBoxGeometry(3.04, .32, 1.94, 2, .06), belt, 0, 3.64, .04),
      add(root, new RoundedBoxGeometry(.54, .46, .24, 2, .04), '#b45309', 0, 3.64, .98),
      add(root, new RoundedBoxGeometry(.72, .56, .32, 2, .06), woolShade, -.86, 2.58, .86),
      add(root, new RoundedBoxGeometry(.76, .62, .32, 2, .06), wool, .12, 2.54, .88),
      add(root, new RoundedBoxGeometry(.68, .52, .32, 2, .06), woolShade, .94, 2.6, .84),
      // Massive bare-chested muscular torso & diagonal sheepskin shoulder strap
      add(root, new RoundedBoxGeometry(3.42, 2.56, 1.92, 3, .16), skin, 0, 5.04, 0),
      add(root, new RoundedBoxGeometry(2.74, 1.18, 2.06, 3, .12), skinShade, 0, 5.42, .08),
      add(root, new RoundedBoxGeometry(1.24, .54, 1.72, 3, .1), skin, -1.46, 6.26, 0),
      add(root, new RoundedBoxGeometry(1.24, .54, 1.72, 3, .1), skin, 1.46, 6.26, 0),
      // Sheepskin sling across chest & back
      add(root, new RoundedBoxGeometry(1.06, .42, 2.1, 3, .08), wool, -1.04, 6.32, 0),
      add(root, new RoundedBoxGeometry(.84, 2.58, 2.08, 3, .08), woolShade, -.26, 5.06, .02),
      // Rugged Cyclops head, heavy brow ridge, wide jaw & shaggy beard/hair
      add(root, new RoundedBoxGeometry(1.86, 1.66, 1.64, 3, .14), skin, 0, 7.36, .12),
      add(root, new RoundedBoxGeometry(1.94, .34, 1.78, 3, .08), skinShade, 0, 7.98, .22),
      add(root, new RoundedBoxGeometry(1.56, .66, .46, 3, .08), hair, 0, 6.56, .82),
      add(root, new RoundedBoxGeometry(1.12, .52, .38, 2, .06), hair, 0, 6.08, .92),
      add(root, new RoundedBoxGeometry(1.96, .58, 1.76, 3, .1), hair, 0, 8.32, .04),
      add(root, new RoundedBoxGeometry(1.82, 1.24, .54, 3, .08), hair, 0, 7.46, -.66),
      // Classic LEGO studs crowning the giant's shaggy head
      add(root, new CylinderGeometry(.22, .22, .14, 14), hair, -.42, 8.66, .04),
      add(root, new CylinderGeometry(.22, .22, .14, 14), hair, .42, 8.66, .04),
    ]
    for (const m of bodyParts) m.removeFromParent()
    root.add(mergeColoredMeshes(bodyParts, ghost))

    // Signature single central forehead eye (tile-eye-1x1 + round-1x1-plate white)
    const eyeGroup = new Group()
    eyeGroup.name = 'cyclops-eye'
    eyeGroup.position.set(0, 7.56, .96)
    const eyeParts: Mesh[] = [
      add(eyeGroup, new CylinderGeometry(.44, .44, .18, 18), '#f8fafc', 0, 0, 0),
      add(eyeGroup, new CylinderGeometry(.28, .28, .22, 16), '#d97706', 0, 0, .02),
      add(eyeGroup, new CylinderGeometry(.15, .15, .25, 14), '#0f172a', 0, 0, .03),
      add(eyeGroup, new SphereGeometry(.07, 8, 6), '#ffffff', -.1, .1, .14),
    ]
    for (const ep of eyeParts) {
      if (ep.geometry instanceof CylinderGeometry) ep.rotation.x = Math.PI / 2
      ep.removeFromParent()
    }
    eyeGroup.add(mergeColoredMeshes(eyeParts, ghost))
    root.add(eyeGroup)

    for (const [side, x] of [['left', 2.24], ['right', -2.24]] as const) {
      const arm = new Group()
      arm.name = `${side}-arm`
      arm.position.set(x, 5.95, 0)
      const armParts: Mesh[] = [
        add(arm, new RoundedBoxGeometry(1.12, 1.48, 1.12, 3, .12), skin, 0, -.46, 0),
        add(arm, new RoundedBoxGeometry(1.24, 1.72, 1.24, 3, .14), skinShade, 0, -1.88, .16),
        add(arm, new RoundedBoxGeometry(1.14, .74, 1.14, 3, .12), skin, 0, -2.92, .26),
      ]
      for (const m of armParts) m.removeFromParent()
      arm.add(mergeColoredMeshes(armParts, ghost))
      if (side === 'right') {
        // Rough olive-wood giant shepherd club
        const weapon = new Group()
        weapon.name = 'weapon'
        weapon.position.set(0, -2.86, .54)
        weapon.rotation.x = Math.PI * 0.34
        const clubParts: Mesh[] = [
          add(weapon, new CylinderGeometry(.28, .16, 4.4, 12), clubWood, 0, .62, 0),
          add(weapon, new RoundedBoxGeometry(.72, 1.18, .72, 3, .12), clubDark, 0, 2.38, 0),
          add(weapon, new CylinderGeometry(.22, .22, .26, 10), belt, 0, -.95, 0),
        ]
        for (const m of clubParts) m.removeFromParent()
        weapon.add(mergeColoredMeshes(clubParts, ghost))
        arm.add(weapon)
      }
      root.add(arm)
    }
    templates.set(key, root)
    return root.clone(true)
  }
  if (definitionId === 'swine') {
    // Enchanted Swine: brick-2x2 pink quadruped, slope-cheese-1x1 pink ears, round-1x1-plate snout
    const pink = '#f9a8d4'
    const pinkDark = '#f472b6'
    const earPink = '#ec4899'
    const hoof = '#52525b'

    for (const [name, x, z] of [
      ['left-leg', -.52, -.68],
      ['right-leg', .52, -.68],
      ['left-arm', -.52, .68],
      ['right-arm', .52, .68],
    ] as const) {
      const leg = new Group()
      leg.name = name
      leg.position.set(x, .72, z)
      const legParts: Mesh[] = [
        add(leg, new RoundedBoxGeometry(.42, .48, .44, 3, .08), pink, 0, -.2, 0),
        // Dark trotter hoof grounded cleanly at y = 0 (0.72 - 0.58 - 0.14 = 0)
        add(leg, new RoundedBoxGeometry(.38, .28, .42, 3, .06), hoof, 0, -.58, .02),
      ]
      for (const m of legParts) m.removeFromParent()
      leg.add(mergeColoredMeshes(legParts, ghost))
      root.add(leg)
    }

    const bodyParts: Mesh[] = [
      // Plump brick-2x2 pink body + 4 classic LEGO studs on back
      add(root, new RoundedBoxGeometry(1.68, 1.08, 1.88, 3, .14), pink, 0, 1.24, 0),
      add(root, new RoundedBoxGeometry(1.52, .88, .36, 3, .1), pinkDark, 0, 1.24, -.86),
      // Round pig head (+Z) & expressive dark eyes
      add(root, new RoundedBoxGeometry(1.16, .92, .82, 3, .12), pink, 0, 1.44, 1.12),
      add(root, new RoundedBoxGeometry(.14, .16, .12, 2, .03), '#1e293b', -.34, 1.6, 1.52),
      add(root, new RoundedBoxGeometry(.14, .16, .12, 2, .03), '#1e293b', .34, 1.6, 1.52),
      // Curly little tail at rear (-Z)
      add(root, new TorusGeometry(.16, .06, 8, 14, Math.PI * 1.5), pinkDark, 0, 1.48, -1.04),
    ]
    // Twin angled slope-cheese-1x1 pink ears
    for (const side of [-1, 1]) {
      const ear = add(root, new ConeGeometry(.24, .44, 4), earPink, side * .46, 2.02, 1.08)
      ear.rotation.z = -side * .38
      ear.rotation.x = .22
      bodyParts.push(ear)
    }
    for (const sx of [-.4, .4]) for (const sz of [-.42, .42]) {
      bodyParts.push(add(root, new CylinderGeometry(.18, .18, .12, 12), pink, sx, 1.84, sz))
    }
    for (const m of bodyParts) m.removeFromParent()
    root.add(mergeColoredMeshes(bodyParts, ghost))

    // Signature round-1x1-plate pink snout with twin nostrils
    const snoutGroup = new Group()
    snoutGroup.name = 'pig-snout'
    snoutGroup.position.set(0, 1.32, 1.64)
    const snoutDisc = add(snoutGroup, new CylinderGeometry(.32, .34, .28, 16), pinkDark, 0, 0, 0)
    snoutDisc.rotation.x = Math.PI / 2
    const nostrilL = add(snoutGroup, new CylinderGeometry(.055, .055, .08, 8), '#4c1d3d', -.11, .02, .14)
    nostrilL.rotation.x = Math.PI / 2
    const nostrilR = add(snoutGroup, new CylinderGeometry(.055, .055, .08, 8), '#4c1d3d', .11, .02, .14)
    nostrilR.rotation.x = Math.PI / 2
    const snoutParts = [snoutDisc, nostrilL, nostrilR]
    for (const sp of snoutParts) sp.removeFromParent()
    snoutGroup.add(mergeColoredMeshes(snoutParts, ghost))
    root.add(snoutGroup)

    templates.set(key, root)
    return root.clone(true)
  }
  if (definitionId === 'sacred-cattle') {
    // Cattle of Helios: brick-2x4 white broad-browed ox with curved reddish-brown (lego-70) horns & solar garland
    const coat = '#f8fafc'
    const coatShade = '#e2e8f0'
    const muzzle = '#e7d5c0'
    const hoof = '#3f3f46'
    const hornBrown = '#6b3f23'
    const gold = '#eab308'

    for (const [name, x, z] of [
      ['left-leg', -.56, -1.12],
      ['right-leg', .56, -1.12],
      ['left-arm', -.56, 1.08],
      ['right-arm', .56, 1.08],
    ] as const) {
      const leg = new Group()
      leg.name = name
      leg.position.set(x, 1.28, z)
      const legParts: Mesh[] = [
        add(leg, new RoundedBoxGeometry(.48, .96, .52, 3, .08), coat, 0, -.48, 0),
        // Dark cloven hoof grounded cleanly at y = 0 (1.28 - 1.12 - 0.16 = 0)
        add(leg, new RoundedBoxGeometry(.44, .32, .52, 3, .06), hoof, 0, -1.12, .03),
      ]
      for (const m of legParts) m.removeFromParent()
      leg.add(mergeColoredMeshes(legParts, ghost))
      root.add(leg)
    }

    const bodyParts: Mesh[] = [
      // Broad brick-2x4 white ox body with Helios golden ribbon garland
      add(root, new RoundedBoxGeometry(1.78, 1.28, 2.92, 3, .14), coat, 0, 1.88, 0),
      add(root, new RoundedBoxGeometry(1.56, 1.08, .54, 3, .1), coatShade, 0, 1.94, 1.32),
      add(root, new RoundedBoxGeometry(1.86, .34, .68, 2, .05), gold, 0, 2.38, .48),
      // Wide Homeric brow & white ox head (+Z)
      add(root, new RoundedBoxGeometry(1.32, 1.04, 1.06, 3, .12), coat, 0, 2.52, 1.68),
      add(root, new RoundedBoxGeometry(.96, .56, .52, 3, .1), muzzle, 0, 2.22, 2.26),
      // Gentle dark eyes & nostrils
      add(root, new RoundedBoxGeometry(.14, .16, .12, 2, .03), '#1e293b', -.54, 2.66, 2.18),
      add(root, new RoundedBoxGeometry(.14, .16, .12, 2, .03), '#1e293b', .54, 2.66, 2.18),
      add(root, new RoundedBoxGeometry(.1, .1, .08, 1, .02), '#5c4033', -.22, 2.22, 2.52),
      add(root, new RoundedBoxGeometry(.1, .1, .08, 1, .02), '#5c4033', .22, 2.22, 2.52),
      // White ears under horns
      add(root, new RoundedBoxGeometry(.36, .22, .26, 2, .05), coatShade, -.78, 2.68, 1.56),
      add(root, new RoundedBoxGeometry(.36, .22, .26, 2, .05), coatShade, .78, 2.68, 1.56),
    ]
    // Tufted white tail (-Z)
    const tail = add(root, new RoundedBoxGeometry(.22, 1.18, .22, 2, .05), coatShade, 0, 1.48, -1.56)
    tail.rotation.x = -.18
    bodyParts.push(tail)
    // Classic LEGO studs along white 2x4 back
    for (const sx of [-.42, .42]) for (const sz of [-1.02, -.34, .34, 1.02]) {
      bodyParts.push(add(root, new CylinderGeometry(.18, .18, .12, 12), sz === .34 ? gold : coat, sx, 2.58, sz))
    }
    for (const m of bodyParts) m.removeFromParent()
    root.add(mergeColoredMeshes(bodyParts, ghost))

    // Signature curved reddish-brown (lego-70) horns (宽额弯角)
    const hornsGroup = new Group()
    hornsGroup.name = 'cattle-horns'
    const hornParts: Mesh[] = []
    for (const side of [-1, 1]) {
      const base = add(hornsGroup, new CylinderGeometry(.11, .16, .62, 10), hornBrown, side * .84, 2.94, 1.66)
      base.rotation.z = -side * 1.18
      const tip = add(hornsGroup, new ConeGeometry(.11, .72, 10), hornBrown, side * 1.18, 3.24, 1.78)
      tip.rotation.z = -side * .28
      tip.rotation.x = .24
      hornParts.push(base, tip)
    }
    for (const hp of hornParts) hp.removeFromParent()
    hornsGroup.add(mergeColoredMeshes(hornParts, ghost))
    root.add(hornsGroup)

    templates.set(key, root)
    return root.clone(true)
  }
  if (definitionId === 'six-headed-monster') {
    // Scylla: stationary sea-cave horror with 6 long black necks (bar-4l + 38801 collars) & 6 dark-gray serpent heads (28588 lego-72)
    const rockDark = '#334155'
    const rockMid = '#475569'
    const rockLight = '#64748b'
    const neckBlack = '#1e293b'
    const collarGray = '#334155'
    const seaTeal = '#0d9488'
    const fangWhite = '#f8fafc'
    const eyeGlow = factionId === 'red' ? '#f97316' : '#2dd4bf'

    const buildSerpentNeck = (
      parent: Group,
      headName: string,
      opts: { baseX: number; baseY: number; baseZ: number; tipX: number; tipY: number; tipZ: number; yaw: number },
    ) => {
      const neckParts: Mesh[] = []
      const segments = 4
      for (let i = 0; i < segments; i += 1) {
        const t0 = i / segments
        const t1 = (i + 1) / segments
        const p0 = new Vector3(
          opts.baseX + (opts.tipX - opts.baseX) * t0,
          opts.baseY + (opts.tipY - opts.baseY) * t0 + Math.sin(t0 * Math.PI) * .35,
          opts.baseZ + (opts.tipZ - opts.baseZ) * t0 + Math.sin(t0 * Math.PI) * .25,
        )
        const p1 = new Vector3(
          opts.baseX + (opts.tipX - opts.baseX) * t1,
          opts.baseY + (opts.tipY - opts.baseY) * t1 + Math.sin(t1 * Math.PI) * .35,
          opts.baseZ + (opts.tipZ - opts.baseZ) * t1 + Math.sin(t1 * Math.PI) * .25,
        )
        const delta = p1.clone().sub(p0)
        const len = delta.length()
        const mid = p0.clone().add(p1).multiplyScalar(.5)
        const seg = add(parent, new CylinderGeometry(.16, .2, len + .08, 12), neckBlack, mid.x, mid.y, mid.z)
        seg.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), delta.normalize())
        const collar = add(parent, new CylinderGeometry(.24, .24, .18, 12), collarGray, p1.x, p1.y, p1.z)
        collar.quaternion.copy(seg.quaternion)
        neckParts.push(seg, collar)
      }
      for (const np of neckParts) np.removeFromParent()
      parent.add(mergeColoredMeshes(neckParts, ghost))

      const head = new Group()
      head.name = headName
      head.position.set(opts.tipX, opts.tipY, opts.tipZ)
      head.rotation.y = opts.yaw
      const headParts: Mesh[] = [
        // Sculpted dark-gray serpent skull (28588 lego-72) & gaping fanged jaws
        add(head, new RoundedBoxGeometry(.76, .48, 1.04, 3, .1), rockMid, 0, .14, .22),
        add(head, new RoundedBoxGeometry(.64, .24, .88, 3, .06), rockLight, 0, -.2, .26),
        // Horned dorsal ridge
        add(head, new ConeGeometry(.14, .42, 6), rockDark, -.24, .46, -.12),
        add(head, new ConeGeometry(.14, .42, 6), rockDark, .24, .46, -.12),
        // Glowing sea-serpent eyes
        add(head, new SphereGeometry(.1, 8, 6), eyeGlow, -.34, .22, .44),
        add(head, new SphereGeometry(.1, 8, 6), eyeGlow, .34, .22, .44),
        // Twin white fangs
        add(head, new ConeGeometry(.06, .24, 6), fangWhite, -.2, -.05, .66),
        add(head, new ConeGeometry(.06, .24, 6), fangWhite, .2, -.05, .66),
      ]
      for (const f of headParts.slice(-2)) f.rotation.x = Math.PI
      for (const hp of headParts) hp.removeFromParent()
      head.add(mergeColoredMeshes(headParts, ghost))
      parent.add(head)
    }

    // Grounded sea-cave rock lair & writhing tentacles (bottom slab exact y = 0: 0.3 - 0.3 = 0)
    const lairParts: Mesh[] = [
      add(root, new RoundedBoxGeometry(4.1, .6, 3.9, 3, .1), rockDark, 0, .3, 0),
      add(root, new RoundedBoxGeometry(3.4, 1.18, 3.2, 3, .14), rockMid, 0, 1.12, -.12),
      add(root, new RoundedBoxGeometry(2.5, .94, 2.3, 3, .12), rockDark, 0, 2.02, -.24),
      // Sea-foam crevices & base tentacle coils
      add(root, new RoundedBoxGeometry(1.1, .34, .9, 2, .06), seaTeal, -1.55, .42, 1.25),
      add(root, new RoundedBoxGeometry(1.1, .34, .9, 2, .06), seaTeal, 1.55, .42, 1.25),
      add(root, new RoundedBoxGeometry(1.2, .38, .85, 2, .06), neckBlack, 0, .54, 1.55),
    ]
    for (const m of lairParts) m.removeFromParent()
    root.add(mergeColoredMeshes(lairParts, ghost))

    // Map all 6 serpent necks across the 4 standard rig joints so Scylla sways & lunges cleanly on attack!
    const leftFront = new Group()
    leftFront.name = 'left-arm'
    leftFront.position.set(1.0, 2.0, .4)
    buildSerpentNeck(leftFront, 'serpent-head-1', { baseX: 0, baseY: 0, baseZ: 0, tipX: .62, tipY: 3.55, tipZ: 1.05, yaw: .34 })
    buildSerpentNeck(leftFront, 'serpent-head-3', { baseX: -.42, baseY: .25, baseZ: -.12, tipX: -.12, tipY: 4.95, tipZ: .92, yaw: .12 })
    root.add(leftFront)

    const rightFront = new Group()
    rightFront.name = 'right-arm'
    rightFront.position.set(-1.0, 2.0, .4)
    buildSerpentNeck(rightFront, 'serpent-head-2', { baseX: 0, baseY: 0, baseZ: 0, tipX: -.62, tipY: 3.55, tipZ: 1.05, yaw: -.34 })
    buildSerpentNeck(rightFront, 'serpent-head-4', { baseX: .42, baseY: .25, baseZ: -.12, tipX: .12, tipY: 4.95, tipZ: .92, yaw: -.12 })
    root.add(rightFront)

    const leftRear = new Group()
    leftRear.name = 'left-leg'
    leftRear.position.set(1.18, 1.75, -.58)
    buildSerpentNeck(leftRear, 'serpent-head-5', { baseX: 0, baseY: 0, baseZ: 0, tipX: .82, tipY: 2.95, tipZ: .22, yaw: .68 })
    root.add(leftRear)

    const rightRear = new Group()
    rightRear.name = 'right-leg'
    rightRear.position.set(-1.18, 1.75, -.58)
    buildSerpentNeck(rightRear, 'serpent-head-6', { baseX: 0, baseY: 0, baseZ: 0, tipX: -.82, tipY: 2.95, tipZ: .22, yaw: -.68 })
    root.add(rightRear)

    templates.set(key, root)
    return finish(root)
  }
  if (definitionId === 'cerberus') {
    // Fluffy (Three-Headed Hound): quadruped giant (~4.8H) with deep brown torso & 3 independent dog heads
    const fur = '#5c3a21'
    const furDark = '#3f2614'
    const furLight = '#7c5030'
    const collar = '#991b1b'
    const gold = '#eab308'
    const claw = '#1e293b'
    const eyeGlow = factionId === 'red' ? '#facc15' : '#38bdf8'

    for (const [name, x, z] of [
      ['left-leg', -.88, -1.25],
      ['right-leg', .88, -1.25],
      ['left-arm', -.88, 1.18],
      ['right-arm', .88, 1.18],
    ] as const) {
      const leg = new Group()
      leg.name = name
      leg.position.set(x, 1.6, z)
      const legParts: Mesh[] = [
        add(leg, new RoundedBoxGeometry(.66, 1.18, .72, 3, .1), fur, 0, -.56, 0),
        // Grounded giant paws exact at y = 0 (1.6 - 1.42 - 0.18 = 0)
        add(leg, new RoundedBoxGeometry(.68, .36, .88, 3, .08), furDark, 0, -1.42, .12),
        add(leg, new ConeGeometry(.08, .22, 6), claw, -.2, -1.5, .56),
        add(leg, new ConeGeometry(.08, .22, 6), claw, 0, -1.5, .58),
        add(leg, new ConeGeometry(.08, .22, 6), claw, .2, -1.5, .56),
      ]
      for (const c of legParts.slice(-3)) c.rotation.x = Math.PI / 2
      for (const m of legParts) m.removeFromParent()
      leg.add(mergeColoredMeshes(legParts, ghost))
      root.add(leg)
    }

    const bodyParts: Mesh[] = [
      // Muscular deep brown hound torso & chest ruff
      add(root, new RoundedBoxGeometry(2.24, 1.44, 3.18, 3, .16), fur, 0, 2.22, 0),
      add(root, new RoundedBoxGeometry(2.42, 1.32, 1.18, 3, .14), furDark, 0, 2.38, 1.08),
      add(root, new RoundedBoxGeometry(1.88, 1.16, .68, 3, .12), furLight, 0, 2.18, -1.48),
      // Studded crimson guardian collar across shoulders
      add(root, new RoundedBoxGeometry(2.54, .34, .42, 2, .06), collar, 0, 2.86, 1.46),
      add(root, new CylinderGeometry(.14, .14, .16, 10), gold, -.82, 2.86, 1.68),
      add(root, new CylinderGeometry(.14, .14, .16, 10), gold, 0, 2.86, 1.7),
      add(root, new CylinderGeometry(.14, .14, .16, 10), gold, .82, 2.86, 1.68),
    ]
    for (const s of bodyParts.slice(-3)) s.rotation.x = Math.PI / 2
    // Wagging / upright hound tail at rear (-Z)
    const tail = add(root, new RoundedBoxGeometry(.32, 1.18, .32, 2, .06), furDark, 0, 2.88, -1.92)
    tail.rotation.x = -.42
    bodyParts.push(tail)
    for (const sx of [-.55, .55]) for (const sz of [-.9, -.2, .5]) {
      bodyParts.push(add(root, new CylinderGeometry(.2, .2, .12, 12), fur, sx, 2.98, sz))
    }
    for (const m of bodyParts) m.removeFromParent()
    root.add(mergeColoredMeshes(bodyParts, ghost))

    // Three independent sculpted hound heads (left, center, right)
    const buildHoundHead = (headName: string, hx: number, hy: number, hz: number, yaw: number) => {
      const head = new Group()
      head.name = headName
      head.position.set(hx, hy, hz)
      head.rotation.y = yaw
      const headParts: Mesh[] = [
        // Neck & crimson collar ring
        add(head, new CylinderGeometry(.34, .42, .82, 12), furDark, 0, -.42, -.32),
        add(head, new CylinderGeometry(.44, .46, .2, 12), collar, 0, -.58, -.32),
        // Skull & broad snout
        add(head, new RoundedBoxGeometry(.88, .78, .92, 3, .12), fur, 0, .24, .06),
        add(head, new RoundedBoxGeometry(.62, .44, .74, 3, .1), furLight, 0, .06, .74),
        // Black nose & glaring eyes
        add(head, new RoundedBoxGeometry(.26, .18, .16, 2, .04), '#0f172a', 0, .2, 1.12),
        add(head, new SphereGeometry(.11, 8, 6), eyeGlow, -.26, .38, .5),
        add(head, new SphereGeometry(.11, 8, 6), eyeGlow, .26, .38, .5),
        // Twin white canine fangs
        add(head, new ConeGeometry(.065, .24, 6), '#f8fafc', -.18, -.16, .96),
        add(head, new ConeGeometry(.065, .24, 6), '#f8fafc', .18, -.16, .96),
        // Floppy triangular hound ears
        add(head, new RoundedBoxGeometry(.22, .54, .34, 2, .05), furDark, -.48, .54, -.1),
        add(head, new RoundedBoxGeometry(.22, .54, .34, 2, .05), furDark, .48, .54, -.1),
      ]
      for (const f of headParts.slice(7, 9)) f.rotation.x = Math.PI
      headParts[9].rotation.z = .28
      headParts[10].rotation.z = -.28
      for (const hp of headParts) hp.removeFromParent()
      head.add(mergeColoredMeshes(headParts, ghost))
      root.add(head)
    }
    buildHoundHead('hound-head-left', -1.04, 3.45, 1.72, -.28)
    buildHoundHead('hound-head-center', 0, 3.82, 2.02, 0)
    buildHoundHead('hound-head-right', 1.04, 3.45, 1.72, .28)

    templates.set(key, root)
    return finish(root)
  }
  if (definitionId === 'mountain-troll') {
    // Mountain Troll: gray-green (#6b7f6e) giant (~6.8H), broad shoulders, brown leather waist armor & rough wooden club
    const skin = '#6b7f6e'
    const skinDark = '#526355'
    const skinLight = '#839887'
    const leather = '#6b4226'
    const leatherDark = '#4a2c18'
    const clubWood = '#784b2a'
    const clubBand = '#475569'

    for (const [side, x] of [['left', -.84], ['right', .84]] as const) {
      const leg = new Group()
      leg.name = `${side}-leg`
      leg.position.set(x, 2.25, 0)
      const legParts: Mesh[] = [
        // Stumpy gray-green troll feet grounded cleanly at y = 0 (2.25 - 1.97 - 0.28 = 0)
        add(leg, new RoundedBoxGeometry(1.16, .56, 1.48, 3, .1), skinDark, 0, -1.97, .16),
        add(leg, new RoundedBoxGeometry(1.02, 1.66, 1.12, 3, .12), skin, 0, -.92, 0),
        add(leg, new RoundedBoxGeometry(1.08, .38, 1.18, 2, .06), leather, 0, -.28, .04),
      ]
      for (const m of legParts) m.removeFromParent()
      leg.add(mergeColoredMeshes(legParts, ghost))
      root.add(leg)
    }

    const bodyParts: Mesh[] = [
      // Brown leather loincloth & waist armor (棕皮腰甲)
      add(root, new RoundedBoxGeometry(2.58, .96, 1.62, 3, .1), leather, 0, 2.52, 0),
      add(root, new RoundedBoxGeometry(2.72, .28, 1.72, 2, .05), leatherDark, 0, 2.94, .04),
      add(root, new RoundedBoxGeometry(.74, .68, .26, 2, .05), leatherDark, 0, 2.24, .82),
      // Massive hunched gray-green chest & broad shoulders
      add(root, new RoundedBoxGeometry(3.26, 2.28, 1.84, 3, .16), skin, 0, 4.18, 0),
      add(root, new RoundedBoxGeometry(2.58, 1.24, 1.96, 3, .14), skinLight, 0, 4.38, .08),
      add(root, new RoundedBoxGeometry(1.28, .66, 1.68, 3, .12), skinDark, -1.42, 5.26, 0),
      add(root, new RoundedBoxGeometry(1.28, .66, 1.68, 3, .12), skinDark, 1.42, 5.26, 0),
      // Leather cross-strap
      add(root, new RoundedBoxGeometry(.64, 2.32, 1.98, 2, .06), leather, -.48, 4.18, .02),
      // Small brutish troll head, heavy brow, big nose, pointed ears & lower tusks
      add(root, new RoundedBoxGeometry(1.44, 1.24, 1.32, 3, .14), skin, 0, 5.96, .18),
      add(root, new RoundedBoxGeometry(1.52, .32, 1.44, 3, .08), skinDark, 0, 6.46, .26),
      add(root, new RoundedBoxGeometry(.36, .34, .34, 2, .08), skinLight, 0, 5.92, .9),
      add(root, new RoundedBoxGeometry(.22, .16, .12, 2, .03), '#facc15', -.32, 6.14, .84),
      add(root, new RoundedBoxGeometry(.22, .16, .12, 2, .03), '#facc15', .32, 6.14, .84),
      add(root, new ConeGeometry(.1, .28, 6), '#f8fafc', -.28, 5.66, .88),
      add(root, new ConeGeometry(.1, .28, 6), '#f8fafc', .28, 5.66, .88),
      add(root, new RoundedBoxGeometry(.24, .44, .3, 2, .05), skinDark, -.82, 6.06, .12),
      add(root, new RoundedBoxGeometry(.24, .44, .3, 2, .05), skinDark, .82, 6.06, .12),
      // Classic LEGO studs on bald troll skull
      add(root, new CylinderGeometry(.2, .2, .14, 14), skin, -.34, 6.68, .18),
      add(root, new CylinderGeometry(.2, .2, .14, 14), skin, .34, 6.68, .18),
    ]
    for (const m of bodyParts) m.removeFromParent()
    root.add(mergeColoredMeshes(bodyParts, ghost))

    for (const [side, x] of [['left', 2.04], ['right', -2.04]] as const) {
      const arm = new Group()
      arm.name = `${side}-arm`
      arm.position.set(x, 4.95, 0)
      const armParts: Mesh[] = [
        add(arm, new RoundedBoxGeometry(1.06, 1.38, 1.06, 3, .12), skin, 0, -.42, 0),
        add(arm, new RoundedBoxGeometry(1.16, 1.62, 1.16, 3, .14), skinDark, 0, -1.72, .16),
        add(arm, new RoundedBoxGeometry(1.08, .68, 1.08, 3, .12), skin, 0, -2.66, .24),
      ]
      for (const m of armParts) m.removeFromParent()
      arm.add(mergeColoredMeshes(armParts, ghost))
      if (side === 'right') {
        // Massive rough wooden troll club (原木棒槌)
        const weapon = new Group()
        weapon.name = 'weapon'
        weapon.position.set(0, -2.58, .5)
        weapon.rotation.x = Math.PI * 0.34
        const clubParts: Mesh[] = [
          add(weapon, new CylinderGeometry(.26, .16, 4.15, 12), clubWood, 0, .58, 0),
          add(weapon, new RoundedBoxGeometry(.74, 1.24, .74, 3, .14), leatherDark, 0, 2.24, 0),
          add(weapon, new CylinderGeometry(.38, .38, .18, 12), clubBand, 0, 1.72, 0),
          add(weapon, new CylinderGeometry(.22, .22, .24, 10), leather, 0, -.88, 0),
        ]
        for (const m of clubParts) m.removeFromParent()
        weapon.add(mergeColoredMeshes(clubParts, ghost))
        arm.add(weapon)
      }
      root.add(arm)
    }
    templates.set(key, root)
    return finish(root)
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
  const skeleton = definitionId === 'skeleton'
  const engineer = definitionId === 'engineer'
  const monkeyKing = definitionId === 'monkey-king'
  const rakeWarrior = definitionId === 'rake-warrior'
  const disguiseVillager = definitionId === 'disguise-villager'
  const boneDemon = definitionId === 'bone-demon'
  const fanPrincess = definitionId === 'fan-princess'
  const crownedKnight = definitionId === 'crowned-knight'
  const courtWizard = definitionId === 'court-wizard'
  const enchantress = definitionId === 'enchantress'
  const grailKnight = definitionId === 'grail-knight'
  const lakeSpirit = definitionId === 'lake-spirit'
  const heavyKnight = definitionId === 'heavy-knight'
  const wandererHero = definitionId === 'wanderer-hero'
  const wandererBeggar = definitionId === 'wanderer-beggar'
  const shade = definitionId === 'shade'
  const gryffindorWizard = definitionId === 'gryffindor-wizard'
  const scholarWitch = definitionId === 'scholar-witch'
  const archmage = definitionId === 'archmage'
  const potionsMaster = definitionId === 'potions-master'
  const darkWizard = definitionId === 'dark-wizard'
  const heavyBlack = heavyKnight && factionId === 'red'
  const palette = getWorldFactionPalette(factionId, factionColor)
  const faction = palette.printAccent
  const shirt = costume ? costume.shirt : skeleton ? '#e8e4d8'
    : boneDemon ? '#e2e8f0'
      : monkeyKing ? '#d9a441'
        : rakeWarrior ? '#2e5d74'
          : disguiseVillager ? '#a68a64'
            : fanPrincess ? '#0f766e'
              : crownedKnight ? '#1e3a5f'
                : courtWizard ? '#4b6584'
                  : enchantress ? '#4c1d95'
                    : grailKnight ? '#f8fafc'
                      : lakeSpirit ? '#e0f2fe'
                        : heavyKnight ? (heavyBlack ? '#1f2937' : '#cbd5e1')
                          : wandererHero ? '#b58342'
                            : wandererBeggar ? '#6b5a4d'
                              : shade ? '#e2eef8'
                                : gryffindorWizard || scholarWitch ? '#1f2937'
                                  : archmage ? '#6d5a8a'
                                    : potionsMaster ? '#111827'
                                      : darkWizard ? '#4c1d95'
                                        : engineer ? '#b89566'
                                          : mage ? '#413361'
                                            : priest ? '#e7ddc1'
                                              : pikeman ? '#3b4856'
                                                : archer ? palette.archerTunic : palette.knightTunic
  const capeColor = costume ? costume.cape : boneDemon ? '#e2e8f0'
    : monkeyKing ? '#dc2626'
      : fanPrincess ? '#115e59'
        : crownedKnight ? (factionId === 'red' ? '#991b1b' : '#1e3a8a')
          : courtWizard ? '#334155'
            : enchantress ? '#18181b'
              : grailKnight ? '#b91c1c'
                : lakeSpirit ? '#7dd3fc'
                  : heavyKnight ? (heavyBlack ? '#7f1d1d' : factionId === 'blue' ? '#1e3a8a' : '#475569')
                    : wandererHero ? (factionId === 'red' ? '#991b1b' : '#8c3222')
                      : wandererBeggar ? '#5a4638'
                        : shade ? '#dbeafe'
                          : gryffindorWizard || scholarWitch ? '#18181b'
                            : archmage ? '#7e6ca0'
                              : potionsMaster ? '#0f172a'
                                : darkWizard ? '#3b0764'
                                  : factionId === 'red' || factionId === 'blue'
                                    ? palette.cape
                                    : (skeleton ? '#4b5563' : priest ? '#243952' : archer ? '#344f42' : palette.cape)
  const trousers = costume ? costume.trousers : skeleton ? '#ded9cb'
    : boneDemon ? '#cbd5e1'
      : monkeyKing ? '#b45309'
        : rakeWarrior ? '#1e3a4c'
          : disguiseVillager ? '#574c41'
            : fanPrincess ? '#115e59'
              : crownedKnight ? '#94a3b8'
                : courtWizard ? '#3c5068'
                  : enchantress ? '#3b0764'
                    : grailKnight ? '#94a3b8'
                      : lakeSpirit ? '#bae6fd'
                        : heavyKnight ? (heavyBlack ? '#111827' : '#64748b')
                          : wandererHero ? '#7c3a21'
                            : wandererBeggar ? '#4a3f37'
                              : shade ? '#cbd5e1'
                                : gryffindorWizard || scholarWitch || potionsMaster ? '#111827'
                                  : archmage ? '#584874'
                                    : darkWizard ? '#3b0764'
                                      : engineer ? '#3d332a'
                                        : mage ? '#272237'
                                          : archer ? '#55402d' : '#293443'
  const skinColor = skeleton ? '#e8e4d8'
    : boneDemon ? '#e5e7eb'
      : monkeyKing ? '#c6894b'
        : rakeWarrior ? rakeWarriorComplexion.skin
          : shade ? '#f1f5f9'
            : wandererBeggar ? '#e5bc96'
              : '#efc59c'
  const handColor = engineer ? '#4a3525'
    : heavyKnight ? (heavyBlack ? '#111827' : '#64748b')
      : crownedKnight || grailKnight ? '#94a3b8'
        : skinColor
  for (const [side, x, part] of [['left', -.45, '3817c'], ['right', .45, '3816c']] as const) {
    const leg = new Group()
    leg.name = `${side}-leg`
    leg.position.set(x, 1.65, 0)
    root.add(leg)
    native(leg, part, trousers, 0, -1.65 + 1.8375 / 2)
  }
  const hips = native(root, '3815b', trousers, 0, 2.15)
  // Slightly inset hips in X/Z so its upper lip never z-fights with the lower walls of torso 973.
  hips.scale.set(.982, 1, .972)
  const staticBodyMeshes: Mesh[] = [
    hips,
    native(root, '973', shirt, 0, 2.9),
    native(root, '3626c', skinColor, 0, 4.1),
  ]
  if (!ghost) {
    const torso = new BufferGeometry()
    torso.setAttribute('position', new BufferAttribute(new Float32Array([
      -.95, 1.8, .507, .95, 1.8, .507, .7, 3.4, .507,
      -.95, 1.8, .507, .7, 3.4, .507, -.7, 3.4, .507,
    ]), 3))
    torso.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]), 2))
    torso.computeVertexNormals()
    const torsoMap = getMinifigurePrint(visualRole, 'torso', faction)
    if (torsoMap) {
      const print = new Mesh(torso, new MeshStandardMaterial({
        map: torsoMap,
        transparent: true,
        opacity: shade ? .62 : 1,
        depthWrite: !shade,
        alphaTest: .02,
        roughness: .42,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }))
      root.add(print)
    }
    const faceGroup = new Group()
    faceGroup.name = 'face-expressions'
    faceGroup.position.y = 4.12
    for (const expression of MINIFIGURE_EXPRESSIONS) {
      const mat = getSharedFaceMaterial(visualRole, faction, expression)
      if (!mat) continue
      const faceMesh = new Mesh(sharedFaceGeometry, mat)
      faceMesh.name = `face-${expression}`
      faceMesh.visible = expression === 'idle'
      faceGroup.add(faceMesh)
    }
    if (faceGroup.children.length > 0) root.add(faceGroup)
  }
  if (costume) {
    addMinifigureCostume(costume, (geometry, color, x, y, z) => {
      const mesh = add(root, geometry, color, x, y, z)
      staticBodyMeshes.push(mesh)
      return mesh
    }, false)
  } else if (!skeleton && !engineer && !monkeyKing && !rakeWarrior && !disguiseVillager && !courtWizard && !grailKnight && !heavyKnight && !wandererBeggar && !darkWizard) {
    const hair = (archer || fanPrincess || enchantress || lakeSpirit || scholarWitch) ? '64807'
      : (priest || mage || boneDemon || shade || archmage || potionsMaster) ? '95225'
        : '21269'
    const hairGeometry = moulds.get(hair)!
    hairGeometry.computeBoundingBox()
    const hairHeight = hairGeometry.boundingBox!.max.y - hairGeometry.boundingBox!.min.y
    const hairColor = boneDemon ? '#e2e8f0'
      : fanPrincess || enchantress || gryffindorWizard || potionsMaster ? '#18181b'
        : scholarWitch ? '#6b4226'
          : archmage || shade ? '#f1f5f9'
            : lakeSpirit ? '#dbeafe'
              : wandererHero ? '#4a2e1b'
                : crownedKnight ? '#5c3d28'
                  : archer ? '#83472b'
                    : (priest || mage) ? '#d1ccc0' : '#47332b'
    staticBodyMeshes.push(native(root, hair, hairColor, 0,
      ((archer || fanPrincess || enchantress || lakeSpirit || scholarWitch) ? 4.96 : 5.08) - hairHeight / 2, -.025))
  }
  if (monkeyKing) {
    // Russet monkey fur crown, gleaming golden headband (金箍) & tiger-skin waist skirt (虎皮裙)
    const furCrown = add(root, new SphereGeometry(.71, 16, 10, 0, Math.PI * 2, 0, Math.PI * .56), '#8c5228', 0, 4.48, -.02)
    furCrown.scale.set(1.03, .62, 1.05)
    const headband = add(root, new TorusGeometry(.69, .068, 10, 24), '#eab308', 0, 4.54, 0)
    headband.rotation.x = Math.PI / 2
    const crest = add(root, new TorusGeometry(.16, .042, 8, 16, Math.PI * 1.4), '#facc15', 0, 4.62, .68)
    crest.rotation.z = -.35
    // Tiger-skin waist wrap around hips
    const skirt = add(root, new CylinderGeometry(.86, .98, .58, 16), '#f59e0b', 0, 1.9, 0)
    skirt.scale.set(1.02, 1, .68)
    staticBodyMeshes.push(furCrown, headband, crest, skirt)
    for (const sx of [-.62, -.22, .22, .62]) {
      staticBodyMeshes.push(add(root, new RoundedBoxGeometry(.12, .52, .12, 1, .02), '#292524', sx, 1.9, .62))
      staticBodyMeshes.push(add(root, new RoundedBoxGeometry(.12, .52, .12, 1, .02), '#292524', sx, 1.9, -.62))
    }
  } else if (rakeWarrior) {
    // Protruding pig snout, big floppy ears & dark monk skullcap
    const cap = add(root, new SphereGeometry(.72, 16, 8, 0, Math.PI * 2, 0, Math.PI * .52), '#27272a', 0, 4.52, -.02)
    cap.scale.set(1.02, .56, 1.04)
    const snout = add(root, new RoundedBoxGeometry(.52, .34, .44, 2, .08), rakeWarriorComplexion.snout, 0, 3.96, .76)
    const nostrilL = add(root, new CylinderGeometry(.055, .055, .06, 8), '#18181b', -.12, 3.98, .98)
    nostrilL.rotation.x = Math.PI / 2
    const nostrilR = add(root, new CylinderGeometry(.055, .055, .06, 8), '#18181b', .12, 3.98, .98)
    nostrilR.rotation.x = Math.PI / 2
    staticBodyMeshes.push(cap, snout, nostrilL, nostrilR)
    for (const side of [-1, 1]) {
      const ear = add(root, new RoundedBoxGeometry(.22, .64, .38, 2, .06), rakeWarriorComplexion.ears, side * .78, 4.02, -.04)
      ear.rotation.z = -side * .36
      staticBodyMeshes.push(ear)
    }
  } else if (disguiseVillager) {
    // Rustic wrapped cloth headscarf (头巾)
    const wrap = add(root, new SphereGeometry(.74, 16, 8, 0, Math.PI * 2, 0, Math.PI * .58), '#cbd5e1', 0, 4.48, -.03)
    wrap.scale.set(1.04, .62, 1.08)
    const band = add(root, new CylinderGeometry(.75, .77, .16, 18), '#94a3b8', 0, 4.46, -.02)
    const tail = add(root, new RoundedBoxGeometry(.48, .54, .18, 2, .05), '#cbd5e1', 0, 4.06, -.74)
    tail.rotation.x = .22
    staticBodyMeshes.push(wrap, band, tail)
  } else if (fanPrincess) {
    // Crimson floral headscarf (头裹花帕) + emerald Banana Leaf Fan (芭蕉扇) hung at waist
    const scarfDome = add(root, new SphereGeometry(.75, 16, 8, 0, Math.PI * 2, 0, Math.PI * .52), '#be123c', 0, 4.66, -.04)
    scarfDome.scale.set(1.04, .52, 1.08)
    const scarfBand = add(root, new CylinderGeometry(.78, .8, .15, 18), '#9f1239', 0, 4.62, -.02)
    const flowerPetal = add(root, new CylinderGeometry(.16, .16, .08, 10), '#f472b6', .66, 4.66, .34)
    flowerPetal.rotation.z = Math.PI / 2
    const flowerCore = add(root, new SphereGeometry(.07, 8, 6), '#fde047', .72, 4.66, .34)
    staticBodyMeshes.push(scarfDome, scarfBand, flowerPetal, flowerCore)
    // Banana-leaf fan hung at left hip (腰间挂芭蕉扇)
    const fanGroup = new Group()
    fanGroup.name = 'banana-fan'
    fanGroup.position.set(.96, 2.02, -.24)
    fanGroup.rotation.set(.18, -.28, -.22)
    const fanParts: Mesh[] = [
      add(fanGroup, new CylinderGeometry(.055, .065, .56, 8), '#78350f', 0, .38, 0),
      add(fanGroup, new RoundedBoxGeometry(.64, .96, .08, 2, .03), '#16a34a', 0, -.32, 0),
      add(fanGroup, new RoundedBoxGeometry(.44, .76, .1, 2, .02), '#22c55e', 0, -.32, 0),
      add(fanGroup, new CylinderGeometry(.026, .026, .86, 6), '#86efac', 0, -.32, .04),
    ]
    for (const m of fanParts) m.removeFromParent()
    fanGroup.add(mergeColoredMeshes(fanParts, ghost))
    root.add(fanGroup)
  } else if (crownedKnight) {
    // Narrow golden royal crown (金色窄王冠), silver shoulder plates & scabbard on left back (左背剑鞘)
    const crownBand = add(root, new CylinderGeometry(.69, .67, .24, 18), '#eab308', 0, 4.86, -.01)
    staticBodyMeshes.push(crownBand)
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2
      staticBodyMeshes.push(add(root, new ConeGeometry(.11, .26, 6), '#facc15', Math.sin(a) * .62, 5.08, Math.cos(a) * .62 - .01))
    }
    for (const side of [-1, 1]) {
      staticBodyMeshes.push(add(root, new RoundedBoxGeometry(.42, .22, .82, 2, .04), '#94a3b8', side * .92, 3.54, 0))
    }
    const scabbard = new Group()
    scabbard.name = 'scabbard'
    scabbard.position.set(.56, 2.7, -.78)
    scabbard.rotation.z = -.34
    const scabParts: Mesh[] = [
      add(scabbard, new RoundedBoxGeometry(.22, 1.56, .14, 2, .03), '#1e3a8a', 0, 0, 0),
      add(scabbard, new RoundedBoxGeometry(.26, .18, .17, 1, .02), '#eab308', 0, .72, 0),
      add(scabbard, new RoundedBoxGeometry(.24, .18, .16, 1, .02), '#eab308', 0, -.72, 0),
    ]
    for (const m of scabParts) m.removeFromParent()
    scabbard.add(mergeColoredMeshes(scabParts, ghost))
    root.add(scabbard)
  } else if (courtWizard) {
    // Merlin: brimless slate cowl/hood (无檐兜帽, NO Disney star hat!) + sculpted long white beard
    const hoodDome = add(root, new SphereGeometry(.76, 18, 10, 0, Math.PI * 2, 0, Math.PI * .6), '#3b526b', 0, 4.5, -.04)
    hoodDome.scale.set(1.03, .72, 1.08)
    const hoodBack = add(root, new RoundedBoxGeometry(1.18, .92, .44, 2, .08), '#3b526b', 0, 4.18, -.58)
    const hoodTrim = add(root, new TorusGeometry(.71, .07, 8, 20, Math.PI * 1.2), '#cbd5e1', 0, 4.34, .46)
    hoodTrim.rotation.z = -Math.PI * 0.1
    const beardUpper = add(root, new RoundedBoxGeometry(.76, .58, .28, 2, .08), '#f1f5f9', 0, 3.52, .62)
    const beardLower = add(root, new RoundedBoxGeometry(.52, .68, .22, 2, .06), '#e2e8f0', 0, 2.98, .66)
    staticBodyMeshes.push(hoodDome, hoodBack, hoodTrim, beardUpper, beardLower)
  } else if (enchantress) {
    // Silver tiara circlet (银头饰) & flared dark-purple gown waist wrap
    const circlet = add(root, new TorusGeometry(.7, .055, 8, 22), '#e2e8f0', 0, 4.62, 0)
    circlet.rotation.x = Math.PI / 2
    const crest = add(root, new OctahedronGeometry(.14), '#a855f7', 0, 4.72, .68)
    crest.scale.set(.75, 1.25, .45)
    const skirt = add(root, new CylinderGeometry(.84, 1.02, .92, 18), '#3b0764', 0, 1.62, 0)
    skirt.scale.set(1.02, 1, .72)
    staticBodyMeshes.push(circlet, crest, skirt)
  } else if (grailKnight) {
    // Open-faced silver helmet (无面罩头盔) with gold rim band and cheek guards
    const dome = add(root, new SphereGeometry(.74, 18, 10, 0, Math.PI * 2, 0, Math.PI * .54), '#cbd5e1', 0, 4.46, -.02)
    dome.scale.set(1.02, .68, 1.05)
    const band = add(root, new CylinderGeometry(.75, .77, .12, 20), '#eab308', 0, 4.44, -.02)
    const neckGuard = add(root, new RoundedBoxGeometry(1.18, .64, .34, 2, .05), '#94a3b8', 0, 4.14, -.58)
    staticBodyMeshes.push(dome, band, neckGuard)
    for (const side of [-1, 1]) {
      staticBodyMeshes.push(add(root, new RoundedBoxGeometry(.16, .54, .36, 2, .04), '#94a3b8', side * .69, 4.12, .1))
    }
  } else if (lakeSpirit) {
    // Pale aqua translucent skirt hem (下摆半透明) & floating water droplets (周身浮起水滴粒子)
    const skirtMat = new MeshStandardMaterial({
      color: ghost ? '#22d3ee' : '#bae6fd',
      roughness: .2,
      metalness: .05,
      transparent: true,
      opacity: ghost ? .34 : .52,
      depthWrite: false,
    })
    const skirtHem = new Mesh(new CylinderGeometry(.76, 1.06, 1.56, 20, 1, true), skirtMat)
    skirtHem.name = 'skirt-hem'
    skirtHem.position.set(0, .86, 0)
    skirtHem.scale.set(1.02, 1, .76)
    root.add(skirtHem)

    const dropletMat = new MeshStandardMaterial({
      color: ghost ? '#22d3ee' : '#7dd3fc',
      roughness: .15,
      metalness: .1,
      transparent: true,
      opacity: ghost ? .38 : .74,
      depthWrite: false,
    })
    const droplets = new Group()
    droplets.name = 'water-droplets'
    for (const [dx, dy, dz, s] of [
      [-1.18, 2.2, .45, .14],
      [1.22, 2.75, -.32, .13],
      [-.95, 3.85, -.68, .12],
      [1.06, 4.15, .52, .14],
      [.32, 1.65, 1.08, .11],
      [-.48, 3.25, .96, .12],
    ] as const) {
      const drop = new Mesh(new OctahedronGeometry(s, 0), dropletMat)
      drop.position.set(dx, dy, dz)
      drop.scale.y = 1.35
      droplets.add(drop)
    }
    root.add(droplets)
  } else if (heavyKnight) {
    // Full plate closed-visor great helm (闭合面罩) + heavy shoulder pauldrons
    const helmMain = heavyBlack ? '#1f2937' : '#cbd5e1'
    const helmDark = heavyBlack ? '#111827' : '#64748b'
    const helmTrim = heavyBlack ? '#dc2626' : factionId === 'blue' ? '#1d4ed8' : '#eab308'
    staticBodyMeshes.push(
      add(root, new CylinderGeometry(.74, .78, 1.18, 20), helmMain, 0, 4.24, 0),
      add(root, new CylinderGeometry(.76, .76, .14, 20), helmDark, 0, 4.82, 0),
      add(root, new RoundedBoxGeometry(.82, .12, .16, 1, .02), '#0f172a', 0, 4.28, .72),
      add(root, new RoundedBoxGeometry(.14, .44, .18, 1, .02), helmDark, 0, 4.12, .74),
      add(root, new RoundedBoxGeometry(.22, .38, 1.12, 2, .04), helmTrim, 0, 4.98, -.06),
      add(root, new RoundedBoxGeometry(.52, .3, .92, 2, .05), helmMain, -.98, 3.56, 0),
      add(root, new RoundedBoxGeometry(.52, .3, .92, 2, .05), helmMain, .98, 3.56, 0),
    )
  } else if (wandererHero) {
    // Greek bronze chest medallion (pearl-gold 圆片), short beard & curved Great Bow slung on back (背弓)
    const chestDisc = add(root, new CylinderGeometry(.32, .32, .12, 16), '#e2b857', 0, 2.96, .52)
    chestDisc.rotation.x = Math.PI / 2
    const shortBeard = add(root, new RoundedBoxGeometry(.76, .34, .24, 2, .06), '#4a2e1b', 0, 3.68, .58)
    staticBodyMeshes.push(
      chestDisc,
      shortBeard,
      add(root, new RoundedBoxGeometry(.36, .18, .82, 2, .04), '#d4a24c', -.78, 3.52, 0),
      add(root, new RoundedBoxGeometry(.36, .18, .82, 2, .04), '#d4a24c', .78, 3.52, 0),
    )
    const backBow = new Group()
    backBow.name = 'back-bow'
    backBow.position.set(.12, 2.94, -.78)
    backBow.rotation.z = -.38
    const bowArc = add(backBow, new TorusGeometry(.88, .068, 8, 22, Math.PI), '#6e3c1e', 0, 0, 0)
    bowArc.rotation.z = -Math.PI / 2
    const bowString = add(backBow, new CylinderGeometry(.016, .016, 1.76, 6), '#e6d6b0', 0, 0, 0)
    const tipTop = add(backBow, new SphereGeometry(.09, 8, 6), '#e2b857', 0, .88, 0)
    const tipBot = add(backBow, new SphereGeometry(.09, 8, 6), '#e2b857', 0, -.88, 0)
    const quiver = add(backBow, new CylinderGeometry(.22, .18, 1.38, 10), '#7c3a21', .36, -.08, -.08)
    const quiverRim = add(backBow, new CylinderGeometry(.24, .24, .1, 10), '#e2b857', .36, .58, -.08)
    const bowParts = [bowArc, bowString, tipTop, tipBot, quiver, quiverRim]
    for (const bp of bowParts) bp.removeFromParent()
    backBow.add(mergeColoredMeshes(bowParts, ghost))
    root.add(backBow)
  } else if (wandererBeggar) {
    // Bald crown (秃顶) with thin white hair fringe at sides/nape, tattered cowl shoulders & long white 3-point beard (93069)
    const fringeBack = add(root, new RoundedBoxGeometry(1.16, .34, .34, 2, .06), '#e2e8f0', 0, 4.18, -.54)
    const fringeL = add(root, new RoundedBoxGeometry(.22, .32, .56, 2, .05), '#e2e8f0', -.64, 4.18, -.16)
    const fringeR = add(root, new RoundedBoxGeometry(.22, .32, .56, 2, .05), '#e2e8f0', .64, 4.18, -.16)
    const shawl = add(root, new RoundedBoxGeometry(2.04, .38, 1.18, 2, .08), '#5a4638', 0, 3.48, -.08)
    staticBodyMeshes.push(fringeBack, fringeL, fringeR, shawl)

    const beardGroup = new Group()
    beardGroup.name = 'beard'
    const beardParts: Mesh[] = [
      add(beardGroup, new RoundedBoxGeometry(.84, .56, .3, 2, .08), '#f1f5f9', 0, 3.5, .6),
      add(beardGroup, new ConeGeometry(.24, .58, 6), '#f1f5f9', 0, 2.96, .64),
      add(beardGroup, new ConeGeometry(.16, .42, 6), '#e2e8f0', -.24, 3.06, .62),
      add(beardGroup, new ConeGeometry(.16, .42, 6), '#e2e8f0', .24, 3.06, .62),
    ]
    for (const bp of beardParts.slice(1)) bp.rotation.x = Math.PI
    for (const bp of beardParts) bp.removeFromParent()
    beardGroup.add(mergeColoredMeshes(beardParts, ghost))
    root.add(beardGroup)
  } else if (shade) {
    // Translucent Underworld Shade: spectral trans-clear beard & floating trans-clear mist wisps (周身浮出 trans-clear 粒子)
    const spectralBeard = new Group()
    spectralBeard.name = 'beard'
    const sbParts: Mesh[] = [
      add(spectralBeard, new RoundedBoxGeometry(.72, .52, .26, 2, .08), '#f1f5f9', 0, 3.52, .6),
      add(spectralBeard, new RoundedBoxGeometry(.46, .52, .22, 2, .06), '#dbeafe', 0, 3.06, .63),
    ]
    for (const sp of sbParts) sp.removeFromParent()
    spectralBeard.add(mergeColoredMeshes(sbParts, ghost, true))
    root.add(spectralBeard)

    const wispMat = new MeshStandardMaterial({
      color: ghost ? '#22d3ee' : '#e2eef8',
      roughness: .12,
      metalness: .08,
      transparent: true,
      opacity: ghost ? .38 : .52,
      depthWrite: false,
    })
    const wisps = new Group()
    wisps.name = 'shade-wisps'
    for (const [wx, wy, wz, s] of [
      [-1.12, 2.1, .42, .14],
      [1.16, 2.75, -.38, .13],
      [-.88, 3.85, -.66, .12],
      [1.02, 4.18, .48, .14],
      [.34, 1.55, 1.04, .11],
      [-.46, 3.25, .94, .12],
    ] as const) {
      const wisp = new Mesh(new OctahedronGeometry(s, 0), wispMat)
      wisp.position.set(wx, wy, wz)
      wisp.scale.y = 1.4
      wisps.add(wisp)
    }
    root.add(wisps)
  } else if (gryffindorWizard && !costume) {
    // Crimson-gold striped Hogwarts house scarf wrapped around neck (红金条纹围巾)
    const scarfGroup = new Group()
    scarfGroup.name = 'scarf'
    const scarfParts: Mesh[] = [
      add(scarfGroup, new CylinderGeometry(.64, .74, .28, 16), '#b91c1c', 0, 3.54, .02),
      add(scarfGroup, new CylinderGeometry(.68, .72, .08, 16), '#eab308', 0, 3.56, .02),
      add(scarfGroup, new RoundedBoxGeometry(.34, .88, .14, 2, .03), '#b91c1c', .36, 3.04, .56),
      add(scarfGroup, new RoundedBoxGeometry(.36, .16, .16, 1, .02), '#eab308', .36, 3.18, .56),
      add(scarfGroup, new RoundedBoxGeometry(.36, .16, .16, 1, .02), '#eab308', .36, 2.76, .56),
    ]
    for (const sp of scarfParts) sp.removeFromParent()
    scarfGroup.add(mergeColoredMeshes(scarfParts, ghost))
    root.add(scarfGroup)
  } else if (archmage) {
    // Grand Archmage: long silver-white beard (白色长胡须) & purple-gold pointed wizard hat (紫金尖顶帽)
    const beardGroup = new Group()
    beardGroup.name = 'beard'
    const beardParts: Mesh[] = [
      add(beardGroup, new RoundedBoxGeometry(.84, .64, .3, 2, .08), '#f8fafc', 0, 3.48, .6),
      add(beardGroup, new RoundedBoxGeometry(.64, .86, .26, 2, .08), '#f1f5f9', 0, 2.86, .64),
      add(beardGroup, new RoundedBoxGeometry(.42, .48, .22, 2, .06), '#e2e8f0', 0, 2.28, .65),
      add(beardGroup, new CylinderGeometry(.24, .24, .1, 10), '#eab308', 0, 2.52, .66),
    ]
    for (const bp of beardParts) bp.removeFromParent()
    beardGroup.add(mergeColoredMeshes(beardParts, ghost))
    root.add(beardGroup)

    const hatGroup = new Group()
    hatGroup.name = 'wizard-hat'
    const hatCrown = add(hatGroup, new CylinderGeometry(.06, .7, .88, 20), '#581c87', -.08, 5.34, -.06)
    hatCrown.rotation.z = .2
    const hatParts: Mesh[] = [
      add(hatGroup, new CylinderGeometry(1.02, 1.1, .14, 24), '#4c1d95', 0, 4.82, .02),
      add(hatGroup, new CylinderGeometry(.69, .74, .16, 24), '#eab308', 0, 4.95, -.02),
      hatCrown,
      add(hatGroup, new OctahedronGeometry(.14), '#facc15', 0, 4.96, .7),
    ]
    for (const hp of hatParts) hp.removeFromParent()
    hatGroup.add(mergeColoredMeshes(hatParts, ghost))
    root.add(hatGroup)
  } else if (potionsMaster) {
    // High dark-slate Victorian collar framing neck (高领漆黑长袍)
    staticBodyMeshes.push(
      add(root, new CylinderGeometry(.64, .72, .32, 16), '#111827', 0, 3.56, -.06),
      add(root, new RoundedBoxGeometry(1.16, .34, .22, 2, .04), '#1e293b', 0, 3.68, -.52),
    )
  } else if (darkWizard) {
    // Double-cylinder purple wrapped turban (紫色缠头巾·双层圆柱)
    const turbanGroup = new Group()
    turbanGroup.name = 'turban'
    const turbanParts: Mesh[] = [
      add(turbanGroup, new CylinderGeometry(.8, .76, .48, 20), '#581c87', 0, 4.64, 0),
      add(turbanGroup, new CylinderGeometry(.7, .78, .42, 20), '#6b21a8', 0, 5.04, -.02),
      add(turbanGroup, new TorusGeometry(.76, .09, 8, 22), '#4c1d95', 0, 4.78, 0),
      add(turbanGroup, new OctahedronGeometry(.16), '#a855f7', 0, 4.78, .78),
    ]
    turbanParts[2].rotation.x = Math.PI / 2
    for (const tp of turbanParts) tp.removeFromParent()
    turbanGroup.add(mergeColoredMeshes(turbanParts, ghost))
    root.add(turbanGroup)
  }
  if (engineer) {
    // Siege engineer leather aviator cap, side earflaps, goggle strap & twin brass goggles
    const dome = add(root, new SphereGeometry(.72, 18, 10, 0, Math.PI * 2, 0, Math.PI * .58), '#6b4226', 0, 4.46, -.02)
    dome.scale.set(1.03, .62, 1.04)
    const strap = add(root, new CylinderGeometry(.775, .785, .14, 20), '#3b2416', 0, 4.5, -.02)
    const neckGuard = add(root, new RoundedBoxGeometry(.92, .42, .22, 2, .05), '#52311b', 0, 4.2, -.64)
    staticBodyMeshes.push(dome, strap, neckGuard)
    for (const side of [-1, 1]) {
      const earflap = add(root, new RoundedBoxGeometry(.16, .52, .38, 2, .04), '#52311b', side * .72, 4.18, -.08)
      const rivet = add(root, new CylinderGeometry(.05, .05, .05, 8), '#d4a24c', side * .8, 4.3, -.06)
      rivet.rotation.z = Math.PI / 2
      const rim = add(root, new CylinderGeometry(.24, .24, .18, 16), '#d4a24c', side * .28, 4.54, .67)
      rim.rotation.x = Math.PI / 2
      const lens = add(root, new CylinderGeometry(.17, .17, .2, 14), '#7dd3fc', side * .28, 4.54, .69)
      lens.rotation.x = Math.PI / 2
      staticBodyMeshes.push(earflap, rivet, rim, lens)
    }
    staticBodyMeshes.push(add(root, new RoundedBoxGeometry(.22, .08, .12, 1, .02), '#d4a24c', 0, 4.54, .68))
  }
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
  if (!engineer && !rakeWarrior && !disguiseVillager) {
    const capeGeometry = moulds.get('50231c01')!
    capeGeometry.computeBoundingBox()
    const capeSize = capeGeometry.boundingBox!.getSize(new Vector3())
    const cape = native(root, '50231c01', capeColor, 0, 2.2, -.48)
    const shortCape = archer || monkeyKing || wandererHero || costume?.id === 'earth-god' || costume?.id === 'ginger-student'
    cape.scale.set((shortCape ? 1.98 : 2.45) / capeSize.x, (shortCape ? 1.88 : 2.55) / capeSize.y, 1)
    staticBodyMeshes.push(cape)
  }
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
    const hand = native(arm, '3820', handColor, 0, 0, 0)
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
    if (side === 'right' && !engineer) {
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
      } else if (monkeyKing) {
        // Ruyi Jingu Bang (金箍棒): red-iron shaft with gleaming pearl-gold ferrules at both ends
        weaponParts.push(
          add(weapon, new CylinderGeometry(.082, .082, 3.3, 10), '#991b1b', 0, .28, 0),
          add(weapon, new CylinderGeometry(.104, .104, .46, 12), '#eab308', 0, 1.82, 0),
          add(weapon, new CylinderGeometry(.104, .104, .46, 12), '#eab308', 0, -1.26, 0),
          add(weapon, new CylinderGeometry(.115, .115, .09, 12), '#facc15', 0, 1.56, 0),
          add(weapon, new CylinderGeometry(.115, .115, .09, 12), '#facc15', 0, -1.0, 0),
        )
      } else if (rakeWarrior) {
        // Nine-Toothed Rake (九齿钉耙): wooden shaft, gold collar, iron crossbar & curved steel prongs
        weaponParts.push(
          add(weapon, new CylinderGeometry(.072, .076, 3.25, 8), '#5c3a23', 0, .26, 0),
          add(weapon, new CylinderGeometry(.14, .12, .18, 10), '#d6ae66', 0, 1.84, 0),
          add(weapon, new RoundedBoxGeometry(.96, .16, .18, 2, .03), '#475569', 0, 1.96, .04),
        )
        for (let tooth = -4; tooth <= 4; tooth += 1) {
          const prong = add(weapon, new RoundedBoxGeometry(.055, .32, .1, 1, .015), '#cbd5e1', tooth * .108, 1.96, .22)
          prong.rotation.x = .38
          weaponParts.push(prong)
        }
      } else if (disguiseVillager) {
        // Rustic wooden walking cane (拐杖)
        weaponParts.push(
          add(weapon, new CylinderGeometry(.065, .055, 2.55, 8), '#784b2a', 0, -.04, 0),
          add(weapon, new TorusGeometry(.18, .055, 6, 12, Math.PI), '#784b2a', 0, 1.24, .18),
        )
      } else if (boneDemon) {
        // Pale bone-shard staff (骨刺法杖)
        const shard = add(weapon, new OctahedronGeometry(.24), '#a5f3fc', 0, 1.98, 0)
        shard.scale.set(.75, 1.55, .75)
        weaponParts.push(
          add(weapon, new CylinderGeometry(.065, .08, 2.95, 8), '#e2e8f0', 0, .2, 0),
          add(weapon, new RoundedBoxGeometry(.36, .14, .16, 1, .03), '#cbd5e1', 0, 1.62, 0),
          shard,
        )
      } else if (fanPrincess) {
        // Qingfeng Jade-Steel Sword (青锋剑)
        weaponParts.push(
          add(weapon, new BoxGeometry(.13, 1.52, .07), '#99f6e4', 0, 1.1, 0),
          add(weapon, new BoxGeometry(.52, .1, .16), '#eab308', 0, .34, 0),
          add(weapon, new CylinderGeometry(.085, .085, .54, 8), '#115e59', 0, 0, 0),
        )
      } else if (crownedKnight || grailKnight) {
        // Royal / Grail Knight gleaming longsword
        weaponParts.push(
          add(weapon, new BoxGeometry(.15, 1.56, .08), '#f1f5f9', 0, 1.12, 0),
          add(weapon, new BoxGeometry(.62, .12, .18), '#eab308', 0, .34, 0),
          add(weapon, new CylinderGeometry(.09, .09, .54, 8), crownedKnight ? '#1e3a8a' : '#b91c1c', 0, 0, 0),
          add(weapon, new SphereGeometry(.13, 8, 6), '#facc15', 0, -.32, 0),
        )
      } else if (courtWizard) {
        // Merlin's gnarled natural wooden staff (手持木杖)
        const forkL = add(weapon, new CylinderGeometry(.05, .065, .44, 6), '#6b4423', -.12, 1.78, 0)
        forkL.rotation.z = .36
        const forkR = add(weapon, new CylinderGeometry(.05, .065, .44, 6), '#6b4423', .12, 1.78, 0)
        forkR.rotation.z = -.36
        weaponParts.push(
          add(weapon, new CylinderGeometry(.072, .088, 3.05, 8), '#6b4423', 0, .22, 0),
          forkL,
          forkR,
          add(weapon, new SphereGeometry(.14, 8, 6), '#d97706', 0, 1.72, 0),
        )
      } else if (enchantress) {
        // Floating purple arcane orb hovering above right palm (掌心悬一团紫光)
        const halo = add(weapon, new TorusGeometry(.26, .035, 8, 16), '#c084fc', 0, .42, .1)
        halo.rotation.x = Math.PI / 3
        weaponParts.push(
          add(weapon, new OctahedronGeometry(.22, 1), '#9333ea', 0, .42, .1),
          add(weapon, new SphereGeometry(.11, 8, 6), '#f3e8ff', 0, .42, .1),
          halo,
        )
      } else if (lakeSpirit) {
        // Slender crystal-water staff
        weaponParts.push(
          add(weapon, new CylinderGeometry(.06, .07, 2.95, 8), '#bae6fd', 0, .2, 0),
          add(weapon, new SphereGeometry(.24, 10, 8), '#38bdf8', 0, 1.78, 0),
          add(weapon, new TorusGeometry(.3, .038, 8, 16), '#e0f2fe', 0, 1.78, 0),
        )
      } else if (heavyKnight) {
        // Heavy plate knight broadsword
        weaponParts.push(
          add(weapon, new BoxGeometry(.19, 1.48, .1), '#e2e8f0', 0, 1.08, 0),
          add(weapon, new BoxGeometry(.64, .14, .2), heavyBlack ? '#334155' : '#64748b', 0, .34, 0),
          add(weapon, new CylinderGeometry(.1, .1, .56, 8), '#1e293b', 0, 0, 0),
          add(weapon, new SphereGeometry(.13, 8, 6), '#eab308', 0, -.32, 0),
        )
      } else if (wandererHero) {
        // Bronze Greek xiphos short sword (paired with Great Bow slung across back)
        weaponParts.push(
          add(weapon, new BoxGeometry(.16, 1.38, .08), '#d4a24c', 0, 1.02, 0),
          add(weapon, new BoxGeometry(.52, .12, .18), '#b58342', 0, .34, 0),
          add(weapon, new CylinderGeometry(.088, .088, .54, 8), '#5c3a23', 0, 0, 0),
          add(weapon, new SphereGeometry(.12, 8, 6), '#e2b857', 0, -.3, 0),
        )
      } else if (wandererBeggar) {
        // Crooked wooden beggar's walking cane (36752a lego-70)
        weaponParts.push(
          add(weapon, new CylinderGeometry(.068, .058, 2.65, 8), '#6b4423', 0, .02, 0),
          add(weapon, new TorusGeometry(.19, .058, 6, 12, Math.PI), '#6b4423', 0, 1.34, .19),
        )
      } else if (shade) {
        // Translucent spectral prophet's staff (手杖, trans-clear)
        weaponParts.push(
          add(weapon, new CylinderGeometry(.062, .062, 2.95, 8), '#e2eef8', 0, .18, 0),
          add(weapon, new SphereGeometry(.18, 10, 8), '#bae6fd', 0, 1.72, 0),
        )
      } else if (gryffindorWizard || scholarWitch || potionsMaster || darkWizard) {
        // Tapered wooden wizard wand (魔杖) with tailored core color
        const wandWood = darkWizard ? '#7f1d1d' : potionsMaster ? '#18181b' : scholarWitch ? '#854d0e' : '#6b4226'
        const tipGlow = gryffindorWizard ? '#ef4444' : scholarWitch ? '#38bdf8' : potionsMaster ? '#10b981' : '#a855f7'
        weaponParts.push(
          add(weapon, new CylinderGeometry(.042, .072, 1.48, 8), wandWood, 0, .62, 0),
          add(weapon, new CylinderGeometry(.088, .088, .38, 8), '#3f2614', 0, -.04, 0),
          add(weapon, new SphereGeometry(.075, 8, 6), tipGlow, 0, 1.38, 0),
        )
      } else if (archmage) {
        // Grand Archmage long staff crowned with golden phoenix crystal core (长杖顶嵌金色晶核)
        const ring = add(weapon, new TorusGeometry(.3, .055, 8, 18), '#eab308', 0, 1.98, 0)
        const core = add(weapon, new OctahedronGeometry(.24), '#facc15', 0, 1.98, 0)
        core.scale.y = 1.45
        weaponParts.push(
          add(weapon, new CylinderGeometry(.074, .098, 3.15, 10), '#5c3a23', 0, .24, 0),
          add(weapon, new CylinderGeometry(.15, .12, .34, 10), '#eab308', 0, 1.64, 0),
          ring,
          core,
        )
      } else if (skeleton) {
        // Curved dark-iron undead scimitar
        weaponParts.push(
          add(weapon, new BoxGeometry(.18, 1.25, .09), '#94a3b8', .06, .98, 0),
          add(weapon, new BoxGeometry(.24, .34, .09), '#cbd5e1', .14, 1.56, 0),
          add(weapon, new BoxGeometry(.48, .12, .18), '#475569', 0, .34, 0),
          add(weapon, new CylinderGeometry(.095, .095, .54, 8), '#334155', 0, 0, 0),
        )
      } else {
        weaponParts.push(
          add(weapon, new BoxGeometry(.16, 1.35, .1), '#c9d1d6', 0, 1.02, 0),
          add(weapon, new BoxGeometry(.58, .12, .2), '#b9a06a', 0, .34, 0),
          add(weapon, new CylinderGeometry(.10, .10, .58, 8), '#493628', 0, 0, 0),
        )
      }
      for (const wp of weaponParts) wp.removeFromParent()
      weapon.add(mergeColoredMeshes(weaponParts, ghost, isTranslucentActor))
      grip.add(weapon)
    } else if (side === 'left' && disguiseVillager) {
      // Woven bamboo basket (竹篮) carried in left hand
      const basket = new Group()
      basket.name = 'basket'
      const basketParts: Mesh[] = [
        add(basket, new CylinderGeometry(.34, .26, .42, 12), '#c49a5c', 0, -.36, .08),
        add(basket, new TorusGeometry(.3, .038, 6, 14, Math.PI), '#9a7138', 0, -.14, .08),
        add(basket, new SphereGeometry(.11, 8, 6), '#fca5a5', -.1, -.12, .08),
        add(basket, new SphereGeometry(.11, 8, 6), '#fef3c7', .1, -.12, .08),
      ]
      for (const bp of basketParts) bp.removeFromParent()
      basket.add(mergeColoredMeshes(basketParts, ghost))
      grip.add(basket)
    } else if (side === 'left' && fanPrincess) {
      // Twin Qingfeng Sword in left hand (双手持青锋剑)
      const offSword = new Group()
      offSword.name = 'offhand-weapon'
      const swordParts: Mesh[] = [
        add(offSword, new BoxGeometry(.13, 1.48, .07), '#99f6e4', 0, 1.08, 0),
        add(offSword, new BoxGeometry(.48, .1, .16), '#eab308', 0, .34, 0),
        add(offSword, new CylinderGeometry(.085, .085, .54, 8), '#115e59', 0, 0, 0),
      ]
      for (const sp of swordParts) sp.removeFromParent()
      offSword.add(mergeColoredMeshes(swordParts, ghost))
      grip.add(offSword)
    } else if (side === 'left' && heavyKnight) {
      // Heavy Knight large rectangular tower shield (大方盾)
      const shieldGroup = new Group()
      shieldGroup.name = 'shield'
      const shieldMain = heavyBlack ? '#1f2937' : '#cbd5e1'
      const shieldRim = heavyBlack ? '#475569' : '#64748b'
      const shieldTrim = heavyBlack ? '#dc2626' : factionId === 'blue' ? '#1d4ed8' : '#eab308'
      const shieldParts: Mesh[] = [
        add(shieldGroup, new CylinderGeometry(.085, .085, .56, 8), '#493628', 0, 0, 0),
        add(shieldGroup, new RoundedBoxGeometry(1.14, 1.88, .14, 2, .03), shieldMain, 0, .14, .28),
        add(shieldGroup, new RoundedBoxGeometry(1.22, .16, .16, 1, .02), shieldRim, 0, 1.04, .28),
        add(shieldGroup, new RoundedBoxGeometry(1.22, .16, .16, 1, .02), shieldRim, 0, -.76, .28),
        add(shieldGroup, new RoundedBoxGeometry(.22, 1.62, .16, 1, .02), shieldTrim, 0, .14, .3),
        add(shieldGroup, new RoundedBoxGeometry(.96, .2, .16, 1, .02), shieldTrim, 0, .38, .3),
      ]
      for (const sp of shieldParts) sp.removeFromParent()
      shieldGroup.add(mergeColoredMeshes(shieldParts, ghost))
      grip.add(shieldGroup)
    } else if (side === 'left' && scholarWitch) {
      // Leather-bound magic spellbook carried in left hand (左手魔法书)
      const book = new Group()
      book.name = 'spellbook'
      const bookParts: Mesh[] = [
        add(book, new RoundedBoxGeometry(.48, .66, .18, 2, .03), '#7c2d12', 0, .14, .12),
        add(book, new RoundedBoxGeometry(.42, .58, .12, 1, .02), '#fef3c7', .04, .14, .12),
        add(book, new RoundedBoxGeometry(.1, .68, .2, 1, .02), '#eab308', -.2, .14, .12),
      ]
      for (const bp of bookParts) bp.removeFromParent()
      book.add(mergeColoredMeshes(bookParts, ghost))
      grip.add(book)
    } else if (side === 'left' && potionsMaster) {
      // Emerald glowing potion flask carried in left hand (翠绿药瓶)
      const flask = new Group()
      flask.name = 'potion-flask'
      const flaskParts: Mesh[] = [
        add(flask, new SphereGeometry(.22, 10, 8), '#10b981', 0, .06, .08),
        add(flask, new CylinderGeometry(.09, .11, .28, 10), '#a7f3d0', 0, .3, .08),
        add(flask, new CylinderGeometry(.11, .1, .09, 8), '#784b2a', 0, .46, .08),
      ]
      for (const fp of flaskParts) fp.removeFromParent()
      flask.add(mergeColoredMeshes(flaskParts, ghost))
      grip.add(flask)
    } else if (!archer && !priest && !mage && !pikeman && !engineer && !monkeyKing && !rakeWarrior && !boneDemon && !disguiseVillager && !fanPrincess && !crownedKnight && !courtWizard && !enchantress && !grailKnight && !lakeSpirit && !heavyKnight && !wandererHero && !wandererBeggar && !shade && !gryffindorWizard && !scholarWitch && !archmage && !potionsMaster && !darkWizard) {
      const shieldGroup = new Group()
      shieldGroup.name = 'shield'
      // A rear handle runs through the claw; two mounts attach it to the shield.
      add(shieldGroup, new CylinderGeometry(.085, .085, .56, 8), '#493628', 0, 0, 0)
      for (const y of [-.23, .23]) add(shieldGroup, new BoxGeometry(.14, .12, .23), '#755434', 0, y, .13)
      const shield = add(shieldGroup, new CylinderGeometry(skeleton ? .54 : .64, skeleton ? .54 : .64, .14, 32), skeleton ? '#475569' : '#b49657', 0, .12, .28)
      shield.rotation.x = Math.PI / 2
      if (!ghost && !skeleton) {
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
  root.add(mergeColoredMeshes(staticBodyMeshes, ghost, isTranslucentActor))
  templates.set(key, root)
  return finish(root)
}
