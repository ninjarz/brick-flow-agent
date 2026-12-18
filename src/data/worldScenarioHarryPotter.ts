/**
 * Deterministic LEGO Hogwarts world map builder & scenario areas for
 * "Harry Potter and the Philosopher's Stone" (`docs/scenarios/harry_potter_philosophers_stone_design_zh.md` v3.2).
 *
 * Stage 2 (Map & Structural Foundations):
 * - 8 iconic Hogwarts complexes + 1 enclosed Trapdoor Shaft + 3 mechanism gates (~1,500-2,400 bricks)
 * - 100% official LEGO catalog parts & verified colors (`validateBuildPlanBasics` === [])
 * - 100% stud-supported, zero-floating, zero-collision construction (`getBlockingBuildPlanIssues(validateBuildPlan)` === [])
 * - Strict sequential gating: Forbidden Gate -> Trapdoor Seal -> Flame Barrier -> Mirror Chamber
 */
import { normalizeHorizontalStud, normalizeQuarterTurns, normalizeYStud } from '../lib/brickUnits'
import type { Locale } from '../types/locale'
import { createEmptyWorldState, createWorldEntity } from '../lib/worldEntity'
import { createWorldObstacleIndex } from '../lib/worldObstacleIndex'
import {
  defeated,
  downed,
  enters,
  hasClue,
  healthBelow,
  healthRatio,
  hide,
  leaves,
  passedAtLeast,
  scenarioGraph,
  setFaction,
  show,
  story,
  talkTo,
} from '../lib/worldScenarioGraphBuilder'
import type { BrickColor, BrickStructure, BuildPlan, BuildStep, PlacedBrick } from '../types/bricks'
import type {
  WorldEntity,
  WorldRelationship,
  WorldScenarioAction,
  WorldScenarioArea,
  WorldScenarioRuntime,
  WorldState,
  WorldTeleportAnimation,
} from '../types/world'
import type { WorldScenarioAsset } from '../types/worldScenario'
import { worldEntityDefinitionById } from './worldEntityDefinitions'
import { openQuidditchSouthExit } from './hogwartsQuidditchExit'
import { buildPotionsAnnex } from './hogwartsPotionsAnnex'

const BRICK_H = 1.2
const PLATE_H = 0.4

export const HP_MAP_BOUNDS = {
  minX: -44,
  maxX: 56,
  minZ: -38,
  maxZ: 38,
} as const

export type HarryPotterTopLevelStructureId =
  | 'struct-great-hall'
  | 'struct-library-tower'
  | 'struct-potions-dungeon'
  | 'struct-quidditch-pitch'
  | 'struct-hagrid-hut'
  | 'struct-forbidden-corridor'
  | 'struct-trapdoor-shaft'
  | 'struct-wizard-chess'
  | 'struct-mirror-chamber'
  | 'struct-flame-barrier'

export type HarryPotterEmbeddedMechanismId =
  | 'struct-forbidden-gate'
  | 'struct-trapdoor-seal'

export type HarryPotterStructureId =
  | HarryPotterTopLevelStructureId
  | HarryPotterEmbeddedMechanismId

export type HarryPotterStructureSpec = {
  id: HarryPotterStructureId
  nameZh: string
  nameEn: string
  descriptionZh: string
  descriptionEn: string
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
  parentId?: HarryPotterTopLevelStructureId
  mechanism?: boolean
  enclosed?: boolean
}

export const HP_STRUCTURE_SPECS: readonly HarryPotterStructureSpec[] = [
  {
    id: 'struct-great-hall',
    nameZh: '霍格沃茨大礼堂',
    nameEn: 'The Great Hall',
    descriptionZh: '灰瓦尖顶下，四学院彩窗与长桌一一相映。四面拱门各宽四格，俯视入内时只掀开主殿屋盖。',
    descriptionEn: 'A steep slate roof above four House windows, tables and a northern dais. Four 4-stud archways lead inside; only the central roof lifts in overhead play.',
    bounds: { minX: -11, maxX: 11, minZ: -9, maxZ: 9 },
  },
  {
    id: 'struct-library-tower',
    nameZh: '图书馆与塔楼',
    nameEn: 'Library & North-West Tower',
    descriptionZh: '琥珀灯楼标出西北角。由南门或东门入内，深木书架的藏书围着亮着灯的阅览台。',
    descriptionEn: 'An amber lantern crowns the northwest tower. Enter from the south or east to reach open bookcases and a lamplit reading desk.',
    bounds: { minX: -36, maxX: -20, minZ: -29, maxZ: -15 },
  },
  {
    id: 'struct-potions-dungeon',
    nameZh: '魔药地下教室',
    nameEn: 'Potions Dungeon',
    descriptionZh: '东门通礼堂，南门通海格小屋。穿过主教室西拱门，是斜瓦与烟囱下的低矮备料间。',
    descriptionEn: 'An east door leads to the Great Hall and a south door to Hagrid’s yard. The west arch opens into a slate-roofed preparation wing.',
    bounds: { minX: -44, maxX: -25, minZ: -12, maxZ: 7 },
  },
  {
    id: 'struct-quidditch-pitch',
    nameZh: '魁地奇球场',
    nameEn: 'Quidditch Pitch',
    descriptionZh: '开阔绿茵球场，东西两端立有三座高低错落的金色球门环，南北两侧设四学院双层斜坡看台。',
    descriptionEn: 'Lush green pitch flanked by four-House terraced stands and three staggered golden goal hoops at each end.',
    bounds: { minX: -11, maxX: 15, minZ: 18, maxZ: 34 },
  },
  {
    id: 'struct-hagrid-hut',
    nameZh: '海格小屋与禁林边缘',
    nameEn: 'Hagrid’s Hut & Forbidden Forest Edge',
    descriptionZh: '石木小屋紧挨篱笆南瓜畦，穿过西侧石板顶的收获棚，便是禁林空地。',
    descriptionEn: 'A stone cottage and fenced pumpkin patch. Follow the slate-roofed harvest walk west to the forest clearing.',
    bounds: { minX: -38, maxX: -18, minZ: 16, maxZ: 32 },
  },
  {
    id: 'struct-forbidden-corridor',
    nameZh: '四楼禁区走廊',
    nameEn: 'Third-Floor Forbidden Corridor',
    descriptionZh: '四面封闭的灰石长廊，西端由禁区铁门封锁、东半厅盘踞三头犬路威，南墙嵌有通往地下闯关的活板门。',
    descriptionEn: 'Enclosed stone corridor guarded by Fluffy, accessible solely through the western Forbidden Gate and exiting south via the Trapdoor.',
    bounds: { minX: 11, maxX: 29, minZ: -28, maxZ: -16 },
    enclosed: true,
  },
  {
    id: 'struct-forbidden-gate',
    nameZh: '禁区西门封印',
    nameEn: 'Forbidden Corridor Gate',
    descriptionZh: '封死四楼禁区走廊唯一西口的重型石铁门，完成斯内普对质后开启隐藏。',
    descriptionEn: 'Heavy sealed gate barring the sole western entry to the Forbidden Corridor until opened by the main quest.',
    bounds: { minX: 11, maxX: 13, minZ: -24, maxZ: -20 },
    parentId: 'struct-forbidden-corridor',
    mechanism: true,
  },
  {
    id: 'struct-trapdoor-seal',
    nameZh: '活板门封板',
    nameEn: 'Trapdoor Seal',
    descriptionZh: '嵌于四楼禁区走廊南墙的厚重木铁活板门，安抚或击败路威后开启隐藏。',
    descriptionEn: 'Reinforced timber-and-iron trapdoor sealing the descent from the Forbidden Corridor until Fluffy is passed.',
    bounds: { minX: 22, maxX: 26, minZ: -18, maxZ: -16 },
    parentId: 'struct-forbidden-corridor',
    mechanism: true,
  },
  {
    id: 'struct-trapdoor-shaft',
    nameZh: '活板门竖井',
    nameEn: 'Trapdoor Descent Shaft',
    descriptionZh: '两侧封闭石壁与顶肋拱护的下行通道，北接禁区活板门，南直通巫师棋盘大厅北口。',
    descriptionEn: 'Enclosed stone descent passage linking the Forbidden Corridor trapdoor south into the Wizard’s Chess Hall.',
    bounds: { minX: 22, maxX: 26, minZ: -16, maxZ: -8 },
  },
  {
    id: 'struct-wizard-chess',
    nameZh: '巫师棋盘大厅',
    nameEn: 'Wizard’s Chess Hall',
    descriptionZh: '外圈两格厚高墙环绕的封闭大厅，内部铺满完整 8×8 黑白棋盘（64 块），仅北连竖井、东接火焰门槛。',
    descriptionEn: 'Enclosed chamber housing a full 8x8 black-and-white chessboard, entered solely from the northern shaft and exiting east to the Flame Barrier.',
    bounds: { minX: 14, maxX: 34, minZ: -8, maxZ: 12 },
    enclosed: true,
  },
  {
    id: 'struct-flame-barrier',
    nameZh: '魔法火焰门槛',
    nameEn: 'Magical Flame Barrier',
    descriptionZh: '横亘于棋盘大厅与魔镜圣殿之间的紫黑魔法火墙；解开逻辑魔药谜题或冲关后熄灭隐藏。',
    descriptionEn: 'Wall of purple-and-black magical fire sealing the passage between the Chess Hall and the Mirror Chamber.',
    bounds: { minX: 34, maxX: 38, minZ: 0, maxZ: 4 },
    mechanism: true,
  },
  {
    id: 'struct-mirror-chamber',
    nameZh: '厄里斯魔镜圣殿',
    nameEn: 'Chamber of the Mirror of Erised',
    descriptionZh: '封闭的终章圣殿，东端高台矗立镀金尖拱厄里斯魔镜，唯一西口经魔法火焰门槛连通棋盘大厅。',
    descriptionEn: 'Sealed final sanctuary housing the gilded Mirror of Erised on its eastern dais, reachable solely through the Flame Barrier.',
    bounds: { minX: 38, maxX: 54, minZ: -6, maxZ: 10 },
    enclosed: true,
  },
] as const

export const HP_WAYPOINTS = {
  greatHallSpawn: { x: 0, y: 0, z: 2 },
  greatHallReturn: { x: 0, y: 0, z: 3 },
  greatHallDais: { x: 0, y: 0, z: -6 },
  mcgonagallDais: { x: -4, y: 0, z: -6 },
  hermioneSavedHall: { x: -4, y: 0, z: 4 },
  libraryCenter: { x: -26, y: 0, z: -20 },
  potionsCenter: { x: -31, y: 0, z: 0 },
  quidditchCenter: { x: 2, y: 0, z: 24 },
  quidditchStands: { x: -6, y: PLATE_H, z: 29 },
  hagridYard: { x: -25, y: 0, z: 22 },
  hagridRetreat: { x: -25, y: 0, z: 20 },
  norbertPatch: { x: -33, y: 0, z: 26 },
  forestClearing: { x: -36, y: 0, z: 30 },
  trollCorridor: { x: -16, y: 0, z: -12 },
  hermioneTrapped: { x: -17, y: 0, z: -14 },
  mcgonagallRescue: { x: -15, y: 0, z: -10 },
  corridorWest: { x: 14, y: 0, z: -22 },
  fluffyLair: { x: 24, y: 0, z: -22 },
  chessEntry: { x: 24, y: 0, z: -6 },
  chessCenter: { x: 24, y: 0, z: 2 },
  flameFront: { x: 32, y: 0, z: 2 },
  mirrorCenter: { x: 46, y: 0, z: 2 },
  mirrorAltar: { x: 49, y: 0, z: 2 },
  dumbledoreRescue: { x: 42, y: 0, z: 2 },
  snapeRescue: { x: 42, y: 0, z: 6 },
} as const

export const buildHarryPotterAreas = (locale: Locale = 'zh-CN'): WorldScenarioArea[] => {
  const zh = locale === 'zh-CN'
  return [
    { id: 'hp-area-library', name: zh ? '霍格沃茨图书馆' : 'Hogwarts Library', shape: { kind: 'structure', structureId: 'struct-library-tower' } },
    // Guide distant players to the north path. Those already in the outer
    // court or guard room can play directly to Fluffy. Simply walking through
    // the west corridor (including on an attack order) must not play music.
    { id: 'hp-area-forbidden-forecourt', name: zh ? '禁区西门外庭石径' : 'West Gate Courtyard Walk',
      shape: { kind: 'box', minX: -2, maxX: 28, minZ: -27, maxZ: -16 },
      waypointOffset: { x: -13, z: 0.5 }, waypointY: PLATE_H },
    { id: 'hp-area-corridor-west', name: zh ? '禁区走廊西段' : 'West Forbidden Corridor', shape: { kind: 'box', minX: 12, maxX: 16, minZ: -27, maxZ: -17 } },
    // Place the story button on the walkable plates, not inside them.
    { id: 'hp-area-chess-entry', waypointY: PLATE_H, name: zh ? '棋盘大厅北门' : 'Wizard’s Chess Entry', shape: { kind: 'box', minX: 22, maxX: 26, minZ: -8, maxZ: -5 } },
    { id: 'hp-area-flame-front', waypointY: PLATE_H, name: zh ? '火焰门槛前' : 'Before the Flame Barrier', shape: { kind: 'box', minX: 31, maxX: 34, minZ: -1, maxZ: 5 } },
    { id: 'hp-area-mirror-chamber', name: zh ? '厄里斯魔镜圣殿' : 'Mirror of Erised Chamber', shape: { kind: 'structure', structureId: 'struct-mirror-chamber' } },
    {
      id: 'hp-area-quidditch-stands',
      name: zh ? '西南蓝棚看台前排' : 'Southwest Blue Stand, Front Row',
      waypointY: HP_WAYPOINTS.quidditchStands.y,
      shape: { kind: 'circle', x: HP_WAYPOINTS.quidditchStands.x, z: HP_WAYPOINTS.quidditchStands.z, radius: 1.5 },
    },
    { id: 'hp-area-hagrid-hut', waypointY: PLATE_H, name: zh ? '海格小屋庭院' : 'Hagrid’s Hut Yard', shape: { kind: 'box', minX: -30, maxX: -18, minZ: 16, maxZ: 26 } },
  ]
}

// ---------------------------------------------------------------------------
// Deterministic brick placement helpers (100% integer-stud aligned, zero overlap)

type BrickSink = {
  bricks: PlacedBrick[]
  place: (brickId: string, color: BrickColor, x: number, y: number, z: number, rot?: number) => PlacedBrick
  wallX1: (x0: number, x1: number, z: number, y0: number, layers: number, color: BrickColor, altColor?: BrickColor) => void
  wallZ1: (x: number, z0: number, z1: number, y0: number, layers: number, color: BrickColor, altColor?: BrickColor) => void
  wallX2: (x0: number, x1: number, z: number, y0: number, layers: number, color: BrickColor, altColor?: BrickColor) => void
  wallZ2: (x: number, z0: number, z1: number, y0: number, layers: number, color: BrickColor, altColor?: BrickColor) => void
  plateRect: (x0: number, x1: number, z0: number, z1: number, y: number, color: BrickColor) => void
}

const createBrickSink = (key: string): BrickSink => {
  const bricks: PlacedBrick[] = []
  let seq = 1

  const place: BrickSink['place'] = (brickId, color, x, y, z, rot = 0) => {
    const piece: PlacedBrick = {
      id: `hp-${key}-${seq++}`,
      brickId,
      color,
      pose: {
        xStud: normalizeHorizontalStud(x),
        yStud: normalizeYStud(y),
        zStud: normalizeHorizontalStud(z),
        rotationQuarterTurns: normalizeQuarterTurns(rot),
        verticalQuarterTurns: 0,
      },
    }
    bricks.push(piece)
    return piece
  }

  const pickColor = (color: BrickColor, altColor: BrickColor | undefined, layer: number, pos: number): BrickColor => {
    if (!altColor) return color
    return layer === 0 || (Math.abs(pos) + layer) % 3 === 0 ? altColor : color
  }

  /** 1-stud-thick wall along X covering exact [x0, x1) x [z, z+1). */
  const wallX1: BrickSink['wallX1'] = (x0, x1, z, y0, layers, color, altColor) => {
    for (let layer = 0; layer < layers; layer += 1) {
      const y = normalizeYStud(y0 + layer * BRICK_H)
      let x = x0
      if (layer % 2 === 1 && x1 - x >= 3) {
        place('brick-1x2', pickColor(color, altColor, layer, x), x, y, z, 0)
        x += 2
      }
      while (x < x1) {
        const rem = x1 - x
        const c = pickColor(color, altColor, layer, x)
        if (rem >= 4) { place('brick-1x4', c, x, y, z, 0); x += 4 }
        else if (rem >= 2) { place('brick-1x2', c, x, y, z, 0); x += 2 }
        else { place('brick-1x1', c, x, y, z, 0); x += 1 }
      }
    }
  }

  /** 1-stud-thick wall along Z covering exact [x, x+1) x [z0, z1). */
  const wallZ1: BrickSink['wallZ1'] = (x, z0, z1, y0, layers, color, altColor) => {
    for (let layer = 0; layer < layers; layer += 1) {
      const y = normalizeYStud(y0 + layer * BRICK_H)
      let z = z0
      if (layer % 2 === 1 && z1 - z >= 3) {
        place('brick-1x2', pickColor(color, altColor, layer, z), x, y, z, 1)
        z += 2
      }
      while (z < z1) {
        const rem = z1 - z
        const c = pickColor(color, altColor, layer, z)
        if (rem >= 4) { place('brick-1x4', c, x, y, z, 1); z += 4 }
        else if (rem >= 2) { place('brick-1x2', c, x, y, z, 1); z += 2 }
        else { place('brick-1x1', c, x, y, z, 1); z += 1 }
      }
    }
  }

  /** 2-stud-thick running-bond wall along X covering ANY integer span [x0, x1) x [z, z+2). */
  const wallX2: BrickSink['wallX2'] = (x0, x1, z, y0, layers, color, altColor) => {
    for (let layer = 0; layer < layers; layer += 1) {
      const y = normalizeYStud(y0 + layer * BRICK_H)
      let x = x0
      if (layer % 2 === 1 && x1 - x >= 4) {
        place('brick-2x2', pickColor(color, altColor, layer, x), x, y, z, 0)
        x += 2
      }
      while (x < x1) {
        const rem = x1 - x
        const c = pickColor(color, altColor, layer, x)
        if (rem >= 4 && rem !== 5) { place('brick-2x4', c, x, y, z, 0); x += 4 }
        else if (rem === 5 || rem === 3) { place('brick-2x3', c, x, y, z, 0); x += 3 }
        else if (rem === 2) { place('brick-2x2', c, x, y, z, 0); x += 2 }
        else { place('brick-1x2', c, x, y, z, 1); x += 1 }
      }
    }
  }

  /** 2-stud-thick running-bond wall along Z covering ANY integer span [x, x+2) x [z0, z1). */
  const wallZ2: BrickSink['wallZ2'] = (x, z0, z1, y0, layers, color, altColor) => {
    for (let layer = 0; layer < layers; layer += 1) {
      const y = normalizeYStud(y0 + layer * BRICK_H)
      let z = z0
      if (layer % 2 === 1 && z1 - z >= 4) {
        place('brick-2x2', pickColor(color, altColor, layer, z), x, y, z, 0)
        z += 2
      }
      while (z < z1) {
        const rem = z1 - z
        const c = pickColor(color, altColor, layer, z)
        if (rem >= 4 && rem !== 5) { place('brick-2x4', c, x, y, z, 1); z += 4 }
        else if (rem === 5 || rem === 3) { place('brick-2x3', c, x, y, z, 1); z += 3 }
        else if (rem === 2) { place('brick-2x2', c, x, y, z, 0); z += 2 }
        else { place('brick-1x2', c, x, y, z, 0); z += 1 }
      }
    }
  }

  /** Tiles any even-dimensioned rectangle [x0, x1) x [z0, z1) with studded plates (zero gaps, zero overlap). */
  const plateRect: BrickSink['plateRect'] = (x0, x1, z0, z1, y, color) => {
    let z = z0
    while (z < z1) {
      const remZ = z1 - z
      if (remZ >= 6 && x1 - x0 >= 12) {
        let x = x0
        while (x + 12 <= x1) { place('plate-6x12', color, x, y, z, 0); x += 12 }
        if (x < x1) plateRect(x, x1, z, z + 6, y, color)
        z += 6
      } else if (remZ >= 6 && x1 - x0 >= 10) {
        let x = x0
        while (x + 10 <= x1) { place('plate-6x10', color, x, y, z, 0); x += 10 }
        if (x < x1) plateRect(x, x1, z, z + 6, y, color)
        z += 6
      } else if (remZ >= 4 && x1 - x0 >= 6) {
        let x = x0
        while (x + 6 <= x1) { place('plate-4x6', color, x, y, z, 0); x += 6 }
        if (x < x1) plateRect(x, x1, z, z + 4, y, color)
        z += 4
      } else if (remZ >= 2) {
        let x = x0
        while (x < x1) {
          const remX = x1 - x
          if (remX >= 8) { place('plate-2x8', color, x, y, z, 0); x += 8 }
          else if (remX >= 6) { place('plate-2x6', color, x, y, z, 0); x += 6 }
          else if (remX >= 4) { place('plate-2x4', color, x, y, z, 0); x += 4 }
          else if (remX >= 2) { place('plate-2x2', color, x, y, z, 0); x += 2 }
          else break
        }
        z += 2
      } else {
        break
      }
    }
  }

  return { bricks, place, wallX1, wallZ1, wallX2, wallZ2, plateRect }
}

/** Reusable full-bodied, 100% stud-supported LEGO Forbidden Forest tree (4x4 canopy, zero floating). */
const addHogwartsTree = (
  s: BrickSink,
  x: number,
  z: number,
  y0: number,
  options: { trunkLayers?: number; trunkColor?: BrickColor; leafColor?: BrickColor } = {},
) => {
  const layers = options.trunkLayers ?? 3
  const trunkColor = options.trunkColor ?? 'brown'
  const leafColor = options.leafColor ?? 'green'
  for (let layer = 0; layer < layers; layer += 1) {
    s.place('brick-2x2', trunkColor, x + 1, normalizeYStud(y0 + layer * BRICK_H), z + 1, 0)
  }
  const canopyY = normalizeYStud(y0 + layers * BRICK_H)
  s.place('plate-2x4', leafColor, x, canopyY, z, 0)
  s.place('plate-2x4', leafColor, x, canopyY, z + 2, 0)
  const topY = normalizeYStud(canopyY + PLATE_H)
  s.place('brick-2x2', leafColor, x + 1, topY, z + 1, 0)
  s.place('slope-2x2', leafColor, x + 1, normalizeYStud(topY + BRICK_H), z + 1, 0)
  s.place('round-1x1-plate', leafColor, x, topY, z, 0)
  s.place('round-1x1-plate', leafColor, x + 3, topY, z + 3, 0)
}

// ---------------------------------------------------------------------------
// 8 Hogwarts landmark complexes + 1 enclosed Trapdoor Shaft + 3 mechanisms

/** One removable, open-bottomed slate shell. The two eave courses lap
 * each other's joints, then each slope steps back onto the studded half
 * of the last. Leave the window jambs and all four arches on the walls. */
const buildHallRoof = () => {
  const roof = createBrickSink('hall-slate')
  for (const z of [-8, 6]) {
    for (const x of [-9, -3, 3]) roof.place('plate-2x6', 'lego-72', x, 12.4, z)
    roof.place('plate-2x6', 'black', -7, 12.8, z)
    roof.place('plate-2x8', 'black', -1, 12.8, z)
  }
  for (const x of [-9, 7]) {
    for (const z of [-6, 0]) roof.place('plate-2x6', 'brown', x, 12.4, z, 1)
    for (const z of [-8, 0]) roof.place('plate-2x8', 'black', x, 12.8, z, 1)
  }
  for (let course = 0; course < 7; course++) {
    const y = normalizeYStud(13.2 + course * BRICK_H)
    for (const [z, rotation] of [[-8 + course, 0], [6 - course, 2]]) {
      for (const x of [-9, -5, 1, 5]) roof.place('slope-2x4', 'lego-72', x, y, z, rotation)
      roof.place('slope-2x2', 'black', -1, y, z, rotation)
    }
    const halfSpan = 6 - course
    if (!halfSpan) continue
    for (const x of [-9, 8]) {
      // Amber lancets in the gable ends.
      const lit = course >= 1 && course <= 3
      if (lit) {
        roof.wallZ1(x, -halfSpan, -1, y, 1, 'tan')
        roof.place('brick-1x2', 'yellow', x, y, -1, 1)
        roof.wallZ1(x, 1, halfSpan, y, 1, 'tan')
      } else roof.wallZ1(x, -halfSpan, halfSpan, y, 1, 'tan')
    }
  }
  for (const x of [-9, -3, 3]) roof.place('plate-2x6', 'black', x, 21.6, -1)
  for (const x of [-9, 7]) {
    roof.place('plate-2x2', 'tan', x, 22, -1)
    roof.place('cone-2x2', 'lego-72', x, 22.4, -1)
  }
  return roof.bricks
}

/** ① 霍格沃茨大礼堂: X[-11,+11] Z[-9,+9] (22x18). Four 13.2H corner turrets, gothic windows, 4 House tables & 4 bridged gates. */
const buildGreatHall = () => {
  const s = createBrickSink('hall')

  // Studded interior floor X[-9,+9] Z[-7,+7] (18x14) + 4 doorway thresholds
  s.plateRect(-9, 9, -7, 7, 0, 'tan')
  s.place('plate-2x4', 'tan', -2, 0, -9, 0)
  s.place('plate-2x4', 'tan', -2, 0, 7, 0)
  s.place('plate-2x4', 'tan', -11, 0, -2, 1)
  s.place('plate-2x4', 'tan', 9, 0, -2, 1)

  // Solid 2-stud-thick castle walls (6 courses = 7.2H), leaving 4-stud archways on N/S/W/E
  s.wallX2(-11, -2, -9, 0, 6, 'tan', 'gray')
  s.wallX2(2, 11, -9, 0, 6, 'tan', 'gray')
  s.wallX2(-11, -2, 7, 0, 6, 'tan', 'gray')
  s.wallX2(2, 11, 7, 0, 6, 'tan', 'gray')
  s.wallZ2(-11, -7, -2, 0, 6, 'tan', 'gray')
  s.wallZ2(-11, 2, 7, 0, 6, 'tan', 'gray')
  s.wallZ2(9, -7, -2, 0, 6, 'tan', 'gray')
  s.wallZ2(9, 2, 7, 0, 6, 'tan', 'gray')

  // Four towering 13.2H corner spires
  const turrets: Array<[number, number, BrickColor]> = [
    [-11, -9, 'blue'],
    [9, -9, 'blue'],
    [-11, 7, 'black'],
    [9, 7, 'black'],
  ]
  for (const [tx, tz, spireColor] of turrets) {
    s.place('brick-2x2', 'tan', tx, 7.2, tz, 0)
    s.place('brick-2x2', 'gray', tx, 8.4, tz, 0)
    s.place('brick-2x2', spireColor, tx, 9.6, tz, 0)
    s.place('cone-2x2', spireColor, tx, 10.8, tz, 0)
  }

  // North & South bridged 12.4H gatehouses (twin 92950 arches spanning X[-3,3])
  for (const [z, accent] of [[-9, 'blue'], [7, 'red']] as const) {
    s.place('hogwarts-ldraw-92950', 'lego-19', -3, 7.2, z, 0)
    s.place('hogwarts-ldraw-92950', 'lego-19', -3, 7.2, z + 1, 0)
    s.place('plate-2x6', 'tan', -3, 8.4, z, 0)
    s.place('brick-2x4', 'tan', -2, 8.8, z, 0)
    s.place('cone-2x2', accent, -1, 10.0, z, 0)
  }

  // West & East bridged 11.2H gatehouses (twin 92950 arches spanning Z[-3,3])
  for (const [x, accent] of [[-11, 'blue'], [9, 'red']] as const) {
    s.place('hogwarts-ldraw-92950', 'lego-19', x, 7.2, -3, 1)
    s.place('hogwarts-ldraw-92950', 'lego-19', x + 1, 7.2, -3, 1)
    s.place('plate-2x6', 'tan', x, 8.4, -3, 1)
    s.place('brick-2x4', 'tan', x, 8.8, -2, 1)
    s.place('slope-2x2', accent, x, 10.0, -1, 0)
  }

  // Tall gothic window panels 60808 (top 13.2H) on N/S curtains + pointed gothic arches 13965 on W/E curtains
  for (const x of [-8, 4]) {
    s.place('hogwarts-ldraw-60808', 'lego-19', x, 7.2, -9, 0)
    s.place('hogwarts-ldraw-60808', 'lego-19', x, 7.2, 8, 0)
  }
  for (const z of [-6, 3]) {
    s.place('hogwarts-ldraw-13965', 'lego-19', -11, 7.2, z, 0)
    s.place('hogwarts-ldraw-13965', 'lego-19', 10, 7.2, z, 0)
  }

  // Keep a speaking aisle beside McGonagall, not merely a standable tile under her.
  for (const x of [-6, 0, 2, 4]) {
    s.place('tile-1x2', 'lego-297', x, PLATE_H, -5, 0)
  }

  // Four Hogwarts House tables (tile-1x6 at y = 0.4..0.8, crisp colors & zero overlap with dais trim or spawns!)
  s.place('tile-1x6', 'red', -8, PLATE_H, -4, 0)    // Gryffindor
  s.place('tile-1x6', 'yellow', -8, PLATE_H, 6, 0)  // Hufflepuff
  s.place('tile-1x6', 'blue', 2, PLATE_H, -1, 0)    // Ravenclaw
  s.place('tile-1x6', 'green', 2, PLATE_H, 5, 0)    // Slytherin

  // Four glowing corner candle braziers (strictly at interior corners, clear of every character)
  for (const [cx, cz] of [[-9, -7], [8, -7], [-9, 6], [8, 6]] as const) {
    s.place('brick-1x1', 'tan', cx, PLATE_H, cz, 0)
    s.place('brick-1x1', 'white', cx, 1.6, cz, 0)
    s.place('round-1x1-plate', 'trans-orange', cx, 2.8, cz, 0)
  }

  // Enamel backings on the inner ledge behind the four tracery panels.
  // Opaque House colour reads through the stonework and keeps these in
  // the existing instanced batches instead of sorting 32 glass meshes.
  const lights = createBrickSink('hall-glass')
  for (const [x, z, tint] of [
    [-9, -8, 'red'], [3, -8, 'blue'],
    [-9, 7, 'yellow'], [3, 7, 'green'],
  ] as const) {
    for (const y of [7.2, 8.4, 9.6, 10.8]) {
      lights.place('brick-1x1', 'tan', x, y, z)
      lights.place('brick-1x4', tint, x + 1, y, z)
      lights.place('brick-1x1', 'tan', x + 5, y, z)
    }
    lights.place('plate-1x4', 'brown', x + 1, 12, z)
  }
  return [...s.bricks, ...lights.bricks]
}

/** ② 图书馆与塔楼: X[-36,-20] Z[-29,-15] (16x14). Lantern tower, 4 mahogany bookshelves & reading desk. */
const buildLibraryTower = () => {
  const s = createBrickSink('lib')

  // NW 4x4 cylindrical tower. A four-sided lantern behind stone piers
  // makes the library visible above the gates without moving its footprint.
  s.place('hogwarts-ldraw-6259', 'lego-19', -36, 0, -29, 0)
  s.place('hogwarts-ldraw-6259', 'lego-19', -36, 0, -27, 2)
  s.place('hogwarts-ldraw-6259', 'lego-19', -36, 4.8, -29, 0)
  s.place('hogwarts-ldraw-6259', 'lego-19', -36, 4.8, -27, 2)
  s.place('brick-2x4', 'blue', -36, 9.6, -29, 0)
  s.place('brick-2x4', 'blue', -36, 9.6, -27, 0)
  const lantern = createBrickSink('lib-lantern')
  for (const x of [-36, -34]) lantern.place('plate-2x4', 'tan', x, 10.8, -29, 1)
  for (const y of [11.2, 12.4]) {
    for (const x of [-36, -33]) {
      for (const z of [-29, -26]) lantern.place('brick-1x1', 'tan', x, y, z)
      lantern.place('brick-1x2', 'trans-yellow', x, y, -28, 1)
    }
    for (const z of [-29, -26]) lantern.place('brick-1x2', 'trans-yellow', -35, y, z)
  }
  for (const z of [-29, -27]) lantern.place('plate-2x4', 'black', -36, 13.6, z)
  s.place('hogwarts-ldraw-4742', 'lego-72', -36, 14, -29, 0)

  // Interior floor (carved cleanly around the 4x4 NW tower) + South & East gate thresholds
  s.plateRect(-32, -22, -27, -25, 0, 'tan')
  s.plateRect(-34, -22, -25, -17, 0, 'tan')
  s.place('plate-2x4', 'tan', -28, 0, -17, 0)
  s.place('plate-2x4', 'tan', -22, 0, -24, 1)

  // Solid 2-stud castle walls (6 courses = 7.2H), South gate X[-28,-24], East gate Z[-24,-20]
  s.wallX2(-32, -20, -29, 0, 6, 'tan', 'gray')
  s.wallZ2(-36, -25, -15, 0, 6, 'tan', 'gray')
  s.wallX2(-34, -28, -17, 0, 6, 'tan', 'gray')
  s.wallX2(-24, -20, -17, 0, 6, 'tan', 'gray')
  s.wallZ2(-22, -27, -24, 0, 6, 'tan', 'gray')
  s.wallZ2(-22, -20, -17, 0, 6, 'tan', 'gray')

  // Bridged South & East 4-stud gatehouses (twin 92950 arches)
  s.place('hogwarts-ldraw-92950', 'lego-19', -29, 7.2, -17, 0)
  s.place('hogwarts-ldraw-92950', 'lego-19', -29, 7.2, -16, 0)
  s.place('plate-2x6', 'tan', -29, 8.4, -17, 0)
  s.place('brick-2x4', 'blue', -28, 8.8, -17, 0)
  s.place('cone-2x2', 'blue', -27, 10.0, -17, 0)

  s.place('hogwarts-ldraw-92950', 'lego-19', -22, 7.2, -25, 1)
  s.place('hogwarts-ldraw-92950', 'lego-19', -21, 7.2, -25, 1)
  s.place('plate-2x6', 'tan', -22, 8.4, -25, 1)
  s.place('brick-2x4', 'blue', -22, 8.8, -24, 1)

  // Tall gothic window & NE / SW turrets
  s.place('hogwarts-ldraw-60808', 'lego-19', -28, 7.2, -29, 0)
  for (const [tx, tz] of [[-22, -29], [-36, -17]] as const) {
    s.place('brick-2x2', 'tan', tx, 7.2, tz, 0)
    s.place('brick-2x2', 'blue', tx, 8.4, tz, 0)
    s.place('cone-2x2', 'blue', tx, 9.6, tz, 0)
  }

  // Give the library real shelves: visible upright books at two heights
  // (three in the far corner), with gaps between partial sets of books.
  // All cases stay tucked against the north/west wall outside both doors.
  const stacks = createBrickSink('lib-stacks')
  const addShelf = (x: number, z: number, rot: 0 | 1, palette: readonly BrickColor[], tiers: number) => {
    const cell = (offset: number) => [x + (rot ? 0 : offset), z + (rot ? offset : 0)] as const
    for (let layer = 0; layer <= tiers; layer++) {
      const y = normalizeYStud(PLATE_H + layer * 1.6)
      stacks.place('plate-1x4', 'brown', x, y, z, rot)
      if (layer === tiers) break
      const bookY = normalizeYStud(y + PLATE_H)
      for (const offset of [0, 3]) {
        const [bx, bz] = cell(offset)
        stacks.place('brick-1x1', 'brown', bx, bookY, bz)
      }
      const [bx, bz] = cell(layer % 2 ? 2 : 1)
      stacks.place('brick-1x1', palette[layer], bx, bookY, bz)
      if (layer % 2 === 0) {
        const [sx, sz] = cell(2)
        stacks.place('plate-1x1', palette[1], sx, bookY, sz)
        stacks.place('plate-1x1', palette[1], sx, bookY + PLATE_H, sz)
      }
    }
  }
  addShelf(-32, -27, 0, ['red', 'blue', 'tan'], 3)
  addShelf(-27, -27, 0, ['blue', 'red'], 2)
  addShelf(-34, -25, 1, ['green', 'yellow', 'red'], 3)
  addShelf(-34, -21, 1, ['yellow', 'green'], 2)

  // A lit, open folio is readable from the clear study aisle. Keep the
  // previous desk footprint and Hermione's standing mark beside it.
  const study = createBrickSink('lib-folio')
  study.place('brick-1x1', 'brown', -30, PLATE_H, -22)
  study.place('brick-1x1', 'brown', -29, PLATE_H, -21)
  study.place('plate-2x2', 'brown', -30, 1.6, -22)
  study.place('slope-cheese-1x1', 'white', -30, 2, -22, 1)
  study.place('slope-cheese-1x1', 'white', -29, 2, -22, 3)
  study.place('round-1x1-plate', 'trans-orange', -29, 2, -21)

  return [...s.bricks, ...lantern.bricks, ...stacks.bricks, ...study.bricks]
}

/** ③ 魔药地下教室: original hall plus a west preparation wing and a short north return. */
const buildPotionsDungeon = () => {
  const s = createBrickSink('potions')

  // Interior dark stone floor + East & South doorway thresholds
  s.plateRect(-37, -27, -5, 5, 0, 'gray')
  s.place('plate-2x4', 'gray', -27, 0, -2, 1)
  s.place('plate-2x4', 'gray', -34, 0, 5, 0)

  // Solid 2-stud dungeon walls (6 courses = 7.2H), East gate Z[-2,2], South gate X[-34,-30]
  s.wallX2(-39, -25, -7, 0, 6, 'black', 'gray')
  // Reserve the old partition's IDs: every east/south gate piece keeps
  // its existing identity as the west wall is rebuilt with an internal arch.
  const westWallStart = s.bricks.length
  s.wallZ2(-39, -5, 7, 0, 6, 'black', 'gray')
  const westWallEnd = s.bricks.length
  s.wallX2(-37, -34, 5, 0, 6, 'black', 'gray')
  s.wallX2(-30, -25, 5, 0, 6, 'black', 'gray')
  s.wallZ2(-27, -5, -2, 0, 6, 'black', 'gray')
  s.wallZ2(-27, 2, 5, 0, 6, 'black', 'gray')

  // Bridged East & South dungeon gatehouses
  s.place('hogwarts-ldraw-92950', 'lego-70', -27, 7.2, -3, 1)
  s.place('hogwarts-ldraw-92950', 'lego-70', -26, 7.2, -3, 1)
  s.place('plate-2x6', 'gray', -27, 8.4, -3, 1)
  s.place('brick-2x4', 'black', -27, 8.8, -2, 1)
  s.place('cone-2x2', 'green', -27, 10.0, -1, 0)

  s.place('hogwarts-ldraw-92950', 'lego-70', -35, 7.2, 5, 0)
  s.place('hogwarts-ldraw-92950', 'lego-70', -35, 7.2, 6, 0)
  s.place('plate-2x6', 'gray', -35, 8.4, 5, 0)
  s.place('brick-2x4', 'black', -34, 8.8, 5, 0)

  // Corner turrets & dark stone crags crowning North/West dungeon walls
  for (const [tx, tz] of [[-39, -7], [-27, -7], [-39, 5], [-27, 5]] as const) {
    s.place('brick-2x2', 'black', tx, 7.2, tz, 0)
    s.place('cone-2x2', 'black', tx, 8.4, tz, 0)
  }
  s.place('hogwarts-ldraw-38317', 'lego-72', -34, 7.2, -7, 0)
  s.place('hogwarts-ldraw-38317', 'lego-72', -39, 8.4, -2, 1)

  // Three black cauldrons (dish-3x3) & emerald potion benches (clear of Snape (-31,0) & both gates!)
  s.place('dish-3x3', 'black', -37, PLATE_H, -5, 0)
  s.place('dish-3x3', 'black', -30, PLATE_H, -5, 0)
  s.place('dish-3x3', 'black', -43, PLATE_H, 2, 0)

  s.place('brick-1x2', 'black', -33, PLATE_H, -5, 0)
  s.place('round-1x1-plate', 'trans-green', -33, 1.6, -5, 0)
  s.place('round-1x1-plate', 'trans-lime', -32, 1.6, -5, 0)

  s.place('brick-1x2', 'black', -43, PLATE_H, -5, 1)
  s.place('round-1x1-plate', 'trans-lime', -43, 1.6, -5, 0)
  s.place('round-1x1-plate', 'trans-green', -43, 1.6, -4, 0)

  // Two flues of unequal height pierce the north parapet above the pots.
  for (const [x, courses] of [[-37, 4], [-29, 3]]) {
    for (let level = 0; level < courses; level++) {
      s.place('brick-2x2', level === 1 ? 'gray' : 'black', x, 7.2 + level * BRICK_H, -7)
    }
    const crown = normalizeYStud(7.2 + courses * BRICK_H)
    s.place('plate-2x2', 'lego-72', x, crown, -7)
    s.place('brick-round-1x1', 'green', x, crown + PLATE_H, -6)
    s.place('cone-1x1-stop', 'green', x + 1, crown + PLATE_H, -7)
  }

  const wing = buildPotionsAnnex()
  return {
    bricks: [...s.bricks.slice(0, westWallStart), ...s.bricks.slice(westWallEnd), ...wing.bricks],
    roofBrickIds: wing.roofBrickIds,
  }
}

/** ④ 魁地奇球场: X[-11,+15] Z[+18,+34] (26x16). Green turf, four-House terraced stands & 6 staggered golden goal hoops. */
const buildQuidditchPitch = () => {
  const s = createBrickSink('quid')

  // Full 26x16 green pitch turf (exact X[-11,+15] Z[+18,+34])
  s.plateRect(-11, 15, 18, 34, 0, 'green')

  // North stands (leaving wide 6-stud entrance X[-1,+5]) + South stands (leaving 2-stud center walkway X[1,3])
  s.wallX2(-11, -1, 18, PLATE_H, 2, 'tan', 'gray')
  s.wallX2(5, 15, 18, PLATE_H, 2, 'tan', 'gray')
  s.wallX2(-11, 1, 32, PLATE_H, 2, 'tan', 'gray')
  s.wallX2(3, 15, 32, PLATE_H, 2, 'tan', 'gray')

  // Four-House sloped stand canopies
  for (const x of [-9, -7, -5, -3]) s.place('slope-2x2', 'red', x, 2.8, 18, 2)
  for (const x of [5, 7, 9, 11]) s.place('slope-2x2', 'green', x, 2.8, 18, 2)
  for (const x of [-9, -7, -5, -3, -1]) s.place('slope-2x2', 'blue', x, 2.8, 32, 0)
  for (const x of [3, 5, 7, 9, 11]) s.place('slope-2x2', 'yellow', x, 2.8, 32, 0)

  // Four open viewing boxes with checkerboard valances. Each roof leans
  // over the stands, never over the two central entrances or goal hoops.
  const galleries = createBrickSink('quid-stand')
  for (const [tx, tz, houseColor] of [
    [-11, 18, 'red'],
    [13, 18, 'green'],
    [-11, 32, 'blue'],
    [13, 32, 'yellow'],
  ] as const) {
    s.place('brick-2x2', houseColor, tx, 2.8, tz, 0)
    const left = tx < 0 ? tx : tx - 2
    const front = tz === 18 ? tz + 1 : tz
    galleries.place('plate-2x4', 'black', left, 4, tz)
    galleries.place('brick-1x4', houseColor, left, 4.4, tz === 18 ? tz : tz + 1)
    for (let i = 0; i < 4; i++) {
      galleries.place('brick-1x1', i % 2 ? 'white' : houseColor, left + i, 4.4, front)
    }
    for (const x of [left, left + 3]) galleries.place('brick-1x2', 'brown', x, 5.6, tz, 1)
    galleries.place('plate-2x4', houseColor, left, 6.8, tz)
    s.place('cone-2x2', houseColor, tx, 7.2, tz)
    galleries.place('slope-2x2', 'white', tx < 0 ? tx + 2 : tx - 2, 7.2, tz, tz === 18 ? 2 : 0)
  }

  // Three staggered golden Quidditch goal hoops at both West (X=-10) and East (X=13) ends (100% stud-supported!)
  const addGoalHoop = (baseX: number, shaftX: number, z: number, shaftLayers: number) => {
    s.place('brick-2x2', 'tan', baseX, PLATE_H, z, 0)
    for (let layer = 0; layer < shaftLayers; layer += 1) {
      s.place('brick-1x2', 'yellow', shaftX, normalizeYStud(1.6 + layer * BRICK_H), z, 1)
    }
    const ringBottomY = normalizeYStud(1.6 + shaftLayers * BRICK_H)
    s.place('plate-1x4', 'yellow', shaftX, ringBottomY, z - 1, 1)
    const sideY1 = normalizeYStud(ringBottomY + PLATE_H)
    const sideY2 = normalizeYStud(sideY1 + BRICK_H)
    s.place('brick-1x1', 'yellow', shaftX, sideY1, z - 1, 0)
    s.place('brick-1x1', 'yellow', shaftX, sideY2, z - 1, 0)
    s.place('brick-1x1', 'yellow', shaftX, sideY1, z + 2, 0)
    s.place('brick-1x1', 'yellow', shaftX, sideY2, z + 2, 0)
    s.place('plate-1x4', 'yellow', shaftX, normalizeYStud(sideY2 + BRICK_H), z - 1, 1)
  }
  const hoopSpecs: Array<[number, number]> = [[21, 2], [25, 4], [29, 3]]
  for (const [z, layers] of hoopSpecs) {
    addGoalHoop(-10, -10, z, layers)
    addGoalHoop(13, 14, z, layers)
  }

  return openQuidditchSouthExit([...s.bricks, ...galleries.bricks])
}

// An open-sided produce shed. The four-stud north arch and west opening
// make the roofed court a route through to the clearing, not a second house.
const buildHarvestWalk = (archY: number) => {
  const walk = createBrickSink('harvest')
  for (const [x, z] of [[-30, 26], [-25, 26], [-30, 31], [-25, 31]]) {
    for (let layer = 0; layer < 6; layer++) {
      walk.place('brick-1x1', layer < 2 ? 'gray' : 'brown', x, PLATE_H + layer * BRICK_H, z)
    }
  }
  walk.place('hogwarts-ldraw-92950', 'lego-70', -30, archY, 26)
  walk.wallX1(-30, -24, 31, archY, 1, 'brown')
  // Back counter: harvested squash and a pair of jars, clear of the through path.
  walk.place('brick-1x4', 'brown', -29, PLATE_H, 31)
  walk.place('plate-1x4', 'tan', -29, 1.6, 31)
  walk.place('brick-round-1x1', 'orange', -29, 2, 31)
  walk.place('round-1x1-plate', 'green', -29, 3.2, 31)
  for (const x of [-27, -26]) {
    walk.place('brick-round-1x1', 'trans-orange', x, 2, 31)
    walk.place('round-1x1-plate', 'black', x, 3.2, 31)
  }
  // Leave the southern path open between the patch and the door.
  for (const x of [-33, -28]) {
    walk.place('brick-1x4', 'brown', x, PLATE_H, 20, 1)
    walk.place('plate-1x4', 'tan', x, 1.6, 20, 1)
    for (const z of [20, 23]) walk.place('brick-1x1', 'brown', x, 2, z)
  }
  return walk.bricks
}

/** ⑤ 海格小屋与禁林边缘: X[-38,-18] Z[+16,+32] (20x16). Stone-timber cottage, pumpkin patch, crags & forest clearing. */
const buildHagridHut = () => {
  const s = createBrickSink('hagrid')

  // NW Forbidden Forest crag seated directly on y = 0 (X[-38,-28] Z[16,20], height 7.2H)
  s.place('hogwarts-ldraw-6082', 'lego-28', -38, 0, 16, 0)

  // Ground floor plates tiled cleanly around the NW crag (covering full X[-38,-18] Z[16,32])
  s.plateRect(-28, -18, 16, 26, 0, 'tan')
  s.plateRect(-30, -28, 20, 26, 0, 'tan')
  s.plateRect(-38, -30, 20, 32, 0, 'green')
  s.plateRect(-30, -18, 26, 32, 0, 'green')

  // Hagrid's pitched-roof stone cottage at SE corner X[-24,-18] Z[26,32] (6x6, doorway facing North toward Hagrid (-25,22))
  s.wallX1(-24, -18, 31, PLATE_H, 3, 'gray', 'tan')
  s.wallZ1(-19, 26, 31, PLATE_H, 3, 'gray', 'tan')
  s.wallZ1(-24, 26, 31, PLATE_H, 3, 'gray', 'tan')
  // The four-stud north door stays centred at X=-21. Six courses below
  // the arch clear even the keeper's 1.3 × 5 stud figure, not just the hero.
  // Keep the original sink for the jambs and roof moulds so the surrounding
  // pumpkin and tree IDs remain stable when we add joinery and roof details.
  const timber = createBrickSink('hagrid-timber')
  const upperY = PLATE_H + 3 * BRICK_H
  const archY = PLATE_H + 6 * BRICK_H
  for (const x of [-24, -19]) {
    s.place('brick-1x2', 'brown', x, upperY, 25, 1)
    s.wallX1(x, x + 1, 26, upperY + BRICK_H, 2, 'brown')
    timber.place('round-1x1-plate', 'black', x, 5.2, 25)
    timber.place('brick-round-1x1', 'trans-orange', x, 5.6, 25)
    timber.place('cone-1x1-stop', 'black', x, 6.8, 25)
    timber.place('brick-1x4', 'brown', x, upperY, 27, 1)
    timber.place('brick-1x1', 'tan', x, 5.2, 27)
    timber.place('brick-1x2', 'trans-yellow', x, 5.2, 28, 1)
    timber.place('brick-1x1', 'tan', x, 5.2, 30)
    timber.place('brick-1x4', 'brown', x, 6.4, 27, 1)
    timber.place('brick-1x4', 'tan', x, archY, 27, 1)
  }
  timber.wallX1(-24, -18, 31, upperY, 4, 'brown', 'tan')
  timber.place('hogwarts-ldraw-92950', 'lego-70', -24, archY, 26)

  // A low settle at the back leaves the whole 4 × 4 entrance bay free.
  timber.place('brick-1x4', 'brown', -23, PLATE_H, 30)
  timber.place('tile-1x4', 'tan', -23, 1.6, 30)

  // One removable timber gable, not a cutaway over the entire forest plot.
  const roofStart = s.bricks.length
  const roof = createBrickSink('hagrid-roof')
  const roofY = archY + BRICK_H
  s.place('plate-4x6', 'brown', -24, roofY, 26)
  s.place('plate-2x6', 'brown', -24, roofY, 30)
  // Lap the cottage and the new shed with common eaves. The two roofs
  // lift as one connected shell without hiding the garden or its posts.
  roof.place('plate-4x6', 'brown', -30, roofY, 26)
  roof.place('plate-2x6', 'brown', -30, roofY, 30)
  for (const z of [26, 28, 30]) {
    roof.place('plate-2x8', 'black', -26, 9.2, z)
    roof.place('plate-2x4', 'black', -30, 9.2, z)
  }
  for (const [z, turn] of [[26, 0], [30, 2]]) {
    roof.place('slope-2x4', 'lego-72', -30, 9.6, z, turn)
    roof.place('slope-2x2', 'black', -26, 9.6, z, turn)
  }
  roof.place('brick-2x4', 'brown', -30, 9.6, 28)
  roof.place('brick-2x2', 'brown', -26, 9.6, 28)
  roof.place('plate-2x6', 'lego-72', -30, 10.8, 28)
  roof.place('tile-1x6', 'tan', -30, 11.2, 28)
  roof.place('tile-1x6', 'tan', -30, 11.2, 29)
  for (const z of [26, 28, 30]) {
    s.place('slope-2x2', 'brown', -24, 9.6, z, 3)
    s.place('slope-2x2', 'brown', -20, 9.6, z, 1)
  }
  s.place('brick-2x4', 'brown', -22, 9.6, 27, 1)
  roof.place('brick-1x2', 'trans-yellow', -22, 9.6, 26)
  roof.place('brick-1x2', 'tan', -22, 9.6, 31)
  s.place('slope-2x2', 'brown', -23, 10.8, 26, 3)
  roof.place('slope-2x4', 'brown', -23, 10.8, 28, 3)
  roof.place('slope-2x4', 'brown', -21, 10.8, 26, 1)
  roof.place('brick-1x2', 'brown', -21, 10.8, 30, 1)
  roof.place('brick-1x1', 'brown', -20, 10.8, 30)
  for (const y of [10.8, 12, 13.2]) s.place('brick-1x1', 'gray', -20, y, 31)
  roof.place('plate-2x6', 'black', -22, 12, 26, 1)
  roof.place('round-1x1-plate', 'black', -20, 14.4, 31)
  const roofBrickIds = [...s.bricks.slice(roofStart), ...roof.bricks].map(b => b.id)

  // Orange pumpkin patch (clear of Norbert (-33,26) and Forest Shadow (-36,30))
  for (const [px, pz] of [[-32, 20], [-30, 20], [-30, 22]] as const) {
    s.place('brick-2x2', 'orange', px, PLATE_H, pz, 0)
    s.place('round-1x1-plate', 'green', px, 1.6, pz, 0)
  }

  // Full-bodied Forbidden Forest trees (strictly clear of (-25,20), (-25,22), (-33,26) & (-36,30))
  addHogwartsTree(s, -22, 16, PLATE_H, { trunkLayers: 3 })
  addHogwartsTree(s, -37, 20, PLATE_H, { trunkLayers: 3 })

  return { bricks: [...s.bricks, ...timber.bricks, ...roof.bricks, ...buildHarvestWalk(archY)], roofBrickIds }
}

/** ⑥ 四楼禁区走廊: X[+11,+29] Z[-28,-16] (18x12). Sealed except West Forbidden Gate & South Trapdoor. */
const buildForbiddenCorridor = () => {
  const s = createBrickSink('corr')

  // Interior studded stone floor X[13,27] Z[-26,-18] + both mechanism thresholds
  s.plateRect(13, 27, -26, -18, 0, 'gray')
  s.place('plate-2x4', 'gray', 11, 0, -24, 1)
  s.place('plate-2x4', 'gray', 22, 0, -18, 0)

  // Solid 2-stud perimeter walls (6 courses = 7.2H)
  s.wallX2(11, 29, -28, 0, 6, 'gray', 'tan')
  s.wallZ2(27, -26, -16, 0, 6, 'gray', 'tan')
  // West wall flanks leaving sole 4-stud entrance X[11,13] Z[-24,-20]
  s.wallZ2(11, -26, -24, 0, 6, 'gray', 'tan')
  s.wallZ2(11, -20, -16, 0, 6, 'gray', 'tan')
  // South wall flanks leaving sole 4-stud trapdoor exit X[22,26] Z[-18,-16]
  s.wallX2(13, 22, -18, 0, 6, 'gray', 'tan')
  s.wallX2(26, 27, -18, 0, 6, 'gray', 'tan')

  // Bridged West gatehouse (12.4H) & South trapdoor arch (10.0H)
  s.place('hogwarts-ldraw-92950', 'lego-19', 11, 7.2, -25, 1)
  s.place('hogwarts-ldraw-92950', 'lego-19', 12, 7.2, -25, 1)
  s.place('plate-2x6', 'gray', 11, 8.4, -25, 1)
  s.place('brick-2x4', 'gray', 11, 8.8, -24, 1)
  s.place('cone-2x2', 'black', 11, 10.0, -23, 0)

  s.place('hogwarts-ldraw-92950', 'lego-19', 21, 7.2, -18, 0)
  s.place('hogwarts-ldraw-92950', 'lego-19', 21, 7.2, -17, 0)
  s.place('plate-2x6', 'gray', 21, 8.4, -18, 0)
  s.place('brick-2x4', 'gray', 22, 8.8, -18, 0)

  // Corner castle turrets & pointed gothic arches on North wall
  for (const [tx, tz] of [[11, -28], [27, -28], [11, -18], [27, -18]] as const) {
    s.place('brick-2x2', 'gray', tx, 7.2, tz, 0)
    s.place('cone-2x2', 'gray', tx, 8.4, tz, 0)
  }
  s.place('hogwarts-ldraw-13965', 'lego-19', 16, 7.2, -28, 1)
  s.place('hogwarts-ldraw-13965', 'lego-19', 22, 7.2, -28, 1)

  // Three narrow amber watch lights along the long northern gallery.
  // The paired doorways stay the only entrances.
  for (const x of [14, 20, 26]) {
    s.place('brick-1x2', 'black', x, 7.2, -28, 1)
    s.place('brick-round-1x1', 'orange', x, 8.4, -27)
    s.place('cone-1x1-stop', 'black', x, 9.6, -27)
  }

  return s.bricks
}

/** 机关① 禁区西门封印: X[+11,+13] Z[-24,-20] (2x4, embedded inside ⑥). */
const buildForbiddenGate = () => {
  const s = createBrickSink('fgate')
  s.wallZ2(11, -24, -20, PLATE_H, 5, 'black', 'gray')
  for (const z of [-24, -21]) {
    s.place('round-1x1-plate', 'trans-orange', 11, 6.4, z, 0)
  }
  // Keep all visible lock pieces on the removable mechanism, not the arch.
  s.place('tile-1x2', 'lego-297', 11, 6.4, -23, 1)
  return s.bricks
}

/** 机关② 活板门封板: X[+22,+26] Z[-18,-16] (4x2, embedded inside ⑥). */
const buildTrapdoorSeal = () => {
  const s = createBrickSink('tseal')
  s.wallX2(22, 26, -18, PLATE_H, 5, 'brown', 'black')
  s.place('round-1x1-plate', 'yellow', 23, 6.4, -18, 0)
  s.place('round-1x1-plate', 'yellow', 24, 6.4, -18, 0)
  for (const x of [22, 25]) s.place('tile-1x2', 'lego-72', x, 6.4, -18, 1)
  return s.bricks
}

/** 竖井 活板门竖井: X[+22,+26] Z[-16,-8] (4x8). Airtight enclosed tunnel from Trapdoor to Chess Hall. */
const buildTrapdoorShaft = () => {
  const s = createBrickSink('shaft')

  // Center 2x8 walkable stone floor X[23,25] Z[-16,-8]
  s.place('plate-2x8', 'gray', 23, 0, -16, 1)
  // Airtight 1-stud stone side walls (6 courses = 7.2H)
  s.wallZ1(22, -16, -8, 0, 6, 'gray', 'black')
  s.wallZ1(25, -16, -8, 0, 6, 'gray', 'black')
  // Overhead stone tunnel lintels at y = 7.2 (100% supported on both side walls)
  for (const z of [-16, -14, -13, -9]) {
    s.place('brick-1x4', 'gray', 22, 7.2, z, 0)
  }
  s.place('plate-2x4', 'gray', 22, 8.4, -14, 0)
  // Brass tread marks on the two parapets lead across the open ribs.
  for (const x of [22, 25]) {
    s.place('tile-1x1', 'tan', x, 7.2, -15)
    s.place('tile-1x2', 'lego-297', x, 7.2, -12, 1)
    s.place('round-1x1-plate', 'orange', x, 7.2, -10)
  }
  return s.bricks
}

/** ⑦ 巫师棋盘大厅: X[+14,+34] Z[-8,+12] (20x20). Full 8x8 black/white tile-2x2 board, sole North shaft & East flame gate. */
const buildWizardChess = () => {
  const s = createBrickSink('chess')

  // Exact 8x8 alternating black/white chessboard in X[16,32] Z[-6,10] (64 tile-2x2 blocks!)
  for (let row = 0; row < 8; row += 1) {
    for (let col = 0; col < 8; col += 1) {
      const color: BrickColor = (row + col) % 2 === 0 ? 'white' : 'black'
      s.place('tile-2x2', color, 16 + col * 2, 0, -6 + row * 2, 0)
    }
  }
  // North & East doorway thresholds
  s.place('plate-2x2', 'gray', 23, 0, -8, 0)
  s.place('plate-2x4', 'gray', 32, 0, 0, 1)

  // Solid 2-stud perimeter walls (6 courses = 7.2H); sole North opening X[23,25] aligned with Shaft, East opening Z[0,4]
  s.wallX2(14, 23, -8, 0, 6, 'gray', 'tan')
  s.wallX2(25, 34, -8, 0, 6, 'gray', 'tan')
  s.wallZ2(14, -6, 12, 0, 6, 'gray', 'tan')
  s.wallX2(16, 34, 10, 0, 6, 'gray', 'tan')
  s.wallZ2(32, -6, 0, 0, 6, 'gray', 'tan')
  s.wallZ2(32, 4, 10, 0, 6, 'gray', 'tan')

  // Bridged North shaft lintel (11.2H) & East flame-gate arch (10.0H)
  s.place('brick-2x4', 'gray', 22, 7.2, -8, 0)
  s.place('plate-2x6', 'tan', 21, 8.4, -8, 0)
  s.place('cone-2x2', 'black', 23, 8.8, -8, 0)

  s.place('hogwarts-ldraw-92950', 'lego-19', 32, 7.2, -1, 1)
  s.place('hogwarts-ldraw-92950', 'lego-19', 33, 7.2, -1, 1)
  s.place('plate-2x6', 'gray', 32, 8.4, -1, 1)
  s.place('brick-2x4', 'black', 32, 8.8, 0, 1)

  // Replace the ordinary conical spires with broad, crenellated rook crowns.
  const battlements = createBrickSink('chess-rook')
  for (const [tx, tz, cap] of [
    [14, -8, 'white'],
    [32, -8, 'black'],
    [14, 10, 'black'],
    [32, 10, 'white'],
  ] as const) {
    s.place('brick-2x2', 'gray', tx, 7.2, tz, 0)
    s.place('brick-2x2', cap, tx, 8.4, tz, 0)
    const left = tx === 14 ? tx : tx - 2
    s.place('plate-2x4', cap, left, 9.6, tz)
    for (const x of [left, left + 3]) battlements.place('brick-1x2', cap, x, 10, tz, 1)
    battlements.place('plate-2x2', 'lego-72', left + 1, 10, tz)
  }
  s.place('hogwarts-ldraw-60808', 'lego-19', 14, 7.2, -2, 1)
  s.place('hogwarts-ldraw-60808', 'lego-19', 14, 7.2, 4, 1)
  s.place('hogwarts-ldraw-60808', 'lego-19', 19, 7.2, 11, 0)
  s.place('hogwarts-ldraw-60808', 'lego-19', 25, 7.2, 11, 0)

  return [...s.bricks, ...battlements.bricks]
}

/** 机关③ 魔法火焰门槛: X[+34,+38] Z[0,+4] (4x4). Purple-and-black magical wall of fire seated on passage floor y=0.4. */
const buildFlameBarrier = () => {
  const s = createBrickSink('flame')
  // 4 courses of alternating trans-pink 1x2 & trans-black 1x1 magical flame bricks (y = 0.4..5.2)
  for (let layer = 0; layer < 4; layer += 1) {
    const y = normalizeYStud(PLATE_H + layer * BRICK_H)
    for (let z = 0; z < 4; z += 1) {
      if ((layer + z) % 2 === 0) {
        s.place('brick-1x2', 'trans-pink', 34, y, z, 0)
        s.place('brick-1x1', 'trans-black', 36, y, z, 0)
        s.place('brick-1x1', 'trans-pink', 37, y, z, 0)
      } else {
        s.place('brick-1x1', 'trans-black', 34, y, z, 0)
        s.place('brick-1x2', 'trans-pink', 35, y, z, 0)
        s.place('brick-1x1', 'trans-black', 37, y, z, 0)
      }
    }
  }
  // Leaping magical flame crests atop (y = 5.2..5.6)
  for (let x = 34; x < 38; x += 1) {
    for (let z = 0; z < 4; z += 1) {
      s.place('round-1x1-plate', (x + z) % 2 === 0 ? 'trans-pink' : 'trans-orange', x, 5.2, z, 0)
    }
  }
  // Keep flame tips away from the permanent arches on X=34 and X=37.
  for (const [x, z] of [[35, 0], [36, 1], [35, 2], [36, 3]]) {
    s.place('cone-1x1-stop', z % 2 ? 'trans-orange' : 'trans-pink', x, 5.6, z)
  }
  return s.bricks
}

/** ⑧ 厄里斯魔镜圣殿: X[+38,+54] Z[-6,+10] (16x16). Sealed sanctuary with gilded Mirror of Erised on eastern dais. */
const buildMirrorChamber = () => {
  const s = createBrickSink('mirror')

  // Interior studded stone floor X[40,52] Z[-4,8] + West gate threshold
  s.plateRect(40, 52, -4, 8, 0, 'gray')
  s.place('plate-2x4', 'gray', 38, 0, 0, 1)

  // Solid 2-stud perimeter walls (6 courses = 7.2H), sole West opening X[38,40] Z[0,4]
  s.wallX2(38, 54, -6, 0, 6, 'tan', 'gray')
  s.wallX2(38, 54, 8, 0, 6, 'tan', 'gray')
  s.wallZ2(52, -4, 8, 0, 6, 'tan', 'gray')
  s.wallZ2(38, -4, 0, 0, 6, 'tan', 'gray')
  s.wallZ2(38, 4, 8, 0, 6, 'tan', 'gray')

  // Bridged West sanctuary gatehouse (12.4H)
  s.place('hogwarts-ldraw-92950', 'lego-19', 38, 7.2, -1, 1)
  s.place('hogwarts-ldraw-92950', 'lego-19', 39, 7.2, -1, 1)
  s.place('plate-2x6', 'tan', 38, 8.4, -1, 1)
  s.place('brick-2x4', 'tan', 38, 8.8, 0, 1)
  s.place('cone-2x2', 'blue', 38, 10.0, 1, 0)

  // Four corner sanctuary turrets (12.0H), N/S tall gothic windows (13.2H) & East apse crags
  for (const [tx, tz] of [[38, -6], [52, -6], [38, 8], [52, 8]] as const) {
    s.place('brick-2x2', 'tan', tx, 7.2, tz, 0)
    s.place('brick-2x2', 'blue', tx, 8.4, tz, 0)
    s.place('cone-2x2', 'blue', tx, 9.6, tz, 0)
  }
  s.place('hogwarts-ldraw-60808', 'lego-19', 44, 7.2, -6, 0)
  s.place('hogwarts-ldraw-60808', 'lego-19', 44, 7.2, 9, 0)
  s.place('hogwarts-ldraw-38317', 'lego-72', 52, 7.2, -2, 1)
  s.place('hogwarts-ldraw-38317', 'lego-72', 52, 7.2, 2, 1)

  // Stepped dais & gilded Mirror of Erised at X[50,52] Z[0,4] (strictly clear of Quirrell (49,2)!)
  s.place('plate-2x4', 'tan', 50, PLATE_H, 0, 1)
  s.place('plate-1x4', 'yellow', 51, 0.8, 0, 1)
  for (let layer = 0; layer < 3; layer += 1) {
    const y = normalizeYStud(1.2 + layer * BRICK_H)
    s.place('brick-1x1', 'yellow', 51, y, 0, 0)
    s.place('brick-1x2', 'trans-cyan', 51, y, 1, 1)
    s.place('brick-1x1', 'yellow', 51, y, 3, 0)
  }
  s.place('plate-1x4', 'yellow', 51, 4.8, 0, 1)
  s.place('hogwarts-ldraw-13965', 'lego-19', 51, 5.2, 0, 0)
  s.place('round-1x1-plate', 'yellow', 51, 5.2, 3, 0)

  // Twin azure lanterns frame the eastern apse above the two crags.
  // Nothing new encroaches on the confrontation and rescue positions.
  for (const z of [-4, 6]) {
    s.place('brick-2x2', 'tan', 52, 7.2, z)
    s.place('brick-2x2', 'blue', 52, 8.4, z)
    s.place('plate-2x2', 'tan', 52, 9.6, z)
    for (const x of [52, 53]) s.place('brick-1x2', 'cyan', x, 10, z, 1)
    s.place('plate-2x2', 'black', 52, 11.2, z)
    s.place('cone-2x2', 'blue', 52, 11.6, z)
  }

  return s.bricks
}

/** Castle stone roads, Troll Corridor, and airtight Flame Threshold flanking walls (zero overlap with all structures). */
const buildHogwartsRoadsAndPassages = () => {
  const s = createBrickSink('road')

  // 1. Great Hall West Gate -> Potions East Gate: X[-25,-11] Z[-2,2]
  s.plateRect(-25, -11, -2, 2, 0, 'tan')
  // 2. Library East/South Gates -> NW Troll Corridor (-16,-12) -> West Road
  s.plateRect(-20, -11, -24, -20, 0, 'tan')
  s.plateRect(-18, -14, -20, -2, 0, 'tan')
  s.plateRect(-28, -24, -15, -11, 0, 'tan')
  // Keep the same two plates and clear floor at the closed north wall.
  // The tan path now visibly turns east instead of pointing through stone.
  s.plateRect(-28, -24, -11, -7, 0, 'green')
  s.plateRect(-24, -18, -15, -11, 0, 'tan')
  // 3. Great Hall North Gate -> Forbidden Corridor West Gate: X[-2,2] Z[-24,-9] + X[2,11] Z[-24,-20]
  s.plateRect(-2, 2, -24, -9, 0, 'tan')
  s.plateRect(2, 11, -24, -20, 0, 'tan')
  // 4. Great Hall South Gate -> Quidditch North Entry: X[-2,4] Z[9,18]
  s.plateRect(-2, 4, 9, 18, 0, 'tan')
  // 5. Potions South Gate & Courtyard -> Hagrid's Yard: X[-34,-30] Z[7,16] + X[-30,-2] Z[12,16]
  s.plateRect(-34, -30, 7, 16, 0, 'tan')
  s.plateRect(-30, -2, 12, 16, 0, 'tan')

  // 6. Flame Threshold passage floor (under struct-flame-barrier) + airtight N/S stone flanking walls
  s.plateRect(34, 38, 0, 4, 0, 'gray')
  s.wallX2(34, 38, -2, 0, 6, 'gray', 'black')
  s.wallX2(34, 38, 4, 0, 6, 'gray', 'black')
  s.place('hogwarts-ldraw-92950', 'lego-19', 34, 7.2, -1, 1)
  s.place('hogwarts-ldraw-92950', 'lego-19', 37, 7.2, -1, 1)

  // plateRect tiles even dimensions. Finish the odd-width thresholds
  // separately to preserve all existing road IDs, then complete the
  // missing eastbound stretch between the library and northern walk.
  s.place('plate-1x4', 'tan', -12, 0, -24, 1)
  s.place('plate-1x4', 'tan', -2, 0, -10)
  s.place('plate-1x4', 'tan', 10, 0, -24, 1)
  s.place('tile-1x6', 'tan', -2, 0, 17)
  s.place('plate-1x4', 'tan', -34, 0, 15)
  s.plateRect(-11, -3, -24, -20, 0, 'tan')
  s.place('plate-1x4', 'tan', -3, 0, -24, 1)

  return s.bricks
}

// ---------------------------------------------------------------------------
// Public deterministic BuildPlan entry point

export const buildHarryPotterMapPlan = (locale: Locale = 'zh-CN'): BuildPlan => {
  const zh = locale === 'zh-CN'

  const hut = buildHagridHut()
  const potions = buildPotionsDungeon()
  const hallRoof = buildHallRoof()
  const builders: Record<HarryPotterStructureId, () => PlacedBrick[]> = {
    'struct-great-hall': () => [...buildGreatHall(), ...hallRoof],
    'struct-library-tower': buildLibraryTower,
    'struct-potions-dungeon': () => potions.bricks,
    'struct-quidditch-pitch': buildQuidditchPitch,
    'struct-hagrid-hut': () => hut.bricks,
    'struct-forbidden-corridor': buildForbiddenCorridor,
    'struct-forbidden-gate': buildForbiddenGate,
    'struct-trapdoor-seal': buildTrapdoorSeal,
    'struct-trapdoor-shaft': buildTrapdoorShaft,
    'struct-wizard-chess': buildWizardChess,
    'struct-flame-barrier': buildFlameBarrier,
    'struct-mirror-chamber': buildMirrorChamber,
  }

  const allBricks: PlacedBrick[] = []
  const structures: BrickStructure[] = []
  const steps: BuildStep[] = []

  for (const spec of HP_STRUCTURE_SPECS) {
    const pieceList = builders[spec.id]()
    const brickIds = pieceList.map((brick) => brick.id)
    allBricks.push(...pieceList)
    structures.push({
      id: spec.id,
      name: zh ? spec.nameZh : spec.nameEn,
      description: zh ? spec.descriptionZh : spec.descriptionEn,
      brickIds,
      ...(spec.id === 'struct-great-hall' ? { roofBrickIds: hallRoof.map(b => b.id) } : {}),
      ...(spec.id === 'struct-hagrid-hut' ? { roofBrickIds: hut.roofBrickIds } : {}),
      ...(spec.id === 'struct-potions-dungeon' ? { roofBrickIds: potions.roofBrickIds } : {}),
    })
    steps.push({
      id: `step-${spec.id}`,
      title: zh ? `搭建${spec.nameZh}` : `Build ${spec.nameEn}`,
      description: zh ? spec.descriptionZh : spec.descriptionEn,
      brickIds,
    })
  }

  const roadBricks = buildHogwartsRoadsAndPassages()
  allBricks.push(...roadBricks)
  steps.push({
    id: 'step-hp-roads',
    title: zh ? '铺设霍格沃茨主干道与火焰门槛拱廊' : 'Lay Hogwarts Roads & Flame Threshold Passage',
    description: zh
      ? '铺设连接大礼堂、图书馆、魔药教室、魁地奇球场、海格小屋与禁区的石道，并封闭火焰门槛两侧墙体。'
      : 'Lay connecting stone corridors across Hogwarts grounds and enclose the Flame Threshold passage.',
    brickIds: roadBricks.map((brick) => brick.id),
  })

  return {
    id: 'scenario-harry-potter-philosophers-stone-plan',
    title: zh ? '哈利·波特：霍格沃茨与魔法石' : 'Harry Potter: Hogwarts & the Philosopher’s Stone',
    prompt: zh ? '哈利·波特与魔法石霍格沃茨八大建筑群与地下闯关世界地图' : 'Hogwarts castle grounds and underground Philosopher’s Stone gauntlet map',
    source: 'template-local',
    bricks: allBricks,
    steps,
    structures,
  }
}

// ---------------------------------------------------------------------------
// Stage 3: Cast (21 characters), initial state, and 6 campaign-linked storylines
// ---------------------------------------------------------------------------

export const HP_CAMPAIGN_ID = 'hp-philosophers-stone'

export const HP_ENTITY_IDS = {
  harry: 'hp-harry',
  ron: 'hp-ron',
  hermione: 'hp-hermione',
  dumbledore: 'hp-dumbledore',
  mcgonagall: 'hp-mcgonagall',
  snape: 'hp-snape',
  quirrell: 'hp-quirrell',
  hagrid: 'hp-hagrid',
  malfoy: 'hp-malfoy',
  crabbe: 'hp-crabbe',
  neville: 'hp-neville',
  fluffy: 'hp-fluffy',
  troll: 'hp-troll',
  norbert: 'hp-norbert',
  chessQueen: 'hp-chess-queen',
  chessKnight1: 'hp-chess-knight-1',
  chessKnight2: 'hp-chess-knight-2',
  chessArcher: 'hp-chess-archer',
  shadow1: 'hp-shadow-1',
  shadow2: 'hp-shadow-2',
  forestShadow: 'hp-forest-shadow',
} as const

const makeRelationship = (
  targetEntityId: string,
  { affinity = 0, trust = 0, hostility = 0 }: { affinity?: number; trust?: number; hostility?: number },
): WorldRelationship => ({
  targetEntityId,
  affinity,
  trust,
  hostility,
  fear: 0,
  repeatedInteractionCount: 0,
  encounters: 1,
  lastEventType: 'interaction',
  updatedAtSeconds: 0,
})

const createCastEntity = (
  definitionId: string,
  spec: {
    id: string
    name: string
    description: string
    factionId: 'blue' | 'red' | 'neutral'
    x: number
    z: number
    controller?: 'rule' | 'player' | 'ai'
    maxHealth?: number
    visualScale?: number
    essential?: boolean
    spark: WorldEntity['mind']['spark']
  },
): WorldEntity => {
  const definition = worldEntityDefinitionById.get(definitionId)
  if (!definition) throw new Error(`Unknown Harry Potter entity definition: ${definitionId}`)
  const entity = createWorldEntity(definition, {
    id: spec.id,
    decisionKey: spec.id,
    name: spec.name,
    description: spec.description,
    factionId: spec.factionId,
    controller: spec.controller ?? 'rule',
    transform: { x: spec.x, y: 0, z: spec.z, rotationRadians: 0 },
  })
  if (spec.maxHealth !== undefined) {
    entity.maxHealth = spec.maxHealth
    entity.health = spec.maxHealth
  }
  if (spec.visualScale !== undefined) entity.visualScale = spec.visualScale
  if (spec.essential) entity.essential = true
  entity.mind.spark = spec.spark
  return entity
}

const buildHarryPotterCast = (locale: Locale): WorldEntity[] => {
  const zh = locale === 'zh-CN'
  const E = HP_ENTITY_IDS
  return [
    createCastEntity('gryffindor-wizard', {
      id: E.harry,
      name: zh ? '哈利·波特' : 'Harry Potter',
      description: zh ? '初入霍格沃茨的格兰芬多一年级新生，察觉古灵阁失窃与四楼禁区的秘密，决意守护魔法石。' : 'First-year Gryffindor student determined to uncover the secret behind the third-floor corridor and protect the Philosopher’s Stone.',
      factionId: 'blue',
      controller: 'player',
      x: 0, z: 2,
      essential: true,
      spark: {
        motive: zh ? '查明魔法石真相并阻止黑魔法染指霍格沃茨' : 'Uncover the truth of the Philosopher’s Stone and protect Hogwarts.',
        temperament: zh ? '勇敢执着、重情重义' : 'Brave, loyal, and headstrong.',
        voice: zh ? '直率坚定' : 'Earnest and direct.',
        initiative: 0.85,
      },
    }),
    createCastEntity('gryffindor-wizard', {
      id: E.ron,
      name: zh ? '罗恩·韦斯莱' : 'Ron Weasley',
      description: zh ? '哈利最好的格兰芬多挚友，精通巫师棋，关键时刻敢于以己为棋子替伙伴开路。' : 'Harry’s loyal Gryffindor best friend and gifted wizard’s chess strategist.',
      factionId: 'blue',
      x: -4, z: 1,
      essential: true,
      spark: { motive: zh ? '与哈利并肩闯关、在棋盘上护住同伴' : 'Stand by Harry and win the giant chess match.', temperament: zh ? '热忱仗义、偶有急躁' : 'Loyal, warm, and quick-tempered.', voice: zh ? '爽朗带笑' : 'Lively and candid.', initiative: 0.7 },
    }),
    createCastEntity('scholar-witch', {
      id: E.hermione,
      name: zh ? '赫敏·格兰杰' : 'Hermione Granger',
      description: zh ? '博闻强记的格兰芬多女巫，擅长魔咒治疗与逻辑推理，能解开火焰门槛的魔药谜题。' : 'Brilliant young witch skilled in protective charms, healing, and logic puzzles.',
      factionId: 'blue',
      x: -26, z: -20,
      essential: true,
      spark: { motive: zh ? '以知识与冷静头脑化解校园危机、护住同伴安全' : 'Solve mysteries with logic and keep her friends alive.', temperament: zh ? '严谨聪慧、外冷内热' : 'Studious, sharp, and fiercely caring.', voice: zh ? '清晰笃定' : 'Crisp and articulate.', initiative: 0.72 },
    }),
    createCastEntity('archmage', {
      id: E.dumbledore,
      name: zh ? '阿不思·邓布利多' : 'Albus Dumbledore',
      description: zh ? '霍格沃茨校长，智慧深邃的白袍大法师，在开场发出禁区警告并于危急关头施展凤凰烈焰救援。' : 'Headmaster of Hogwarts whose wisdom and Phoenix magic watch over the school.',
      factionId: 'blue',
      x: 0, z: -6,
      essential: true,
      spark: { motive: zh ? '引导年轻巫师成长并在生死关头护佑霍格沃茨' : 'Guide young wizards and safeguard Hogwarts in its hour of need.', temperament: zh ? '慈祥睿智、深不可测' : 'Serene, whimsical, and commanding.', voice: zh ? '温和悠远' : 'Gentle and resonant.', initiative: 0.55 },
    }),
    createCastEntity('mage', {
      id: E.mcgonagall,
      name: zh ? '米勒娃·麦格' : 'Minerva McGonagall',
      description: zh ? '严厉而公正的副校长兼格兰芬多院长，万圣节巨怪闯入城堡时亲自坐镇应急救援。' : 'Stern yet fair Deputy Headmistress who oversees student safety during the Halloween troll crisis.',
      factionId: 'blue',
      x: -4, z: -6,
      essential: true,
      spark: { motive: zh ? '维护校规与学生安危' : 'Uphold school order and protect every student.', temperament: zh ? '严明果决' : 'Strict, composed, and protective.', voice: zh ? '利落威严' : 'Crisp and authoritative.', initiative: 0.6 },
    }),
    createCastEntity('potions-master', {
      id: E.snape,
      name: zh ? '西弗勒斯·斯内普' : 'Severus Snape',
      description: zh ? '深居魔药地牢的冷峻教授，表面处处针对哈利，暗中却念反咒保护他并提防奇洛。' : 'Forbidding Potions Master who secretly counter-curses threats against Harry and watches Quirrell.',
      factionId: 'neutral',
      x: -31, z: 0,
      essential: true,
      spark: { motive: zh ? '暗中护住哈利并盯紧窥伺魔法石的真正内鬼' : 'Quietly shield Harry and thwart the true thief of the Stone.', temperament: zh ? '冷峻刻薄、深藏不露' : 'Severe, sarcastic, and guarded.', voice: zh ? '低沉缓慢' : 'Low, deliberate drawl.', initiative: 0.58 },
    }),
    createCastEntity('dark-wizard', {
      id: E.quirrell,
      name: zh ? '奇洛教授' : 'Professor Quirrell',
      description: zh ? '戴着紫色缠头巾、表面怯懦结巴的黑魔法防御术教授，暗中为黑魔王谋取魔法石。' : 'Nervous turbaned professor hiding dark magic and a secret scheme for the Philosopher’s Stone.',
      factionId: 'neutral',
      x: 6, z: -3,
      essential: true,
      spark: { motive: zh ? '瞒天过海潜入魔镜圣殿夺取魔法石' : 'Slip past every defense to seize the Stone at the Mirror of Erised.', temperament: zh ? '表怯内狠、诡谲多变' : 'Timid facade hiding ruthless ambition.', voice: zh ? '时而结巴时而阴冷' : 'Stammering turned cold and sharp.', initiative: 0.62 },
    }),
    createCastEntity('knight', {
      id: E.hagrid,
      name: zh ? '鲁伯·海格' : 'Rubeus Hagrid',
      description: zh ? '身形魁梧（1.3 倍身高）的霍格沃茨猎场看守，心地赤诚却总在不经意间漏出 713 号金库与路威的秘密。' : 'Warm-hearted half-giant Keeper of Keys who guards Hogwarts grounds and inadvertently drops vital clues.',
      factionId: 'blue',
      x: -25, z: 22,
      maxHealth: 220,
      visualScale: 1.3,
      essential: true,
      spark: { motive: zh ? '照看神奇生物并守护哈利成长' : 'Care for magical creatures and look out for Harry.', temperament: zh ? '憨厚热心、藏不住话' : 'Big-hearted, loyal, and blurting.', voice: zh ? '洪亮朴实' : 'Booming and warm.', initiative: 0.65 },
    }),
    createCastEntity('mage', {
      id: E.malfoy,
      name: zh ? '德拉科·马尔福' : 'Draco Malfoy',
      description: zh ? '骄傲刻薄的斯莱特林一年级生，在魁地奇球场上屡屡挑衅哈利。' : 'Haughty Slytherin rival who taunts Harry on the Quidditch pitch.',
      factionId: 'neutral',
      x: 2, z: 24,
      essential: true,
      spark: { motive: zh ? '在学院竞争中压过哈利一头' : 'Outshine and provoke Harry at every turn.', temperament: zh ? '傲慢挑衅' : 'Snide and competitive.', voice: zh ? '轻蔑拖腔' : 'Drawling and smug.', initiative: 0.62 },
    }),
    createCastEntity('pikeman', {
      id: E.crabbe,
      name: zh ? '文森特·克拉布' : 'Vincent Crabbe',
      description: zh ? '形影不离的斯莱特林跟班，在球场替马尔福助威。' : 'Stout Slytherin follower backing up Malfoy on the pitch.',
      factionId: 'neutral',
      x: 5, z: 25,
      spark: { motive: zh ? '替马尔福撑腰' : 'Back up Malfoy.', temperament: zh ? '木讷粗壮' : 'Blunt and burly.', voice: zh ? '闷声闷气' : 'Gruff.', initiative: 0.4 },
    }),
    createCastEntity('knight', {
      id: E.neville,
      name: zh ? '纳威·隆巴顿' : 'Neville Longbottom',
      description: zh ? '腼腆善良却在关键时刻敢于挺身而出的格兰芬多同窗，见证学院杯的荣光。' : 'Shy yet courageous Gryffindor classmate who cheers the trio at the House Cup feast.',
      factionId: 'blue',
      x: -5, z: 4,
      spark: { motive: zh ? '鼓起勇气守护格兰芬多的荣誉' : 'Find the courage to stand up for his friends.', temperament: zh ? '温厚怯懦而坚韧' : 'Gentle yet quietly brave.', voice: zh ? '轻声诚恳' : 'Soft and earnest.', initiative: 0.45 },
    }),
    createCastEntity('cerberus', {
      id: E.fluffy,
      name: zh ? '三头犬路威' : 'Fluffy',
      description: zh ? '海格饲养的三头巨犬，忠实守卫四楼禁区活板门，唯独一听音乐便会沉沉睡去。' : 'Hagrid’s gigantic three-headed hound guarding the trapdoor—instantly lulled to sleep by music.',
      factionId: 'red',
      x: 24, z: -22,
      spark: { motive: zh ? '看守活板门不让任何闯入者靠近' : 'Guard the trapdoor against every intruder.', temperament: zh ? '凶猛警觉、嗜听乐声' : 'Ferocious yet calmed by music.', voice: zh ? '三重低吼' : 'Threefold growl.', initiative: 0.7 },
    }),
    createCastEntity('mountain-troll', {
      id: E.troll,
      name: zh ? '万圣节山地巨怪' : 'Halloween Mountain Troll',
      description: zh ? '万圣节潜入霍格沃茨西北廊道的灰绿巨怪，挥舞原木棒槌横冲直撞。' : 'Hulking gray-green troll loose in the northwest corridor on Halloween night.',
      factionId: 'red',
      x: -16, z: -12,
      spark: { motive: zh ? '挥棒砸碎眼前一切动静' : 'Smash everything in the corridor.', temperament: zh ? '暴躁迟钝' : 'Dim-witted and violent.', voice: zh ? '沉闷咆哮' : 'Heavy grunt.', initiative: 0.72 },
    }),
    createCastEntity('dragon', {
      id: E.norbert,
      name: zh ? '幼龙诺伯' : 'Norbert the Baby Dragon',
      description: zh ? '海格偷偷孵化的挪威脊背龙幼崽，在南瓜田里喷着小火星。' : 'Hagrid’s newly hatched Norwegian Ridgeback dragon puffing sparks in the pumpkin patch.',
      factionId: 'neutral',
      x: -33, z: 26,
      essential: true,
      spark: { motive: zh ? '好奇探索南瓜田并亲近温柔的访客' : 'Snort tiny sparks and greet gentle visitors.', temperament: zh ? '顽皮活泼' : 'Playful and fiery.', voice: zh ? '稚嫩龙吟' : 'Squeaky hiss.', initiative: 0.5 },
    }),
    createCastEntity('golem', {
      id: E.chessQueen,
      name: zh ? '巫师棋白皇后' : 'White Chess Queen',
      description: zh ? '麦格教授变形而成的巨型白石皇后棋子，镇守棋盘东侧阻挡闯关者。' : 'Towering animated stone White Queen commanding the giant chessboard.',
      factionId: 'red',
      x: 29, z: 2,
      spark: { motive: zh ? '按棋规击碎所有企图越过棋盘的挑战者' : 'Crush any challenger crossing the board.', temperament: zh ? '冷酷无情' : 'Relentless and stony.', voice: zh ? '石块轰鸣' : 'Grinding stone.', initiative: 0.75 },
    }),
    createCastEntity('knight', {
      id: E.chessKnight1,
      name: zh ? '白骑士·左' : 'White Chess Knight I',
      description: zh ? '镇守棋盘北侧翼的白石骑士棋子。' : 'Animated stone knight guarding the northern flank of the chessboard.',
      factionId: 'red',
      x: 24, z: -2,
      spark: { motive: zh ? '拱卫白皇后截击闯关者' : 'Protect the White Queen.', temperament: zh ? '刻板冷硬' : 'Rigid.', voice: zh ? '石甲铿锵' : 'Clanking stone.', initiative: 0.65 },
    }),
    createCastEntity('knight', {
      id: E.chessKnight2,
      name: zh ? '白骑士·右' : 'White Chess Knight II',
      description: zh ? '镇守棋盘南侧翼的白石骑士棋子。' : 'Animated stone knight guarding the southern flank of the chessboard.',
      factionId: 'red',
      x: 24, z: 6,
      spark: { motive: zh ? '夹击步入棋盘的挑战者' : 'Flank challengers on the board.', temperament: zh ? '刻板冷硬' : 'Rigid.', voice: zh ? '石甲铿锵' : 'Clanking stone.', initiative: 0.65 },
    }),
    createCastEntity('archer', {
      id: E.chessArcher,
      name: zh ? '白主教' : 'White Chess Bishop',
      description: zh ? '列阵棋盘后排的远程白石主教棋子。' : 'Ranged stone bishop covering the back rank of the chessboard.',
      factionId: 'red',
      x: 30, z: -2,
      spark: { motive: zh ? '远程封锁棋盘斜线' : 'Control the diagonals from afar.', temperament: zh ? '冷静精准' : 'Calculating.', voice: zh ? '清脆石响' : 'Sharp crack.', initiative: 0.65 },
    }),
    createCastEntity('skeleton', {
      id: E.shadow1,
      name: zh ? '魔镜暗影卫·甲' : 'Mirror Shadow Guard I',
      description: zh ? '奇洛在厄里斯魔镜圣殿召唤的黑魔法暗影侍卫。' : 'Dark-magic shadow construct summoned by Quirrell inside the Mirror Chamber.',
      factionId: 'red',
      x: 47, z: -2,
      spark: { motive: zh ? '围攻干扰魔镜仪式的闯入者' : 'Overwhelm anyone disrupting the Mirror.', temperament: zh ? '阴冷疯狂' : 'Relentless.', voice: zh ? '嘶哑低语' : 'Rasping hiss.', initiative: 0.7 },
    }),
    createCastEntity('skeleton', {
      id: E.shadow2,
      name: zh ? '魔镜暗影卫·乙' : 'Mirror Shadow Guard II',
      description: zh ? '护卫奇洛南翼的黑魔法暗影侍卫。' : 'Second dark shadow guard flanking Quirrell before the Mirror.',
      factionId: 'red',
      x: 47, z: 6,
      spark: { motive: zh ? '阻止哈利逼近奇洛' : 'Keep Harry away from Quirrell.', temperament: zh ? '阴冷疯狂' : 'Relentless.', voice: zh ? '嘶哑低语' : 'Rasping hiss.', initiative: 0.7 },
    }),
    createCastEntity('skeleton', {
      id: E.forestShadow,
      name: zh ? '禁林黑袍暗影' : 'Forbidden Forest Shadow',
      description: zh ? '徘徊于禁林深处空地的神秘黑袍暗影，散发着诡异的黑魔法寄生气息。' : 'Cloaked dark figure haunting the Forbidden Forest clearing, radiating a parasitic dark-magic aura.',
      factionId: 'red',
      x: -36, z: 30,
      spark: { motive: zh ? '驱离误入禁林空地的目击者' : 'Drive away witnesses in the clearing.', temperament: zh ? '幽暗暴戾' : 'Eerie and hostile.', voice: zh ? '阴风呼啸' : 'Chilling whisper.', initiative: 0.72 },
    }),
  ]
}

const buildHarryPotterStorylines = (locale: Locale): WorldScenarioRuntime[] => {
  const zh = locale === 'zh-CN'
  const E = HP_ENTITY_IDS
  const partyName = zh ? '格兰芬多铁三角' : 'Gryffindor Trio'

  const grantHpClue = (id: string, textZh: string, textEn: string, tags: string[]): WorldScenarioAction => ({
    type: 'grant-clue',
    entityId: E.harry,
    clue: { id, text: zh ? textZh : textEn, kind: 'fact', confidence: 1, tags },
  })
  // These cuts cross walls or start at a free-roaming actor, not a clear flight lane.
  // Keep the actual landing immediate. Each node owns its editable effect lists.
  const cut = (
    durationSeconds: number,
    departureEffects: WorldTeleportAnimation['departureEffects'],
    arrivalEffects: WorldTeleportAnimation['arrivalEffects'],
  ): WorldTeleportAnimation => ({
    path: 'instant', durationSeconds, easing: 'ease-in-out',
    departureEffects, travelEffects: [], arrivalEffects,
  })
  // The hall returns reset teachers in the same beat. Only the party leads the cue.
  const hallReturn = () => ({
    includeParty: true, suppressAreaEvents: true,
    animation: cut(2.4, ['mist', 'fade'], ['spark', 'fade']),
  })
  const teleportPoint = (
    entityId: string,
    x: number,
    z: number,
    options: { animation?: WorldTeleportAnimation; includeParty?: boolean; suppressAreaEvents?: boolean } = {},
  ): WorldScenarioAction => ({
    type: 'teleport',
    entityId,
    target: { kind: 'waypoint', id: `point:${x},0,${z}` },
    ...options,
  })

  // -------------------------------------------------------------------------
  // 1. Main storyline: hp-main-stone (10 milestones: hp-m1 .. hp-m10, 3 endings)
  // -------------------------------------------------------------------------
  const buildMainGraph = () => {
    const g = scenarioGraph()

    const m1 = g.wait('hp-m1', {
      warn: { label: zh ? '聆听邓布利多开学警告' : 'Speak with Dumbledore', value: talkTo(E.harry, E.dumbledore) },
    }, {
      title: zh ? '礼堂晚宴起疑' : 'Start-of-Term Warning',
      description: zh ? '在大礼堂高台与邓布利多校长交谈，听取关于四楼禁区的警告。' : 'Speak with Headmaster Dumbledore at the staff dais to hear the third-floor warning.',
    })

    const m2 = g.wait('hp-m2', {
      vault: { label: zh ? '向海格打听古灵阁传闻' : 'Ask Hagrid about Gringotts', value: talkTo(E.harry, E.hagrid) },
    }, {
      title: zh ? '古灵阁失窃传闻' : 'Gringotts Vault 713',
      description: zh ? '南下前往海格小屋庭院与海格交谈，打听古灵阁 713 号金库包裹的下落。' : 'Visit Hagrid at his hut yard to ask about the package from Vault 713.',
    })

    const m3 = g.wait('hp-m3', {
      research: {
        label: zh ? '前往图书馆查阅尼可·勒梅' : 'Research Nicolas Flamel in the Library',
        value: enters(E.harry, 'hp-area-library', {
          conditions: { mode: 'all', conditions: [hasClue(E.harry, 'hp-clue-vault-713')] },
        }),
      },
    }, {
      title: zh ? '图书馆查尼可·勒梅' : 'Research Nicolas Flamel',
      description: zh ? '步入西北图书馆查阅资料，揭开尼可·勒梅与魔法石的关联。' : 'Enter the northwest Library to uncover the link between Nicolas Flamel and the Philosopher’s Stone.',
    })

    const m4 = g.wait('hp-m4', {
      trusted: {
        label: zh ? '带着黑咒线索对质斯内普' : 'Confront Snape with the Quidditch hex clue',
        value: talkTo(E.harry, E.snape, {
          conditions: {
            mode: 'all',
            conditions: [hasClue(E.harry, 'hp-clue-flamel'), hasClue(E.harry, 'hp-clue-quidditch-hex')],
          },
        }),
      },
      default: {
        label: zh ? '前往魔药地牢对质斯内普' : 'Confront Snape in the Potions Dungeon',
        value: talkTo(E.harry, E.snape, {
          conditions: { mode: 'all', conditions: [hasClue(E.harry, 'hp-clue-flamel')] },
        }),
      },
    }, {
      title: zh ? '对质斯内普' : 'Confront Professor Snape',
      description: zh ? '前往西侧魔药地下教室质问斯内普；若已查明魁地奇看台黑咒，可解开误会赢得他的信任。' : 'Confront Snape in the Potions Dungeon; bringing the Quidditch hex clue clears the misunderstanding.',
    })

    const m5 = g.wait('hp-m5', {
      music: {
        label: zh ? '经西门外庭，进廊后为路威奏乐' : 'Follow the west courtyard path, then play to Fluffy in the corridor',
        value: talkTo(E.harry, E.fluffy, {
          conditions: { mode: 'all', conditions: [
            hasClue(E.harry, 'hp-clue-fluffy-music'),
            { type: 'in-area', entityId: E.harry, areaId: 'hp-area-forbidden-forecourt' },
          ] },
        }),
      },
      fight: {
        label: zh ? '力战突破三头犬路威' : 'Defeat Fluffy in combat',
        value: defeated(E.fluffy),
      },
    }, {
      title: zh ? '闯入四楼禁区' : 'Past the Three-Headed Hound',
      description: zh ? '带笛先到禁区西门外庭，再进入西廊奏乐；也可以直接与路威交战。' : 'With the music clue, follow the courtyard walk to the west gate, then play in the corridor. You can also fight past Fluffy.',
    })

    const m6 = g.wait('hp-m6', {
      ronSacrifice: {
        label: zh ? '罗恩指挥弃子将军' : 'Ron’s chess sacrifice',
        value: enters(E.harry, 'hp-area-chess-entry', {
          conditions: { mode: 'all', conditions: [{ type: 'party-member', entityId: E.ron, status: 'active' }] },
        }),
      },
      bruteForce: {
        label: zh ? '击碎巫师棋白皇后' : 'Defeat the White Chess Queen',
        value: defeated(E.chessQueen),
      },
    }, {
      title: zh ? '突破巫师棋盘' : 'The Giant Wizard’s Chessboard',
      description: zh ? '沿活板门竖井进入巫师棋盘大厅：罗恩在队时可步入北门以弃子战术破阵，否则须强攻白皇后。' : 'Descend the Trapdoor Shaft into the Chess Hall; with Ron in your party, enter the north gate for his sacrifice play, or smash the White Queen.',
    })

    const m7 = g.wait('hp-m7', {
      hermionePuzzle: {
        label: zh ? '赫敏解开魔药火焰谜题' : 'Hermione solves the potion riddle',
        value: enters(E.harry, 'hp-area-flame-front', {
          conditions: { mode: 'all', conditions: [{ type: 'party-member', entityId: E.hermione, status: 'active' }] },
        }),
      },
      bruteForce: {
        label: zh ? '强行冲过魔法火焰门槛' : 'Force through the Flame Barrier',
        value: enters(E.harry, 'hp-area-flame-front'),
      },
    }, {
      title: zh ? '魔药火焰门槛' : 'Threshold of Magical Flames',
      description: zh ? '站到棋盘大厅东侧火焰门槛前：赫敏在队可无伤破解逻辑魔药谜题，否则须冒灼伤硬闯。' : 'Approach the Flame Barrier—Hermione solves the logic riddle unscathed, otherwise Harry braves the flames.',
    })

    const m8 = g.wait('hp-m8', {
      parasiteSnape: {
        label: zh ? '揭穿黑魔法寄生并迎斯内普驰援' : 'Expose Quirrell with Snape’s aid',
        value: talkTo(E.harry, E.quirrell, {
          conditions: {
            mode: 'all',
            conditions: [hasClue(E.harry, 'hp-clue-dark-parasite'), hasClue(E.harry, 'hp-clue-snape-trusted')],
          },
        }),
      },
      parasiteOnly: {
        label: zh ? '揭穿奇洛头巾下的黑魔法寄生' : 'Expose the dark parasite',
        value: talkTo(E.harry, E.quirrell, {
          conditions: { mode: 'all', conditions: [hasClue(E.harry, 'hp-clue-dark-parasite')] },
        }),
      },
      default: {
        label: zh ? '在厄里斯魔镜前质问奇洛' : 'Confront Quirrell before the Mirror',
        value: talkTo(E.harry, E.quirrell),
      },
    }, {
      title: zh ? '厄里斯魔镜的真相' : 'Truth of the Mirror of Erised',
      description: zh ? '步入厄里斯魔镜圣殿与祭坛前的奇洛对质，揭开真正幕后黑手的面具。' : 'Confront Quirrell before the Mirror of Erised to unmask the true mastermind.',
    })

    const m9 = g.wait('hp-m9', {
      phoenixRescue: {
        label: zh ? '危急时刻·邓布利多凤凰救援' : 'Phoenix Rescue by Dumbledore',
        value: healthBelow(E.harry, 0.35, {
          alternatives: [
            leaves(E.harry, 'hp-area-mirror-chamber'),
            {
              eventType: 'damage',
              targetId: E.harry,
              conditions: { mode: 'all', conditions: [{ type: 'health-ratio', entityId: E.harry, comparison: 'lte', value: 0.35 }] },
            },
            downed(E.harry),
          ],
        }),
      },
      trioVictory: {
        label: zh ? '铁三角并肩击败奇洛' : 'Trio defeats Quirrell together',
        value: defeated(E.quirrell, {
          conditions: {
            mode: 'all',
            conditions: [
              { type: 'party-member', entityId: E.ron, status: 'active' },
              { type: 'party-member', entityId: E.hermione, status: 'active' },
              { type: 'entity-downed', entityId: E.ron, downed: false },
              { type: 'entity-downed', entityId: E.hermione, downed: false },
            ],
          },
        }),
      },
      soloVictory: {
        label: zh ? '正面击败奇洛夺回魔法石' : 'Defeat Quirrell for the Stone',
        value: defeated(E.quirrell),
      },
    }, {
      title: zh ? '魔法石终极决战' : 'Final Battle for the Philosopher’s Stone',
      description: zh ? '击败黑魔法师奇洛夺回魔法石；若罗恩与赫敏全员在队且未倒地将达成铁三角完胜，若哈利危急则触发凤凰救援。' : 'Defeat Quirrell to save the Stone—keep Ron and Hermione upright for the Trio Victory, or trigger Dumbledore’s rescue if critically wounded.',
    })

    const m10 = g.wait('hp-m10', {
      feast: { label: zh ? '参加学院杯庆典' : 'Attend the House Cup Feast', value: talkTo(E.harry, E.dumbledore) },
    }, {
      title: zh ? '学院杯庆典' : 'House Cup Celebration',
      description: zh ? '回到大礼堂高台与邓布利多交谈，见证学年终章的学院杯颁奖。' : 'Speak with Dumbledore at the Great Hall dais for the House Cup ceremony.',
    })

    // --- Wiring m1 -> m2 -> m3 ---
    g.chain(g.start('hp-main-start'), m1)
    g.chain(
      g.port(m1, 'warn'),
      g.say('hp-m1-say', [
        [E.dumbledore, zh ? '欢迎来到霍格沃茨。我必须严肃提醒大家：今年四楼右侧禁区走廊严禁任何人踏足——除非你想死得非常惨痛。' : 'Welcome to Hogwarts. I must warn you all: the third-floor corridor on the right-hand side is strictly out of bounds to everyone who does not wish to die a painful death.'],
        [E.harry, zh ? '四楼禁区里究竟藏着什么……或许该去问问海格。' : 'What on earth is hidden in that corridor… Maybe Hagrid knows something.'],
      ]),
      g.act('hp-m1-story', story(zh ? '开学警告' : 'Start-of-Term Warning', zh ? '邓布利多在开学晚宴上郑重宣布四楼走廊列为禁区，哈利隐隐感到其中暗藏玄机。' : 'Dumbledore declares the third-floor corridor off-limits at the welcoming feast.')),
      m2,
    )

    g.chain(
      g.port(m2, 'vault'),
      g.say('hp-m2-say', [
        [E.hagrid, zh ? '古灵阁失窃？别胡思乱想，哈利！713 号金库里的那件东西早就让我替邓布利多接回霍格沃茨了——哎呀，我可什么都不该说的！' : 'Gringotts break-in? Don’t worry, Harry—whatever was in Vault 713 was already brought safely here to Hogwarts… Blimey, I shouldn’t have said that!'],
      ]),
      g.acts('hp-m2-act', [
        grantHpClue('hp-clue-vault-713', '古灵阁 713 号金库的神秘包裹已由海格护送至霍格沃茨。', 'The mysterious package from Gringotts Vault 713 was moved to Hogwarts.', ['713金库']),
        { type: 'adjust-relationship', fromId: E.hagrid, toId: E.harry, affinityDelta: 10, reason: zh ? '在小屋畅谈古灵阁秘闻' : 'Chatted with Hagrid at his hut' },
      ]),
      m3,
    )

    g.chain(
      g.port(m3, 'research'),
      g.say('hp-m3-say', [
        [E.harry, zh ? '找到了！尼可·勒梅是唯一已知的魔法石制造者——那块石头能点石成金，还能让人长生不老！' : 'Found it! Nicolas Flamel is the only known maker of the Philosopher’s Stone—the elixir of life itself!'],
      ]),
      g.acts('hp-m3-act', [
        grantHpClue('hp-clue-flamel', '尼可·勒梅的魔法石正藏于霍格沃茨四楼禁区的层层机关之下。', 'Nicolas Flamel’s Philosopher’s Stone is hidden beneath the third-floor corridor.', ['尼可勒梅', '魔法石']),
        show({ kind: 'entity', id: E.fluffy }),
        { type: 'issue-command', entityId: E.fluffy, command: { type: 'guard', target: { kind: 'waypoint', id: 'point:24,0,-22' } } },
        story(zh ? '魔法石的秘密' : 'Secret of the Stone', zh ? '图书馆典籍揭开了尼可·勒梅与魔法石的真相，四楼禁区背后已传来三头巨犬的低吼。' : 'Library records reveal the Philosopher’s Stone as Fluffy takes up guard behind the Forbidden Gate.'),
      ]),
      m4,
    )

    // --- Wiring m4 (trusted vs default -> shared open Forbidden Gate -> m5) ---
    const m4OpenGate = g.act('hp-m4-open-gate', hide({ kind: 'structure', id: 'struct-forbidden-gate' }))
    g.link(m4OpenGate, m5)
    g.chain(
      g.port(m4, 'trusted'),
      g.say('hp-m4-trusted-say', [
        [E.harry, zh ? '斯内普教授，魁地奇看台上有人对我的扫帚念咒——那是您在念反咒，对吗？' : 'Professor Snape, someone jinxed my broom at the Quidditch stands—you were casting the counter-curse, weren’t you?'],
        [E.snape, zh ? '总算还不是彻底糊涂，波特。睁大眼睛看清楚真正窥伺禁区的人是谁吧。' : 'At least you are not entirely blind, Potter. Watch closely who truly covets what lies behind that door.'],
      ]),
      g.acts('hp-m4-trusted-act', [
        grantHpClue('hp-clue-snape-trusted', '斯内普澄清自己在魁地奇看台念的是保护哈利的反咒，暗中警惕真正内鬼。', 'Snape confirmed he cast the counter-curse to protect Harry and stands ready to intervene.', ['斯内普信任']),
        { type: 'adjust-relationship', fromId: E.snape, toId: E.harry, trustDelta: 30, reason: zh ? '识破黑咒误会赢得斯内普信任' : 'Cleared the Quidditch hex misunderstanding' },
      ]),
      m4OpenGate,
    )
    g.chain(
      g.port(m4, 'default'),
      g.say('hp-m4-default-say', [
        [E.snape, zh ? '少把鼻子伸到不该管的事情里，波特。四楼禁区的大门一旦推开，后果自负。' : 'Keep your nose out of matters beyond you, Potter. Should that third-floor gate open, you are on your own.'],
      ]),
      m4OpenGate,
    )

    // --- Wiring m5 (music vs fight -> shared open Trapdoor & spawn Chess pieces -> m6) ---
    const m5Unlock = g.acts('hp-m5-unlock', [
      hide({ kind: 'structure', id: 'struct-trapdoor-seal' }),
      show({ kind: 'entity', id: E.chessQueen }),
      { type: 'issue-command', entityId: E.chessQueen, command: { type: 'guard', target: { kind: 'waypoint', id: 'point:29,0,2' } } },
      show({ kind: 'entity', id: E.chessKnight1 }),
      { type: 'issue-command', entityId: E.chessKnight1, command: { type: 'guard', target: { kind: 'waypoint', id: 'point:24,0,-2' } } },
      show({ kind: 'entity', id: E.chessKnight2 }),
      { type: 'issue-command', entityId: E.chessKnight2, command: { type: 'guard', target: { kind: 'waypoint', id: 'point:24,0,6' } } },
      show({ kind: 'entity', id: E.chessArcher }),
      { type: 'issue-command', entityId: E.chessArcher, command: { type: 'guard', target: { kind: 'waypoint', id: 'point:30,0,-2' } } },
    ])
    g.link(m5Unlock[m5Unlock.length - 1], m6)
    g.chain(
      g.port(m5, 'music'),
      g.acts('hp-m5-music-act', [
        setFaction(E.fluffy, 'neutral'),
        { type: 'issue-command', entityId: E.fluffy, command: { type: 'stop' } },
        story(zh ? '乐声催眠路威' : 'Fluffy Lulled to Sleep', zh ? '悠扬笛声刚起，三头巨犬路威便眼皮打架、沉沉伏地睡去，脚下活板门随之敞开。' : 'At the first notes of music, Fluffy slumps into deep sleep and the trapdoor swings open.'),
      ]),
      m5Unlock[0],
    )
    g.chain(
      g.port(m5, 'fight'),
      g.act('hp-m5-fight-story', story(zh ? '强闯禁区活板门' : 'Past the Three-Headed Guard', zh ? '激战击退路威后，走廊南侧的活板门洞开，露出通往地下棋盘的竖井。' : 'With Fluffy subdued, the trapdoor opens onto the shaft descending to the giant chessboard.')),
      m5Unlock[0],
    )

    // --- Wiring m6 (ronSacrifice replace vs bruteForce -> m7) ---
    g.chain(
      g.port(m6, 'ronSacrifice'),
      g.say('hp-m6-ron-say', [
        [E.ron, zh ? '哈利，我来当骑士走这一步——白皇后吃掉我之后，你就能一步将军！别回头，继续往前冲！' : 'Harry, I’ll take the knight’s square—once the White Queen takes me, you checkmate the king! Don’t stop, keep going!'],
      ]),
      g.acts('hp-m6-ron-act', [
        hide({ kind: 'entity', id: E.chessKnight1 }),
        hide({ kind: 'entity', id: E.chessKnight2 }),
        hide({ kind: 'entity', id: E.chessArcher }),
        healthRatio(E.ron, 0.25),
      ]),
      g.delay('hp-m6-ron-delay', 2),
      g.acts('hp-m6-ron-clear', [
        hide({ kind: 'entity', id: E.chessQueen }),
        story(zh ? '罗恩弃子将军' : 'Ron’s Sacrifice Checkmate', zh ? '罗恩甘愿负伤诱出白皇后破绽，一举将死对方棋阵，通向火焰门槛的道路豁然敞开！' : 'Ron takes the blow so Harry can checkmate the board, clearing the way east to the Flame Barrier!'),
      ]),
      m7,
    )
    g.chain(
      g.port(m6, 'bruteForce'),
      g.acts('hp-m6-brute-act', [
        hide({ kind: 'entity', id: E.chessKnight1 }),
        hide({ kind: 'entity', id: E.chessKnight2 }),
        hide({ kind: 'entity', id: E.chessArcher }),
        story(zh ? '强攻破棋阵' : 'Chessboard Shattered', zh ? '白皇后石像轰然崩解，其余白石棋子随之静默退场，通向东侧火焰门槛的通道打开。' : 'The White Queen shatters and the remaining pieces fall still, opening the east passage.'),
      ]),
      m7,
    )

    // --- Wiring m7 (hermionePuzzle vs bruteForce -> shared open Flame Barrier & place neutral Quirrell -> m8) ---
    const m7Open = g.acts('hp-m7-open', [
      hide({ kind: 'structure', id: 'struct-flame-barrier' }),
      // No telltale particles before the reveal.
      teleportPoint(E.quirrell, 49, 2, { animation: cut(1, ['fade'], ['fade']) }),
    ])
    const crossedFire = g.wait('hp-m7-cross', {
      enter: { label: zh ? '穿过门槛，走进魔镜圣殿' : 'Cross the threshold into the Mirror Chamber',
        value: enters(E.harry, 'hp-area-mirror-chamber') },
    }, { title: zh ? '穿过黑火门槛' : 'Across the Black Fire' })
    // Use the remedy actually chosen at the entrance, not the party roster
    // after a save or a last-minute companion change on the far side.
    const tookPotion = g.check('hp-m7-cross-remedy', {
      safe: [passedAtLeast('hp-main-stone', 'hp-m7-hermione-rel', 1)],
    })
    g.chain(m7Open[m7Open.length - 1], crossedFire)
    g.chain(g.port(crossedFire, 'enter'), tookPotion)
    g.link(g.port(tookPotion, 'safe'), m8)
    g.link(g.port(m7, 'bruteForce'), m7Open[0])
    g.chain(
      g.port(m7, 'hermionePuzzle'),
      g.say('hp-m7-hermione-say', [
        [E.hermione, zh ? '不是魔法，是纯粹的逻辑推理！喝下最小那瓶。趁黑火退开，沿石板路走进对面的拱门！' : 'It isn’t magic—it’s pure logic! Drink from the smallest bottle. When the flames part, take the flagstones through the opposite arch!'],
      ]),
      g.act('hp-m7-hermione-rel', { type: 'adjust-relationship', fromId: E.hermione, toId: E.harry, trustDelta: 10, reason: zh ? '并肩解开火焰魔药谜题' : 'Solved the flame potion riddle together' }),
      m7Open[0],
    )
    g.chain(
      g.port(tookPotion, 'else'),
      g.acts('hp-m7-brute-act', [
        { type: 'set-health', entityId: E.harry, mode: 'damage', value: 30 },
        story(zh ? '硬闯黑火门槛' : 'Braved the Black Fire', zh ? '无人破解魔药谜题，哈利强行冲过紫黑魔法火焰，衣袍焦黑负伤，终于踏入厄里斯魔镜圣殿。' : 'Without the riddle solved, Harry dashes through the magical flames, taking burns to reach the Mirror Chamber.'),
      ]),
      m8,
    )

    // --- Wiring m8 (parasiteSnape / parasiteOnly / default -> shared Boss start -> m9) ---
    const m8BossStart = g.acts('hp-m8-boss', [
      { type: 'set-essential', entityId: E.quirrell, essential: false },
      setFaction(E.quirrell, 'red'),
      show({ kind: 'entity', id: E.shadow1 }),
      show({ kind: 'entity', id: E.shadow2 }),
      { type: 'issue-command', entityId: E.quirrell, command: { type: 'attack', target: { kind: 'entity', id: E.harry } } },
      { type: 'issue-command', entityId: E.shadow1, command: { type: 'attack', target: { kind: 'entity', id: E.harry } } },
      { type: 'issue-command', entityId: E.shadow2, command: { type: 'attack', target: { kind: 'entity', id: E.harry } } },
    ])
    g.link(m8BossStart[m8BossStart.length - 1], m9)

    // Give the player time to see Snape appear before his bubble and combat orders.
    const snapeEntrance = cut(0.9, ['fade'], ['mist', 'fade'])
    g.chain(
      g.port(m8, 'parasiteSnape'),
      g.say('hp-m8-ps-say', [
        [E.harry, zh ? '不是斯内普——是你，奇洛！我在禁林就认出了你头巾下寄生的黑魔法气息！' : 'It wasn’t Snape—it’s you, Quirrell! I recognize the dark parasite beneath your turban from the Forbidden Forest!'],
        [E.quirrell, zh ? '可恶的小鬼！既然你已识破，就别想活着走出魔镜圣殿！' : 'Wretched boy! Since you know the truth, you shall never leave this chamber alive!'],
      ]),
      g.act('hp-m8-ps-act-2', teleportPoint(E.snape, 42, 6, { animation: snapeEntrance })),
      g.delay('hp-m8-ps-arrival', snapeEntrance.durationSeconds),
      g.say('hp-m8-ps-intervene', [
        [E.snape, zh ? '奇洛，你的把戏到此为止！' : 'Your charade ends here, Quirrell!', { listenerId: E.quirrell }],
        [E.snape, zh ? '波特，退后！暗影卫交给我来牵制！' : 'Stand back, Potter! I’ll handle his shadow guards!', { listenerId: E.harry }],
      ]),
      g.act('hp-m8-ps-act-1', { type: 'set-health', entityId: E.quirrell, mode: 'damage', value: 48 }),
      g.act('hp-m8-ps-act-3', setFaction(E.snape, 'blue')),
      g.act('hp-m8-ps-act-4', { type: 'issue-command', entityId: E.snape, command: { type: 'attack', target: { kind: 'entity', id: E.shadow1 } } }),
      m8BossStart[0],
    )
    g.chain(
      g.port(m8, 'parasiteOnly'),
      g.say('hp-m8-p-say', [
        [E.harry, zh ? '原来禁林里的黑袍暗影就是你——你把黑魔法寄生在头巾之下！' : 'The shadow in the Forbidden Forest was you—harboring a dark parasite beneath that turban!'],
        [E.quirrell, zh ? '哼，就算被你识破弱点，魔法石依然属于我的主人！' : 'Even knowing my secret will not save you—the Stone belongs to my master!'],
      ]),
      g.act('hp-m8-p-dmg', { type: 'set-health', entityId: E.quirrell, mode: 'damage', value: 48 }),
      m8BossStart[0],
    )
    g.chain(
      g.port(m8, 'default'),
      g.say('hp-m8-def-say', [
        [E.quirrell, zh ? '惊讶吗，波特？大家都怀疑冷面斯内普，没人会提防结结巴巴的可怜奇洛！把魔法石交出来！' : 'Surprised, Potter? Everyone suspected Snape—no one suspected poor stuttering Quirrell! Hand over the Stone!'],
      ]),
      m8BossStart[0],
    )

    // --- Wiring m9 (3 endings locked with endStoryline: false + haltCampaign: true -> m10!) ---
    g.chain(
      g.port(m9, 'phoenixRescue'),
      g.acts('hp-m9-b-in', [
        teleportPoint(E.dumbledore, 42, 2, { animation: cut(1.2, ['spark', 'fade'], ['spark', 'mist', 'fade']) }),
        { type: 'issue-command', entityId: E.dumbledore, command: { type: 'attack', target: { kind: 'entity', id: E.quirrell } } },
      ]),
      g.delay('hp-m9-b-d1', 2.5),
      g.act('hp-m9-b-stop', setFaction(E.quirrell, 'neutral')),
      g.delay('hp-m9-b-d2', 0.5),
      g.acts('hp-m9-b-clear', [
        hide({ kind: 'entity', id: E.quirrell }),
        hide({ kind: 'entity', id: E.shadow1 }),
        hide({ kind: 'entity', id: E.shadow2 }),
        healthRatio(E.harry, 0.5),
        story(zh ? '结局 B · 凤凰救援' : 'Ending B · Phoenix Rescue', zh ? '千钧一发之际，邓布利多挥杖唤出金色凤凰烈焰击退奇洛，将伤痕累累的哈利护送回礼堂休养。' : 'At the brink of defeat, Dumbledore arrives in golden Phoenix fire, driving off Quirrell and bringing Harry safely back to the Great Hall.'),
      ]),
      g.outcome('hp-m9-b-end', 'hp-ending-phoenix-rescue', {
        title: zh ? '结局 · 凤凰救援' : 'Ending · Phoenix Rescue',
        lock: true,
        haltCampaign: true,
        endStoryline: false,
      }),
      g.delay('hp-m9-b-d3', 3),
      g.acts('hp-m9-b-return', [
        teleportPoint(E.harry, 0, 3, hallReturn()),
        teleportPoint(E.dumbledore, 0, -6),
        teleportPoint(E.snape, -31, 0),
      ]),
      m10,
    )

    g.chain(
      g.port(m9, 'trioVictory'),
      g.acts('hp-m9-c-clear', [
        hide({ kind: 'entity', id: E.shadow1 }),
        hide({ kind: 'entity', id: E.shadow2 }),
        story(zh ? '结局 C · 铁三角完胜' : 'Ending C · Triumph of the Trio', zh ? '哈利、罗恩与赫敏三人齐心协力、无一倒地，在厄里斯魔镜前彻底击败奇洛守住了魔法石！' : 'Harry, Ron, and Hermione stand unbroken together and defeat Quirrell before the Mirror of Erised!'),
      ]),
      g.outcome('hp-m9-c-end', 'hp-ending-trio-victory', {
        title: zh ? '结局 · 铁三角完胜' : 'Ending · Triumph of the Trio',
        lock: true,
        haltCampaign: true,
        endStoryline: false,
      }),
      g.delay('hp-m9-c-d3', 3),
      g.acts('hp-m9-c-return', [
        teleportPoint(E.harry, 0, 3, hallReturn()),
        teleportPoint(E.snape, -31, 0),
      ]),
      m10,
    )

    g.chain(
      g.port(m9, 'soloVictory'),
      g.acts('hp-m9-a-clear', [
        hide({ kind: 'entity', id: E.shadow1 }),
        hide({ kind: 'entity', id: E.shadow2 }),
        story(zh ? '结局 A · 正面夺石' : 'Ending A · Solo Victory', zh ? '哈利在厄里斯魔镜前顶住暗焰诅咒正面击败奇洛，成功保住了尼可·勒梅的魔法石。' : 'Standing alone before the Mirror of Erised, Harry defeats Quirrell and saves the Philosopher’s Stone.'),
      ]),
      g.outcome('hp-m9-a-end', 'hp-ending-solo-victory', {
        title: zh ? '结局 · 正面夺石' : 'Ending · Solo Victory',
        lock: true,
        haltCampaign: true,
        endStoryline: false,
      }),
      g.delay('hp-m9-a-d3', 3),
      g.acts('hp-m9-a-return', [
        teleportPoint(E.harry, 0, 3, hallReturn()),
        teleportPoint(E.snape, -31, 0),
      ]),
      m10,
    )

    // --- Wiring m10 (House Cup Celebration branches by locked outcome, never overwriting it!) ---
    const m10Check = g.check('hp-m10-outcome-check', {
      trio: [{ type: 'scenario-outcome', scenarioId: 'hp-main-stone', outcomeId: 'hp-ending-trio-victory' }],
      phoenix: [{ type: 'scenario-outcome', scenarioId: 'hp-main-stone', outcomeId: 'hp-ending-phoenix-rescue' }],
    }, { title: zh ? '学院杯庆典分支' : 'House Cup Ceremony Branch' })

    g.chain(
      g.port(m10, 'feast'),
      g.act('hp-m10-story', story(zh ? '学院杯颁奖典礼' : 'House Cup Ceremony', zh ? '学年终结晚宴在大礼堂举行，邓布利多宣布为守护魔法石的勇者颁发最后加分！' : 'At the year-end feast, Dumbledore awards last-minute House Cup points for defending the Stone!')),
      m10Check,
    )
    g.chain(
      g.port(m10Check, 'trio'),
      g.say('hp-m10-trio-say', [
        [E.dumbledore, zh ? '赫敏·格兰杰面对烈焰冷静推理，加五十分；罗恩·韦斯莱下出霍格沃茨多年来最精彩的棋局，加五十分；哈利·波特展现过人的勇气，加六十分！格兰芬多赢得学院杯！' : 'To Hermione Granger for cool logic in the face of fire—50 points! To Ron Weasley for the finest game of chess Hogwarts has seen—50 points! And to Harry Potter for pure nerve—60 points! Gryffindor wins the House Cup!'],
      ]),
    )
    g.chain(
      g.port(m10Check, 'phoenix'),
      g.say('hp-m10-phoenix-say', [
        [E.dumbledore, zh ? '魔法石已被安全销毁，哈利。你及时脱身并守住本心，同样配得上格兰芬多的掌声——好好休息吧。' : 'The Stone has been safely destroyed, Harry. Knowing when to hold firm and survive deserves Hogwarts’s gratitude—rest well.'],
      ]),
    )
    g.chain(
      g.port(m10Check, 'else'),
      g.say('hp-m10-solo-say', [
        [E.dumbledore, zh ? '哈利·波特直面黑魔法守护了魔法石，为格兰芬多赢得六十分——祝贺你们，孩子！' : 'For standing firm against dark magic to protect the Stone, 60 points to Harry Potter and Gryffindor!'],
      ]),
    )

    return g.build()
  }

  // -------------------------------------------------------------------------
  // 2. Side 2: hp-side-trio (铁三角集结: s2-1 -> s2-2 -> s2-3)
  // -------------------------------------------------------------------------
  const buildTrioGraph = () => {
    const g = scenarioGraph()
    const s21 = g.wait('hp-s2-1', {
      ron: { label: zh ? '邀请罗恩加入小队' : 'Invite Ron to join', value: talkTo(E.harry, E.ron) },
    }, { title: zh ? '邀请罗恩' : 'Recruit Ron', description: zh ? '在大礼堂红桌旁与罗恩交谈，邀他一同调查禁区。' : 'Speak with Ron at the Gryffindor table to recruit him.' })

    const s22 = g.wait('hp-s2-2', {
      hermione: {
        label: zh ? '邀请赫敏加入小队' : 'Invite Hermione to join',
        value: talkTo(E.harry, E.hermione, {
          conditions: { mode: 'all', conditions: [{ type: 'relationship', fromId: E.hermione, toId: E.harry, metric: 'affinity', comparison: 'gte', value: 35 }] },
        }),
      },
    }, { title: zh ? '邀请赫敏' : 'Recruit Hermione', description: zh ? '赢得赫敏好感（≥35，可通过万圣节巨怪支线救她直接获得）后，与她交谈邀其入队。' : 'Once Hermione’s affinity reaches 35+ (e.g. rescuing her from the troll), invite her into the party.' })

    const s23 = g.wait('hp-s2-3', {
      oath: {
        label: zh ? '结成格兰芬多铁三角誓言' : 'Swear the Trio Oath',
        value: talkTo(E.harry, E.ron, {
          conditions: { mode: 'all', conditions: [{ type: 'party-size', leaderId: E.harry, comparison: 'gte', value: 3, aliveOnly: true }] },
        }),
      },
    }, { title: zh ? '铁三角誓言' : 'Oath of the Trio', description: zh ? '三人齐聚队伍后与罗恩交谈，立下共闯地下机关的铁三角誓言。' : 'With all three together in your party, speak with Ron to swear the Trio Oath.' })

    g.chain(g.start('hp-trio-start'), s21)
    g.chain(
      g.port(s21, 'ron'),
      g.say('hp-s2-1-say', [
        [E.ron, zh ? '调查四楼禁区？算我一个！要是真有巫师棋盘，可少不了我！' : 'Investigating the third-floor corridor? Count me in!'],
      ]),
      g.acts('hp-s2-1-act', [
        { type: 'join-party', entityId: E.ron, leaderId: E.harry, partyName, status: 'active' },
        { type: 'adjust-relationship', fromId: E.ron, toId: E.harry, affinityDelta: 15, mutual: true, reason: zh ? '结伴同行' : 'Joined Harry’s quest' },
      ]),
      s22,
    )
    g.chain(
      g.port(s22, 'hermione'),
      g.say('hp-s2-2-say', [
        [E.hermione, zh ? '虽然违反校规很危险……但你们两个没有我肯定撑不过魔药谜题，我加入！' : 'Breaking school rules is risky… yet you two would never get past a logic puzzle without me. I’m in!'],
      ]),
      g.act('hp-s2-2-join', { type: 'join-party', entityId: E.hermione, leaderId: E.harry, partyName, status: 'active' }),
      s23,
    )
    g.chain(
      g.port(s23, 'oath'),
      g.acts('hp-s2-3-act', [
        story(zh ? '格兰芬多铁三角集结' : 'The Gryffindor Trio United', zh ? '哈利、罗恩与赫敏立下誓言并肩行动，三人默契与信任大增。' : 'Harry, Ron, and Hermione pledge to face the underground gauntlet together.'),
        { type: 'adjust-relationship', fromId: E.ron, toId: E.harry, trustDelta: 20, reason: zh ? '铁三角誓言' : 'Trio Oath' },
        { type: 'adjust-relationship', fromId: E.hermione, toId: E.harry, trustDelta: 20, reason: zh ? '铁三角誓言' : 'Trio Oath' },
      ]),
    )
    return g.build()
  }

  // -------------------------------------------------------------------------
  // 3. Side 3: hp-side-troll (万圣节巨怪: s3-1 -> s3-2)
  // -------------------------------------------------------------------------
  const buildTrollGraph = () => {
    const g = scenarioGraph()
    const s31 = g.wait('hp-s3-1', {
      alert: {
        label: zh ? '向麦格教授打听走廊异动' : 'Speak with Professor McGonagall',
        value: talkTo(E.harry, E.mcgonagall, {
          conditions: { mode: 'all', conditions: [{ type: 'stage-status', scenarioId: 'hp-main-stone', stageId: 'hp-m2', status: 'completed' }] },
        }),
      },
    }, { title: zh ? '走廊惊现巨怪' : 'Troll in the Corridor', description: zh ? '得知古灵阁传闻后与大礼堂高台的麦格教授交谈，获知巨怪闯入城堡。' : 'Speak with McGonagall after talking to Hagrid to hear the Halloween troll alarm.' })

    const s32 = g.wait('hp-s3-2', {
      teacherSaved: {
        label: zh ? '赫敏危急·麦格教授赶到救场' : 'McGonagall rescues Hermione',
        value: healthBelow(E.hermione, 0.3, {
          alternatives: [
            {
              eventType: 'damage',
              targetId: E.hermione,
              conditions: { mode: 'all', conditions: [{ type: 'health-ratio', entityId: E.hermione, comparison: 'lte', value: 0.3 }] },
            },
            downed(E.hermione),
          ],
        }),
      },
      defeatTroll: {
        label: zh ? '击退万圣节山地巨怪' : 'Defeat the Halloween Troll',
        value: defeated(E.troll),
      },
    }, { title: zh ? '击退山地巨怪' : 'Defeat the Mountain Troll', description: zh ? '赶往西北廊道击败山地巨怪救下被困的赫敏；若赫敏重伤，麦格教授将赶到救场。' : 'Rush to the northwest corridor to defeat the troll before Hermione falls below 30% HP.' })

    g.chain(g.start('hp-troll-start'), s31)
    g.chain(
      g.port(s31, 'alert'),
      g.say('hp-s3-1-say', [
        [E.mcgonagall, zh ? '全体学生立刻回寝室！一头山地巨怪闯进了西北廊道——糟糕，赫敏·格兰杰还在图书馆外！' : 'Students, return to your dormitories! A mountain troll is loose in the northwest corridor—and Hermione Granger is still out there!'],
      ]),
      g.acts('hp-s3-1-act', [
        teleportPoint(E.hermione, -17, -14, { animation: cut(1.2, ['fade'], ['fade']) }),
        show({ kind: 'entity', id: E.troll }),
        { type: 'issue-command', entityId: E.troll, command: { type: 'move', target: { kind: 'waypoint', id: 'point:-17,0,-13' }, engage: true } },
      ]),
      s32,
    )
    g.chain(
      g.port(s32, 'teacherSaved'),
      g.acts('hp-s3-2-b1', [
        teleportPoint(E.mcgonagall, -19, -13, { suppressAreaEvents: true }),
        healthRatio(E.hermione, 0.5),
      ]),
      // The rescue has already won this exchange. Stop the troll so
      // Hermione can stay in the corridor long enough to hear her.
      g.acts('hp-s3-2-b-contain', [
        setFaction(E.troll, 'neutral'),
        { type: 'issue-command', entityId: E.troll, command: { type: 'stop' } },
      ]),
      g.say('hp-s3-2-b-say', [
        [E.mcgonagall, zh ? '格兰杰小姐，先去礼堂歇一歇。这头巨怪交给我。' : 'Miss Granger, go to the Great Hall and rest. Leave the troll to me.', { listenerId: E.hermione }],
      ]),
      g.act('hp-s3-2-b1-3', teleportPoint(E.hermione, -4, 4, { animation: cut(1.6, ['spark', 'fade'], ['fade']) })),
      g.delay('hp-s3-2-b-d', 3),
      g.acts('hp-s3-2-b2', [
        hide({ kind: 'entity', id: E.troll }),
        teleportPoint(E.mcgonagall, -4, -6, { animation: cut(1.4, ['mist', 'fade'], ['fade']) }),
      ]),
      g.outcome('hp-s3-2-b-end', 'hp-troll-teacher-saved', { lock: true }),
    )
    g.chain(
      g.port(s32, 'defeatTroll'),
      g.acts('hp-s3-2-a-act', [
        { type: 'adjust-relationship', fromId: E.hermione, toId: E.harry, affinityDelta: 40, trustDelta: 20, reason: zh ? '万圣节廊道击败巨怪救下赫敏' : 'Saved Hermione from the Halloween troll' },
        story(zh ? '击退万圣节巨怪' : 'Halloween Troll Defeated', zh ? '哈利在西北廊道击败山地巨怪救下赫敏，彼此成为患难之交。' : 'Harry defeats the mountain troll in the corridor, forging an unbreakable friendship with Hermione.'),
      ]),
    )
    return g.build()
  }

  // -------------------------------------------------------------------------
  // 4. Side 4: hp-side-quidditch (魁地奇风波: s4-1 -> s4-2)
  // -------------------------------------------------------------------------
  const buildQuidditchGraph = () => {
    const g = scenarioGraph()
    const s41 = g.wait('hp-s4-1', {
      taunt: { label: zh ? '在魁地奇球场对峙马尔福' : 'Confront Malfoy on the pitch', value: talkTo(E.harry, E.malfoy) },
    }, { title: zh ? '球场对峙马尔福' : 'Rivalry on the Pitch', description: zh ? '前往南侧魁地奇球场与马尔福交谈。' : 'Head south to the Quidditch pitch and confront Draco Malfoy.' })

    const standsAreaId = 'hp-area-quidditch-stands'
    const atStands = [{ type: 'in-area' as const, entityId: E.harry, areaId: standsAreaId }]
    const standsCheck = g.check('hp-s4-at-stands', { inside: atStands }, {
      title: zh ? '是否已到看台前排' : 'Already at the front row?',
    })
    const s42 = g.wait('hp-s4-2', {
      hex: {
        label: zh ? '追查魁地奇看台黑咒' : 'Investigate the stands hex',
        value: enters(E.harry, standsAreaId, { conditions: { mode: 'all', conditions: atStands } }),
      },
    }, {
      title: zh ? '追查看台黑咒' : 'Curse from the Stands',
      description: zh ? '从球场走到西南边的蓝棚看台前排，看看能否辨明黑咒是从哪里来的。' : 'Walk to the front row of the blue stand on the southwest side and check where the hex might have come from.',
    })

    g.chain(g.start('hp-quid-start'), s41)
    g.chain(
      g.port(s41, 'taunt'),
      g.say('hp-s4-1-say', [
        [E.malfoy, zh ? '小心你的飞天扫帚，波特！听说看台上可是有人盯着你念咒呢。' : 'Mind your broomstick, Potter! Word is someone in the stands has their eyes fixed on you.'],
      ]),
      g.act('hp-s4-1-rel', { type: 'adjust-relationship', fromId: E.malfoy, toId: E.harry, hostilityDelta: 20, reason: zh ? '魁地奇球场起冲突' : 'Clashed on the Quidditch pitch' }),
      standsCheck,
    )
    g.link(g.port(standsCheck, 'else'), s42)
    const inspectStands = g.say('hp-s4-2-inspect', [
      [E.harry, zh ? '从这里正好能看见扫帚失控的地方。那天斯内普也盯着我，可每次他念咒，扫帚反而稳了一点……得去问问他。' : 'From here I can see exactly where my broom went wild. Snape was watching me, but each time he spoke, the broom steadied a little… I should ask him why.'],
    ])
    g.link(g.port(standsCheck, 'inside'), inspectStands)
    g.link(g.port(s42, 'hex'), inspectStands)
    g.chain(
      inspectStands,
      g.acts('hp-s4-2-act', [
        grantHpClue('hp-clue-quidditch-hex', '魁地奇看台上有人对哈利念咒，但斯内普似乎在用相反的咒语稳住扫帚。', 'Someone jinxed Harry from the stands, while Snape appeared to chant a counter-curse.', ['黑咒', '魁地奇']),
        story(zh ? '看台黑咒疑云' : 'Mystery in the Stands', zh ? '球场看台暗藏黑咒疑云，或许应该带着这条线索去地牢当面问清楚斯内普。' : 'A dark hex from the stands points back to Snape—time to confront him in the dungeons.'),
      ]),
    )
    return g.build()
  }

  // -------------------------------------------------------------------------
  // 5. Side 5: hp-side-norbert (幼龙诺伯: s5-1 -> s5-2)
  // -------------------------------------------------------------------------
  const buildNorbertGraph = () => {
    const g = scenarioGraph()
    const s51 = g.wait('hp-s5-1', {
      visit: {
        label: zh ? '重访海格小屋探望幼龙' : 'Visit Hagrid’s hut yard',
        value: enters(E.harry, 'hp-area-hagrid-hut', {
          conditions: { mode: 'all', conditions: [{ type: 'stage-status', scenarioId: 'hp-main-stone', stageId: 'hp-m2', status: 'completed' }] },
        }),
      },
    }, { title: zh ? '探访海格小屋' : 'Visit Hagrid’s Hut', description: zh ? '了解 713 号金库传闻后再访海格小屋，看看海格藏在南瓜田里的秘密。' : 'Return to Hagrid’s hut yard after learning about Vault 713.' })

    const s52 = g.wait('hp-s5-2', {
      soothe: { label: zh ? '安抚幼龙诺伯' : 'Soothe baby dragon Norbert', value: talkTo(E.harry, E.norbert) },
    }, { title: zh ? '安抚幼龙诺伯' : 'Soothe Norbert', description: zh ? '前往南瓜田安抚喷火的幼龙诺伯，海格会感激地透露路威的弱点。' : 'Soothe Norbert in the pumpkin patch so Hagrid reveals Fluffy’s weakness.' })

    g.chain(g.start('hp-norb-start'), s51)
    g.chain(
      g.port(s51, 'visit'),
      g.act('hp-s5-1-show', show({ kind: 'entity', id: E.norbert })),
      g.say('hp-s5-1-say', [
        [E.hagrid, zh ? '哈利你来得正好！瞧瞧这小家伙——挪威脊背龙诺伯！快帮我安抚安抚它，别把南瓜烧着了。' : 'Just in time, Harry! Meet Norbert the Norwegian Ridgeback—help me calm the little fellow down!'],
      ]),
      s52,
    )
    g.chain(
      g.port(s52, 'soothe'),
      g.say('hp-s5-2-say', [
        [E.hagrid, zh ? '谢天谢地！我正愁怎么安置它呢。顺带说一句，路威其实温顺得很——只要放点音乐，它马上就呼呼大睡！哎呀，又说漏嘴了！' : 'Bless you, Harry! Mind you, Fluffy’s a softie too—just play him a bit of music and he falls straight to sleep! Oops, shouldn’t have told you that!'],
      ]),
      g.acts('hp-s5-2-act', [
        grantHpClue('hp-clue-fluffy-music', '海格透露：三头巨犬路威只要一听音乐就会立刻沉沉入睡。', 'Hagrid let slip that Fluffy falls fast asleep the moment he hears music.', ['路威弱点', '音乐']),
        { type: 'adjust-relationship', fromId: E.hagrid, toId: E.harry, affinityDelta: 20, reason: zh ? '帮忙安抚幼龙诺伯' : 'Helped soothe baby Norbert' },
      ]),
      g.delay('hp-s5-2-d', 3),
      g.act('hp-s5-2-hide', hide({ kind: 'entity', id: E.norbert })),
    )
    return g.build()
  }

  // -------------------------------------------------------------------------
  // 6. Side 6: hp-side-forest (禁林银血: s6-1 -> s6-2)
  // -------------------------------------------------------------------------
  const buildForestGraph = () => {
    const g = scenarioGraph()
    const s61 = g.wait('hp-s6-1', {
      investigate: {
        label: zh ? '接受海格委托调查禁林银血' : 'Accept Hagrid’s Forbidden Forest patrol',
        value: talkTo(E.harry, E.hagrid, {
          conditions: {
            mode: 'all',
            conditions: [
              hasClue(E.harry, 'hp-clue-flamel'),
              { type: 'stage-status', scenarioId: 'hp-main-stone', stageId: 'hp-m2', status: 'completed' },
            ],
          },
        }),
      },
    }, { title: zh ? '深入禁林空地' : 'Into the Forbidden Forest', description: zh ? '查明尼可·勒梅后与海格交谈，受托前往西南禁林空地追查受伤的独角兽银血。' : 'After learning of Nicolas Flamel, speak with Hagrid to investigate the Forbidden Forest clearing.' })

    const s62 = g.wait('hp-s6-2', {
      retreat: {
        label: zh ? '禁林遇险·海格救回小屋' : 'Hagrid rescues Harry from the Forest',
        // A different battle or a fall must not spend Hagrid's rescue. Even a
        // lethal hit emits its attacker's damage event before essential downing.
        // Threshold/downed signals alone can inherit an old lastAttackerId.
        value: {
          eventType: 'damage', actorId: E.forestShadow, targetId: E.harry,
          conditions: { mode: 'all', conditions: [{ type: 'health-ratio', entityId: E.harry, comparison: 'lte', value: 0.3 }] },
        },
      },
      defeatShadow: {
        label: zh ? '击退禁林黑袍暗影' : 'Defeat the Forbidden Forest Shadow',
        value: defeated(E.forestShadow),
      },
    }, { title: zh ? '击退黑袍暗影' : 'Drive Back the Forest Shadow', description: zh ? '在西南禁林空地击退神秘黑袍暗影，察觉黑魔法寄生气息。' : 'Defeat the cloaked shadow in the Forbidden Forest clearing to uncover the dark parasite clue.' })

    g.chain(g.start('hp-forest-start'), s61)
    g.chain(
      g.port(s61, 'investigate'),
      g.say('hp-s6-1-say', [
        [E.hagrid, zh ? '禁林西南空地发现了闪闪发光的银血……有什么邪恶的东西伤了独角兽，哈利，你小心前去查看！' : 'There’s silver blood in the southwest clearing—something dark wounded a unicorn. Watch yourself, Harry!'],
      ]),
      g.acts('hp-s6-1-act', [
        show({ kind: 'entity', id: E.forestShadow }),
        { type: 'issue-command', entityId: E.forestShadow, command: { type: 'guard', target: { kind: 'waypoint', id: 'point:-36,0,30' } } },
      ]),
      s62,
    )
    g.chain(
      g.port(s62, 'retreat'),
      g.acts('hp-s6-2-retreat', [
        healthRatio(E.harry, 0.5),
        // CRITICAL (v3.1 / S1): suppressAreaEvents so landing at (-25, 20) inside hp-area-hagrid-hut does NOT trigger s5-1!
        teleportPoint(E.harry, -25, 20, {
          includeParty: true, suppressAreaEvents: true,
          animation: cut(2, ['mist', 'fade'], ['mist', 'fade']),
        }),
        hide({ kind: 'entity', id: E.forestShadow }),
      ]),
      g.outcome('hp-s6-2-retreat-end', 'hp-forest-retreat', { lock: true }),
    )
    g.chain(
      g.port(s62, 'defeatShadow'),
      g.acts('hp-s6-2-win', [
        grantHpClue('hp-clue-dark-parasite', '禁林黑袍暗影残留着黑魔法寄生气息——夺石者身上寄宿着另一个灵魂！', 'The Forest Shadow reeked of a dark-magic parasite—the thief carries another soul!', ['黑魔法寄生']),
        story(zh ? '禁林黑魔法寄生线索' : 'Clue of the Dark Parasite', zh ? '驱散黑袍暗影后，哈利记住了那股阴冷的寄生魔力，日后必能一眼识破真凶。' : 'Driving back the shadow reveals the telltale dark parasite aura that will unmask the thief.'),
      ]),
    )
    return g.build()
  }

  const allCast = Object.values(E)

  return [
    {
      id: 'hp-main-stone',
      assetId: 'scenario-harry-potter-philosophers-stone',
      title: zh ? '魔法石之谜' : 'Mystery of the Philosopher’s Stone',
      description: zh
        ? '主线剧情：自大礼堂开学警告起疑，经图书馆、魔药地牢、四楼禁区、巫师棋盘与火焰门槛直抵厄里斯魔镜圣殿，含 3 个锁定结局与学院杯庆典。'
        : 'Main quest: from Dumbledore’s start-of-term warning through Fluffy, Wizard’s Chess, and the Flame Barrier to the Mirror of Erised, with 3 locked endings and the House Cup feast.',
      enabled: true,
      priority: 100,
      campaignId: HP_CAMPAIGN_ID,
      castEntityIds: allCast,
      areas: buildHarryPotterAreas(locale),
      processedEventIds: [],
      claimedEventIds: [],
      authoringVersion: 9,
      graph: buildMainGraph(),
    },
    {
      id: 'hp-side-trio',
      assetId: 'scenario-harry-potter-philosophers-stone',
      title: zh ? '格兰芬多铁三角' : 'The Gryffindor Trio',
      description: zh ? '邀请罗恩与赫敏加入小队并立下铁三角誓言，解锁棋盘弃子、火焰解谜与铁三角完胜结局。' : 'Recruit Ron and Hermione into your party to unlock chess strategy, potion logic, and the Trio Victory.',
      enabled: true,
      priority: 88,
      campaignId: HP_CAMPAIGN_ID,
      castEntityIds: [E.harry, E.ron, E.hermione],
      processedEventIds: [],
      claimedEventIds: [],
      authoringVersion: 9,
      graph: buildTrioGraph(),
    },
    {
      id: 'hp-side-troll',
      assetId: 'scenario-harry-potter-philosophers-stone',
      title: zh ? '万圣节巨怪危机' : 'Halloween Troll Crisis',
      description: zh ? '巨怪闯入西北廊道围困赫敏，及时击败巨怪可大幅提升赫敏好感；若危急则由麦格教授救场。' : 'Defeat the Halloween troll trapping Hermione to earn her friendship, or let McGonagall intervene.',
      enabled: true,
      priority: 85,
      campaignId: HP_CAMPAIGN_ID,
      castEntityIds: [E.harry, E.mcgonagall, E.hermione, E.troll],
      processedEventIds: [],
      claimedEventIds: [],
      authoringVersion: 9,
      graph: buildTrollGraph(),
    },
    {
      id: 'hp-side-quidditch',
      assetId: 'scenario-harry-potter-philosophers-stone',
      title: zh ? '魁地奇看台黑咒' : 'Quidditch Stands Hex',
      description: zh ? '在魁地奇球场对峙马尔福并查明看台黑咒真相，借以化解对斯内普的误会。' : 'Confront Malfoy on the Quidditch pitch and investigate the stands hex to uncover Snape’s counter-curse.',
      enabled: true,
      priority: 82,
      campaignId: HP_CAMPAIGN_ID,
      castEntityIds: [E.harry, E.malfoy, E.crabbe],
      processedEventIds: [],
      claimedEventIds: [],
      authoringVersion: 9,
      graph: buildQuidditchGraph(),
    },
    {
      id: 'hp-side-norbert',
      assetId: 'scenario-harry-potter-philosophers-stone',
      title: zh ? '幼龙诺伯与路威之秘' : 'Norbert & Fluffy’s Secret',
      description: zh ? '重访海格小屋安抚幼龙诺伯，从海格口中得知音乐安抚三头犬路威的秘诀。' : 'Soothe Hagrid’s baby dragon Norbert to learn that music lulls Fluffy to sleep.',
      enabled: true,
      priority: 80,
      campaignId: HP_CAMPAIGN_ID,
      castEntityIds: [E.harry, E.hagrid, E.norbert],
      processedEventIds: [],
      claimedEventIds: [],
      authoringVersion: 9,
      graph: buildNorbertGraph(),
    },
    {
      id: 'hp-side-forest',
      assetId: 'scenario-harry-potter-philosophers-stone',
      title: zh ? '禁林银血追踪' : 'Silver Blood in the Forest',
      description: zh ? '受海格委托深入西南禁林空地击退黑袍暗影，掌握揭穿奇洛寄生弱点的关键线索。' : 'Patrol the Forbidden Forest clearing for Hagrid and drive back the shadow to expose Quirrell’s secret.',
      enabled: true,
      priority: 78,
      campaignId: HP_CAMPAIGN_ID,
      castEntityIds: [E.harry, E.hagrid, E.forestShadow],
      processedEventIds: [],
      claimedEventIds: [],
      authoringVersion: 9,
      graph: buildForestGraph(),
    },
  ]
}

const groundHarryPotterEntitiesOnFloorPlates = (entities: WorldEntity[], bricks: PlacedBrick[]): WorldEntity[] => {
  const index = createWorldObstacleIndex(bricks)
  return entities.map((entity) => {
    const def = worldEntityDefinitionById.get(entity.definitionId)
    const radius = !def ? 0.7 : def.body.shape === 'capsule' ? def.body.radiusStuds : Math.hypot(def.body.widthStuds, def.body.depthStuds) / 2
    let floorY = entity.transform.y
    for (const b of index.bounds) {
      if (b.maxY <= 0.85 && entity.transform.x + radius > b.minX && entity.transform.x - radius < b.maxX
        && entity.transform.z + radius > b.minZ && entity.transform.z - radius < b.maxZ) {
        if (b.maxY > floorY) floorY = b.maxY
      }
    }
    return floorY === entity.transform.y ? entity : { ...entity, transform: { ...entity.transform, y: floorY } }
  })
}

export const createHarryPotterScenario = (locale: Locale = 'zh-CN'): WorldScenarioAsset => {
  const zh = locale === 'zh-CN'
  const plan = buildHarryPotterMapPlan(locale)
  const entities = groundHarryPotterEntitiesOnFloorPlates(buildHarryPotterCast(locale), plan.bricks)
  const E = HP_ENTITY_IDS
  const [mainScenario, ...additionalScenarios] = buildHarryPotterStorylines(locale)

  const world: WorldState = {
    ...createEmptyWorldState(plan.id),
    paused: true,
    randomSeed: 19970,
    entities,
    hiddenTargets: [
      { kind: 'entity', id: E.fluffy },
      { kind: 'entity', id: E.troll },
      { kind: 'entity', id: E.norbert },
      { kind: 'entity', id: E.chessQueen },
      { kind: 'entity', id: E.chessKnight1 },
      { kind: 'entity', id: E.chessKnight2 },
      { kind: 'entity', id: E.chessArcher },
      { kind: 'entity', id: E.shadow1 },
      { kind: 'entity', id: E.shadow2 },
      { kind: 'entity', id: E.forestShadow },
    ],
    narrative: {
      processedEventIds: [],
      memoriesByEntityId: {},
      cluesByEntityId: {},
      directorTurns: [],
      relationshipsByEntityId: {
        [E.ron]: { [E.harry]: makeRelationship(E.harry, { affinity: 35, trust: 35 }) },
        [E.hermione]: { [E.harry]: makeRelationship(E.harry, { affinity: 10, trust: 15 }) },
        [E.hagrid]: { [E.harry]: makeRelationship(E.harry, { affinity: 50, trust: 55 }) },
        [E.dumbledore]: { [E.harry]: makeRelationship(E.harry, { affinity: 45, trust: 50 }) },
        [E.snape]: { [E.harry]: makeRelationship(E.harry, { affinity: -30, hostility: 25 }) },
        [E.malfoy]: { [E.harry]: makeRelationship(E.harry, { affinity: -40, hostility: 45 }) },
      },
      stories: [{
        id: 'hp-opening-chapter',
        title: zh ? '第 1 章 · 霍格沃茨开学晚宴' : 'Chapter 1 · Hogwarts Welcoming Feast',
        body: zh
          ? '大礼堂烛火摇曳，四学院长桌座无虚席。先前往北端高台与邓布利多校长交谈，听取本学年的特别警告。'
          : 'Candlelight shimmers across the Great Hall’s four House tables. Speak with Headmaster Dumbledore at the northern dais to hear his warning.',
        createdAtSeconds: 0,
        eventIds: [],
        characterIds: [E.harry, E.dumbledore, E.ron],
        chapterNumber: 1,
        source: 'local',
      }],
    },
  }

  return {
    id: 'scenario-harry-potter-philosophers-stone',
    title: zh ? '哈利·波特：魔法石之谜' : 'Harry Potter: The Philosopher’s Stone',
    category: zh ? '剧情场景' : 'Story Scene',
    description: zh
      ? '超大规模霍格沃茨剧情场景：8 座乐高城堡建筑群 + 活板门竖井 + 3 处机关、21 名角色与 7 个魔法新原型、6 条战役联动节点图剧情线与 3 个锁定终局。'
      : 'Flagship Hogwarts story world featuring 8 LEGO complexes, the Trapdoor Shaft, 3 sequential gates, 21 characters, 7 magical prototypes, 6 linked storylines, and 3 locked endings.',
    plan,
    world,
    scenario: mainScenario,
    additionalScenarios,
  }
}
