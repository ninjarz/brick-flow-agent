/**
 * Deterministic LEGO map builder for "King Arthur & the Knights of the Round Table: Quest for the Holy Grail"
 * (docs/scenarios/arthur_holy_grail_design_zh.md v1.2, Chapters 2 & 3).
 *
 * Map span: X ∈ [-50, +50] (100 studs), Z ∈ [-38, +38] (76 studs).
 * Contains 9 named landmark complexes, 3 mechanism gates, and 2 embedded sub-structures
 * with verified catalog brickIds & legal colors, exact Section 3.2 bounding boxes, and zero overlap.
 */
import { normalizeHorizontalStud, normalizeQuarterTurns, normalizeYStud } from '../lib/brickUnits'
import type { Locale } from '../types/locale'
import { createEmptyWorldState, createWorldEntity } from '../lib/worldEntity'
import { createWorldObstacleIndex } from '../lib/worldObstacleIndex'
import {
  afterSeconds,
  defeated,
  downed,
  enters,
  hasClue,
  healthBelow,
  healthRatio,
  hide,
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
  WorldScenarioCondition,
  WorldScenarioRuntime,
  WorldState,
  WorldTeleportAnimation,
} from '../types/world'
import type { WorldScenarioAsset } from '../types/worldScenario'
import { worldEntityDefinitionById } from './worldEntityDefinitions'

const BRICK_H = 1.2
const PLATE_H = 0.4

export const ARTHUR_MAP_BOUNDS = {
  minX: -50,
  maxX: 50,
  minZ: -38,
  maxZ: 38,
} as const

export type ArthurTopLevelStructureId =
  | 'struct-camelot'
  | 'struct-sword-square'
  | 'struct-lady-lake'
  | 'struct-green-chapel'
  | 'struct-morgan-castle'
  | 'struct-fisher-castle'
  | 'struct-perilous-chapel'
  | 'struct-corbenic'
  | 'struct-camlann-field'
  | 'struct-morgan-thorns'
  | 'struct-perilous-door'
  | 'struct-grail-bridge'

export type ArthurSubStructureId =
  | 'struct-stone-sword-blade'
  | 'struct-grail-relic'

export type ArthurStructureId = ArthurTopLevelStructureId | ArthurSubStructureId

export type ArthurStructureSpec = {
  id: ArthurStructureId
  nameZh: string
  nameEn: string
  descriptionZh: string
  descriptionEn: string
  bounds?: { minX: number; maxX: number; minZ: number; maxZ: number }
  parentId?: ArthurTopLevelStructureId
  mechanism?: boolean
  enclosed?: boolean
}

export const ARTHUR_STRUCTURE_SPECS: readonly ArthurStructureSpec[] = [
  {
    id: 'struct-camelot',
    nameZh: '卡美洛城堡与圆桌大厅',
    nameEn: 'Camelot Castle & Round Table Hall',
    descriptionZh: '四角圆塔矗立的王国心脏，中央圆桌设十二席与危险席位，北端为深红王座台，南东西三面开四格拱门。',
    descriptionEn: 'Heart of the realm with four corner round towers, the twelve-seat Round Table with Siege Perilous, northern throne dais, and three 4-stud gates.',
    bounds: { minX: -12, maxX: 12, minZ: -16, maxZ: 4 },
  },
  {
    id: 'struct-sword-square',
    nameZh: '石中剑广场',
    nameEn: 'Sword-in-the-Stone Square',
    descriptionZh: '四面开放的灰石广场与中央巨石，拔出石中剑者即真命之王；玩家出生点位于此处。',
    descriptionEn: 'Open stone plaza centering on the anvil rock where the Sword in the Stone awaits—the player spawn plaza.',
    bounds: { minX: -7, maxX: 7, minZ: 8, maxZ: 20 },
  },
  {
    id: 'struct-stone-sword-blade',
    nameZh: '石中剑',
    nameEn: 'Sword in the Stone',
    descriptionZh: '插在广场中央巨石上的银灰长剑，拔剑后隐藏。',
    descriptionEn: 'The silver longsword embedded in the square’s central boulder, hidden once drawn.',
    parentId: 'struct-sword-square',
  },
  {
    id: 'struct-lady-lake',
    nameZh: '湖中仙女之湖',
    nameEn: 'Lake of the Lady',
    descriptionZh: '湖心泛着清冷灵光。东岸木栈道接着一块候渡平台，贴岸设有矮座。',
    descriptionEn: 'A shimmering blue lake with a timber jetty and a low bench in the shore-side waiting bay.',
    bounds: { minX: -46, maxX: -22, minZ: 10, maxZ: 28 },
  },
  {
    id: 'struct-green-chapel',
    nameZh: '绿礼拜堂',
    nameEn: 'The Green Chapel',
    descriptionZh: '覆满青苔的岩丘圣所，仅东侧开四格入口，内设苔绿石台，是绿骑士斩首之约所在。',
    descriptionEn: 'A moss-covered rocky mound opening 4 studs to the east—the site of the Green Knight’s wager.',
    bounds: { minX: -46, maxX: -30, minZ: -32, maxZ: -16 },
  },
  {
    id: 'struct-morgan-castle',
    nameZh: '摩根勒菲的城堡',
    nameEn: 'Morgan le Fay’s Castle',
    descriptionZh: '黑石高墙环绕的阴郁古堡，内悬深红帷幔与紫光，唯一西门由荆棘结界封锁。',
    descriptionEn: 'A dark-stone fortress draped in crimson banners, completely sealed except for the western Thorn Barrier.',
    bounds: { minX: 30, maxX: 46, minZ: -34, maxZ: -18 },
    enclosed: true,
  },
  {
    id: 'struct-fisher-castle',
    nameZh: '渔夫王城堡',
    nameEn: 'Fisher King’s Castle',
    descriptionZh: '矗立在荒原北缘的破败古堡。南门朝向荒原，东门连着圣杯剑桥，北侧双拱小门通往危险礼拜堂。',
    descriptionEn: 'A weathered stronghold with a south gate to the Wasteland, an east gate to the Grail Bridge, and a northern postern on the trail to Chapel Perilous.',
    bounds: { minX: 12, maxX: 30, minZ: 10, maxZ: 28 },
  },
  {
    id: 'struct-perilous-chapel',
    nameZh: '危险礼拜堂',
    nameEn: 'Chapel Perilous',
    descriptionZh: '八角石坪配尖拱窗与祭坛孤烛的试炼礼拜堂，唯一西门由铁门封锁。',
    descriptionEn: 'An octagonal stone chapel with pointed gothic arches and a lone altar flame, sealed by the western Iron Gate.',
    bounds: { minX: 34, maxX: 46, minZ: -6, maxZ: 6 },
    enclosed: true,
  },
  {
    id: 'struct-corbenic',
    nameZh: '卡博内克圣杯礼拜堂',
    nameEn: 'Corbenic Grail Chapel',
    descriptionZh: '花窗高耸、三级石阶拱卫圣杯祭坛的圣所，唯一西口经圣杯剑桥连通渔夫王城堡。',
    descriptionEn: 'The gothic sanctuary housing the three-tier Grail Altar, reachable solely across the western Grail Bridge.',
    bounds: { minX: 36, maxX: 48, minZ: 12, maxZ: 26 },
    enclosed: true,
  },
  {
    id: 'struct-grail-relic',
    nameZh: '圣杯',
    nameEn: 'The Holy Grail',
    descriptionZh: '供奉于卡博内克祭坛之上的黄金圣杯与双辉光点，初始隐藏，于圣杯结局显现。',
    descriptionEn: 'The gilded Holy Grail and twin light orbs atop Corbenic’s altar, hidden until revealed by the Grail ending.',
    parentId: 'struct-corbenic',
  },
  {
    id: 'struct-camlann-field',
    nameZh: '卡姆兰战场',
    nameEn: 'Field of Camlann',
    descriptionZh: '散布石堆与断矛的开阔平原，是莫德雷德举旗叛乱的终局决战之地。',
    descriptionEn: 'An open plain strewn with cairns and shattered spears where the final battle of Camlann unfolds.',
    bounds: { minX: -22, maxX: 2, minZ: 26, maxZ: 36 },
  },
  {
    id: 'struct-morgan-thorns',
    nameZh: '荆棘结界',
    nameEn: 'Thorn Barrier',
    descriptionZh: '缠满黑枝绿叶与利刺的魔法结界，封死摩根勒菲城堡西口，破除后隐藏。',
    descriptionEn: 'A dense bramble barrier sealing the sole western gate of Morgan’s Castle until dispelled.',
    bounds: { minX: 26, maxX: 30, minZ: -28, maxZ: -24 },
    mechanism: true,
  },
  {
    id: 'struct-perilous-door',
    nameZh: '危险礼拜堂铁门',
    nameEn: 'Perilous Chapel Iron Gate',
    descriptionZh: '深灰石框与黑铁栅栏组成的重门，封锁危险礼拜堂西口，开启后隐藏。',
    descriptionEn: 'A heavy iron portcullis barring Chapel Perilous until unlocked by the Fisher King’s clue.',
    bounds: { minX: 32, maxX: 34, minZ: -2, maxZ: 2 },
    mechanism: true,
  },
  {
    id: 'struct-grail-bridge',
    nameZh: '圣杯剑桥封印',
    nameEn: 'Grail Bridge Seal',
    descriptionZh: '横亘于渔夫王城堡与卡博内克之间的石梁光幕封印；隐藏后显露下方通途桥面。',
    descriptionEn: 'The sealed light-barrier closing the bridge to Corbenic; hiding it reveals the walkable stone bridge beneath.',
    bounds: { minX: 30, maxX: 36, minZ: 17, maxZ: 21 },
    mechanism: true,
  },
] as const

export const ARTHUR_WAYPOINTS = {
  spawn: { x: 0, y: 0, z: 12 },
  throne: { x: 0, y: 0, z: -13 },
  roundTable: { x: 0, y: 0, z: -6 },
  lakeShore: { x: -28, y: 0, z: 18 },
  lakeCenter: { x: -36, y: 0, z: 18 },
  greenAltar: { x: -38, y: 0, z: -26 },
  morganThornsFront: { x: 24, y: 0, z: -26 },
  morganHall: { x: 38, y: 0, z: -26 },
  wasteland: { x: 18, y: 0, z: 31 },
  fisherHall: { x: 22, y: 0, z: 22 },
  perilousNave: { x: 40, y: 0, z: 0 },
  grailAltar: { x: 40, y: 0, z: 19 },
  camlann: { x: -10, y: 0, z: 31 },
} as const

export const buildArthurAreas = (locale: Locale = 'zh-CN'): WorldScenarioArea[] => {
  const zh = locale === 'zh-CN'
  return [
    // Approach the plinth from the north and the throne from the south.
    // The trigger centers themselves are inside the stone and the castle wall.
    {
      id: 'ar-area-sword-stone', name: zh ? '石中剑前' : 'Before the Sword in the Stone',
      shape: { kind: 'circle', x: 0, z: 14, radius: 2.5 }, waypointY: PLATE_H, waypointOffset: { x: 0, z: -2 },
    },
    {
      id: 'ar-area-throne', name: zh ? '卡美洛王座台' : 'Camelot Throne Dais',
      shape: { kind: 'box', minX: -4, maxX: 4, minZ: -16, maxZ: -12 }, waypointY: PLATE_H, waypointOffset: { x: 0, z: 1 },
    },
    // Plot shortcuts target the standing surface of these plated interiors.
    { id: 'ar-area-round-table', name: zh ? '圆桌' : 'The Round Table', shape: { kind: 'circle', x: 0, z: -6, radius: 4 }, waypointY: PLATE_H },
    // The one-click route must land on the jetty deck, not under its plates.
    { id: 'ar-area-lake-shore', name: zh ? '湖东岸栈道' : 'Eastern Lake Jetty', shape: { kind: 'box', minX: -30, maxX: -26, minZ: 12, maxZ: 26 }, waypointY: PLATE_H },
    { id: 'ar-area-green-altar', name: zh ? '绿礼拜堂内' : 'Inside the Green Chapel', shape: { kind: 'circle', x: -38, z: -26, radius: 3 }, waypointY: PLATE_H },
    // Move orders land on the causeway floor, not inside its collision slab.
    { id: 'ar-area-morgan-thorns', name: zh ? '荆棘结界外' : 'Before the Thorn Barrier', shape: { kind: 'box', minX: 22, maxX: 26, minZ: -29, maxZ: -23 }, waypointY: PLATE_H },
    // Stop just inside the hall entrance, short of Morgan and the furniture.
    { id: 'ar-area-morgan-hall', name: zh ? '摩根大厅' : 'Morgan’s Hall', shape: { kind: 'box', minX: 34, maxX: 44, minZ: -32, maxZ: -20 }, waypointY: PLATE_H, waypointOffset: { x: -3, z: 0 } },
    { id: 'ar-area-wasteland', name: zh ? '荒原' : 'The Wasteland', shape: { kind: 'box', minX: 3, maxX: 32, minZ: 29, maxZ: 37 } },
    { id: 'ar-area-fisher-hall', name: zh ? '渔夫王主厅' : 'Fisher King’s Hall', shape: { kind: 'box', minX: 16, maxX: 28, minZ: 14, maxZ: 24 } },
    { id: 'ar-area-perilous-nave', name: zh ? '危险礼拜堂中殿' : 'Chapel Perilous Nave', shape: { kind: 'box', minX: 35, maxX: 45, minZ: -5, maxZ: 5 }, waypointY: PLATE_H },
    { id: 'ar-area-grail-altar', name: zh ? '圣杯礼拜堂祭坛' : 'Corbenic Grail Altar', shape: { kind: 'box', minX: 38, maxX: 47, minZ: 14, maxZ: 24 }, waypointY: PLATE_H },
    { id: 'ar-area-camlann', name: zh ? '卡姆兰战场' : 'Field of Camlann', shape: { kind: 'box', minX: -20, maxX: 0, minZ: 27, maxZ: 35 } },
  ]
}

// ---------------------------------------------------------------------------
// Deterministic brick sink helpers

type BrickSink = {
  bricks: PlacedBrick[]
  place: (brickId: string, color: BrickColor, x: number, y: number, z: number, rot?: number) => PlacedBrick
  wallX1: (x0: number, x1: number, z: number, y0: number, layers: number, pick: (x: number, layer: number, len: 1 | 2 | 4) => { id: string; color: BrickColor }) => void
  wallZ1: (x: number, z0: number, z1: number, y0: number, layers: number, pick: (z: number, layer: number, len: 1 | 2 | 4) => { id: string; color: BrickColor }) => void
  wallX2: (x0: number, x1: number, z: number, y0: number, layers: number, pick: (x: number, layer: number, len: 2 | 4) => { id: string; color: BrickColor }) => void
  wallZ2: (x: number, z0: number, z1: number, y0: number, layers: number, pick: (z: number, layer: number, len: 2 | 4) => { id: string; color: BrickColor }) => void
  plateStripX: (x0: number, x1: number, z0: number, z1: number, y: number, color: BrickColor) => void
  plateStripZ: (x0: number, x1: number, z0: number, z1: number, y: number, color: BrickColor) => void
  tileFloor2x2: (x0: number, x1: number, z0: number, z1: number, y: number, color: BrickColor) => void
}

const createBrickSink = (key: string): BrickSink => {
  const bricks: PlacedBrick[] = []
  let seq = 1

  const place = (brickId: string, color: BrickColor, x: number, y: number, z: number, rot = 0): PlacedBrick => {
    const piece: PlacedBrick = {
      id: `ar-${key}-${seq++}`,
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

  const wallX1: BrickSink['wallX1'] = (x0, x1, z, y0, layers, pick) => {
    for (let layer = 0; layer < layers; layer += 1) {
      const y = normalizeYStud(y0 + layer * BRICK_H)
      let x = x0
      if (layer % 2 === 1 && x1 - x >= 3) {
        const spec = pick(x, layer, 2)
        place(spec.id, spec.color, x, y, z, 0)
        x += 2
      }
      while (x < x1) {
        const rem = x1 - x
        const len: 1 | 2 | 4 = rem >= 4 ? 4 : rem >= 2 ? 2 : 1
        const spec = pick(x, layer, len)
        place(spec.id, spec.color, x, y, z, 0)
        x += len
      }
    }
  }

  const wallZ1: BrickSink['wallZ1'] = (x, z0, z1, y0, layers, pick) => {
    for (let layer = 0; layer < layers; layer += 1) {
      const y = normalizeYStud(y0 + layer * BRICK_H)
      let z = z0
      if (layer % 2 === 1 && z1 - z >= 3) {
        const spec = pick(z, layer, 2)
        place(spec.id, spec.color, x, y, z, 1)
        z += 2
      }
      while (z < z1) {
        const rem = z1 - z
        const len: 1 | 2 | 4 = rem >= 4 ? 4 : rem >= 2 ? 2 : 1
        const spec = pick(z, layer, len)
        place(spec.id, spec.color, x, y, z, 1)
        z += len
      }
    }
  }

  const wallX2: BrickSink['wallX2'] = (x0, x1, z, y0, layers, pick) => {
    for (let layer = 0; layer < layers; layer += 1) {
      const y = normalizeYStud(y0 + layer * BRICK_H)
      let x = x0
      if (layer % 2 === 1 && x1 - x >= 4) {
        const spec = pick(x, layer, 2)
        place(spec.id, spec.color, x, y, z, 0)
        x += 2
      }
      while (x < x1) {
        const rem = x1 - x
        const len: 2 | 4 = rem >= 4 ? 4 : 2
        const spec = pick(x, layer, len)
        place(spec.id, spec.color, x, y, z, 0)
        x += len
      }
    }
  }

  const wallZ2: BrickSink['wallZ2'] = (x, z0, z1, y0, layers, pick) => {
    for (let layer = 0; layer < layers; layer += 1) {
      const y = normalizeYStud(y0 + layer * BRICK_H)
      let z = z0
      if (layer % 2 === 1 && z1 - z >= 4) {
        const spec = pick(z, layer, 2)
        place(spec.id, spec.color, x, y, z, 1)
        z += 2
      }
      while (z < z1) {
        const rem = z1 - z
        const len: 2 | 4 = rem >= 4 ? 4 : 2
        const spec = pick(z, layer, len)
        place(spec.id, spec.color, x, y, z, 1)
        z += len
      }
    }
  }

  const plateStripX: BrickSink['plateStripX'] = (x0, x1, z0, z1, y, color) => {
    for (let z = z0; z + 2 <= z1; z += 2) {
      let x = x0
      while (x < x1) {
        const rem = x1 - x
        if (rem >= 8) { place('plate-2x8', color, x, y, z, 0); x += 8 }
        else if (rem >= 6) { place('plate-2x6', color, x, y, z, 0); x += 6 }
        else if (rem >= 4) { place('plate-2x4', color, x, y, z, 0); x += 4 }
        else if (rem >= 2) { place('plate-2x2', color, x, y, z, 0); x += 2 }
        else break
      }
    }
  }

  const plateStripZ: BrickSink['plateStripZ'] = (x0, x1, z0, z1, y, color) => {
    for (let x = x0; x + 2 <= x1; x += 2) {
      let z = z0
      while (z < z1) {
        const rem = z1 - z
        if (rem >= 8) { place('plate-2x8', color, x, y, z, 1); z += 8 }
        else if (rem >= 6) { place('plate-2x6', color, x, y, z, 1); z += 6 }
        else if (rem >= 4) { place('plate-2x4', color, x, y, z, 1); z += 4 }
        else if (rem >= 2) { place('plate-2x2', color, x, y, z, 0); z += 2 }
        else break
      }
    }
  }

  const tileFloor2x2: BrickSink['tileFloor2x2'] = (x0, x1, z0, z1, y, color) => {
    for (let x = x0; x + 2 <= x1; x += 2) {
      for (let z = z0; z + 2 <= z1; z += 2) {
        place('tile-2x2', color, x, y, z, 0)
      }
    }
  }

  return { bricks, place, wallX1, wallZ1, wallX2, wallZ2, plateStripX, plateStripZ, tileFloor2x2 }
}

const stone1 = (color: BrickColor, altColor?: BrickColor) => (_pos: number, layer: number, len: 1 | 2 | 4) => ({
  id: len === 4 ? 'brick-1x4' : len === 2 ? 'brick-1x2' : 'brick-1x1',
  color: altColor && layer === 0 ? altColor : color,
})

const stone2 = (color: BrickColor, altColor?: BrickColor) => (pos: number, layer: number, len: 2 | 4) => ({
  id: len === 4 ? 'brick-2x4' : 'brick-2x2',
  color: altColor && (Math.abs(pos) + layer) % 2 === 1 ? altColor : color,
})

/** Reusable full-bodied, 100% stud-supported LEGO tree (4x4 canopy, zero floating). */
const addArthurTree = (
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
// 9 grand, zero-floating complexes + 2 embedded sub-structures + 3 mechanisms

/** ① 卡美洛城堡与圆桌大厅: X[-12,12] Z[-16,4] (24x20). Tiered corner towers, a high keep and three open gatehouses. */
const buildCamelot = () => {
  const s = createBrickSink('camelot')

  // Use a separate ID range for the upper works so old ground anchors keep their IDs.
  const keep = createBrickSink('highkeep')
  const towers: Array<{ x: number; z: number; accent: BrickColor }> = [
    { x: -12, z: -16, accent: 'red' },
    { x: 8, z: -16, accent: 'blue' },
    { x: -12, z: 0, accent: 'blue' },
    { x: 8, z: 0, accent: 'red' },
  ]
  for (const t of towers) {
    s.place('hogwarts-ldraw-6259', 'lego-19', t.x, 0, t.z, 0)
    s.place('hogwarts-ldraw-6259', 'lego-19', t.x, 0, t.z + 2, 2)
    s.place('hogwarts-ldraw-6259', 'lego-19', t.x, 4.8, t.z, 0)
    s.place('hogwarts-ldraw-6259', 'lego-19', t.x, 4.8, t.z + 2, 2)
    const collarY = t.z < 0 ? 14.4 : 9.6
    if (t.z < 0) {
      keep.place('hogwarts-ldraw-6259', 'lego-19', t.x, 9.6, t.z)
      keep.place('hogwarts-ldraw-6259', 'lego-19', t.x, 9.6, t.z + 2, 2)
    }
    s.place('brick-2x4', t.accent, t.x, collarY, t.z)
    s.place('brick-2x4', t.accent, t.x, collarY, t.z + 2)
    s.place('hogwarts-ldraw-4742', 'lego-72', t.x, collarY + BRICK_H, t.z)
  }

  // Thick 2-stud curtain walls (6 courses = 7.2 studs tall, strictly between corner towers)
  const camelotWall2 = (_pos: number, layer: number, len: 2 | 4): { id: string; color: BrickColor } => ({
    id: len === 4 ? 'brick-2x4' : 'brick-2x2',
    color: layer === 0 ? 'gray' : 'tan',
  })

  // Red inlay sits IN the north wall; the coronation point (0,-13) remains open.
  s.wallX2(-8, 8, -16, 0, 6, (x, layer, len) => {
    const brick = camelotWall2(x, layer, len)
    return layer > 0 && x < 0 && x + len > 0 ? { ...brick, color: 'red' } : brick
  })
  s.place('brick-2x2', 'tan', -8, 7.2, -16, 0)
  s.place('brick-2x2', 'tan', 6, 7.2, -16, 0)
  s.place('slope-2x2', 'blue', -8, 8.4, -16, 3)
  s.place('slope-2x2', 'blue', 6, 8.4, -16, 1)
  // Twin tall gothic window bays 60808 (4x1x6) on outer face + solid inner backing
  s.place('hogwarts-ldraw-60808', 'lego-19', -6, 7.2, -16, 0)
  s.place('hogwarts-ldraw-60808', 'lego-19', 2, 7.2, -16, 0)
  s.wallX1(-6, -2, -15, 7.2, 2, stone1('tan'))
  s.wallX1(2, 6, -15, 7.2, 2, stone1('tan'))
  // Two blue lancets flank a taller amber bay and a three-point crown.
  s.wallX2(-2, 2, -16, 7.2, 3, stone2('tan', 'blue'))
  for (const x of [-6, 2]) {
    keep.wallX1(x, x + 4, -15, 9.6, 3, stone1('trans-blue'))
    keep.place('plate-2x4', 'tan', x, 13.2, -16)
    keep.place('slope-2x2', 'blue', x, 13.6, -16, 3)
    keep.place('slope-2x2', 'blue', x + 2, 13.6, -16, 1)
  }
  keep.place('hogwarts-ldraw-60808', 'lego-19', -2, 10.8, -16)
  keep.wallX1(-2, 2, -15, 10.8, 5, stone1('trans-yellow'))
  keep.place('plate-2x6', 'tan', -3, 16.8, -16)
  for (const x of [-3, 1]) keep.place('slope-2x2', 'blue', x, 17.2, -16, x < 0 ? 3 : 1)
  s.place('cone-2x2', 'red', -1, 17.2, -16)

  // South curtain flanks leaving 4-stud main gate at X[-2,2] Z[2,4] + grand bridged gatehouse (12.4H)
  s.wallX2(-8, -2, 2, 0, 6, camelotWall2)
  s.wallX2(2, 8, 2, 0, 6, camelotWall2)
  s.place('hogwarts-ldraw-92950', 'lego-19', -3, 7.2, 2, 0)
  s.place('hogwarts-ldraw-92950', 'lego-19', -3, 7.2, 3, 0)
  s.place('brick-2x4', 'tan', -7, 7.2, 2, 0)
  s.place('brick-2x4', 'tan', 3, 7.2, 2, 0)
  s.place('plate-2x6', 'tan', -6, 8.4, 2, 0)
  s.place('plate-2x6', 'tan', 0, 8.4, 2, 0)
  s.place('slope-2x2', 'blue', -6, 8.8, 2, 3)
  s.place('brick-2x4', 'blue', -4, 8.8, 2, 0)
  s.place('brick-2x4', 'blue', 0, 8.8, 2, 0)
  s.place('slope-2x2', 'blue', 4, 8.8, 2, 1)
  s.place('slope-2x2', 'red', -3, 10.0, 2, 3)
  s.place('cone-2x2', 'blue', -1, 10.0, 2, 0)
  s.place('slope-2x2', 'red', 1, 10.0, 2, 1)

  // West & East curtain flanks leaving 4-stud side gates at Z[-8,-4] + bridged side gatehouses (11.2H)
  s.wallZ2(-12, -12, -8, 0, 6, camelotWall2)
  s.wallZ2(-12, -4, 0, 0, 6, camelotWall2)
  s.place('hogwarts-ldraw-92950', 'lego-19', -12, 7.2, -9, 1)
  s.place('hogwarts-ldraw-92950', 'lego-19', -11, 7.2, -9, 1)
  s.place('plate-2x6', 'tan', -12, 8.4, -9, 1)
  s.place('brick-2x4', 'blue', -12, 8.8, -8, 1)
  s.place('slope-2x2', 'blue', -12, 10.0, -7, 0)

  s.wallZ2(10, -12, -8, 0, 6, camelotWall2)
  s.wallZ2(10, -4, 0, 0, 6, camelotWall2)
  s.place('hogwarts-ldraw-92950', 'lego-19', 10, 7.2, -9, 1)
  s.place('hogwarts-ldraw-92950', 'lego-19', 11, 7.2, -9, 1)
  s.place('plate-2x6', 'tan', 10, 8.4, -9, 1)
  s.place('brick-2x4', 'red', 10, 8.8, -8, 1)
  s.place('slope-2x2', 'red', 10, 10.0, -7, 0)

  // North Throne Dais: X[-4,4] Z[-14,-12] in dark red (lego-320) + gold border (lego-297) at Z[-12,-11] (leaves throne (0,-13) standable!)
  s.tileFloor2x2(-4, 4, -14, -12, 0, 'lego-320')
  for (const x of [-4, -2, 0, 2]) {
    s.place('tile-1x2', 'lego-297', x, 0, -12, 0)
  }
  // Flanking throne braziers on integer studs strictly outside throne walk zone
  for (const x of [-6, 4]) {
    s.place('plate-2x2', 'gray', x, 0, -14, 0)
    s.place('brick-1x1', 'lego-72', x, PLATE_H, -14, 0)
    s.place('round-1x1-plate', 'orange', x, 1.6, -14, 0)
  }

  // Central Round Table: 6x6 round plate 11213 at X[-3,3] Z[-9,-3] (y = 0..0.4, standable!)
  s.place('hogwarts-ldraw-11213', 'lego-71', -3, 0, -9, 0)

  // 12 outer knight seats (tile-1x2); north center seat (-1,0,-10) in lego-320 marks the Siege Perilous
  s.place('tile-1x2', 'lego-70', -3, 0, -10, 0)
  s.place('tile-1x2', 'lego-320', -1, 0, -10, 0)
  s.place('tile-1x2', 'lego-70', 1, 0, -10, 0)
  for (const x of [-3, -1, 1]) s.place('tile-1x2', 'lego-70', x, 0, -3, 0)
  for (const z of [-9, -7, -5]) {
    s.place('tile-1x2', 'lego-70', -4, 0, z, 1)
    s.place('tile-1x2', 'lego-70', 3, 0, z, 1)
  }

  return [...keep.bricks, ...s.bricks].sort((a, b) => a.pose.yStud - b.pose.yStud)
}

/** ② 石中剑广场: X[-7,7] Z[8,20] (14x12), open on all 4 sides, four 6.4H corner stone obelisks & central boulder plinth. */
const buildSwordSquare = () => {
  const s = createBrickSink('square')
  // Full 14x12 studded stone plaza floor (y = 0..0.4)
  s.place('plate-6x12', 'gray', -7, 0, 8, 0)
  s.place('plate-2x6', 'tan', 5, 0, 8, 1)
  s.place('plate-6x12', 'gray', -7, 0, 14, 0)
  s.place('plate-2x6', 'tan', 5, 0, 14, 1)

  // Central boulder plinth at X[-1,1] Z[13,15] (y = 0.4..2.8), leaving (0,12) & (0,11) spawn open
  s.place('brick-2x2', 'gray', -1, PLATE_H, 13, 0)
  s.place('brick-2x2', 'gray', -1, 1.6, 13, 0)

  // Four grand 2x2 corner stone obelisks (height 6.4 studs, 100% integer stud aligned)
  const obelisks: Array<[number, number, BrickColor]> = [
    [-7, 8, 'blue'],
    [5, 8, 'blue'],
    [-7, 18, 'red'],
    [5, 18, 'red'],
  ]
  for (const [x, z, cap] of obelisks) {
    s.place('brick-2x2', 'gray', x, PLATE_H, z, 0)
    s.place('brick-2x2', 'tan', x, 1.6, z, 0)
    s.place('brick-2x2', 'gray', x, 2.8, z, 0)
    s.place('cone-2x2', cap, x, 4.0, z, 0)
  }

  // Open ring of stone setts. No raised tile under Arthur, Merlin, Kay,
  // the walk-to point (0,12), or the detachable five-piece story prop.
  for (const x of [-3, 2]) {
    s.place('tile-1x2', 'lego-297', x, PLATE_H, 13, 1)
    s.place('tile-1x2', 'lego-72', x, PLATE_H, 15, 1)
  }
  for (const x of [-2, 0]) s.place('tile-1x2', 'lego-72', x, PLATE_H, 17)
  for (const x of [-2, 1]) {
    s.place('tile-1x2', 'tan', x, PLATE_H, 8, 1)
    s.place('tile-1x2', 'lego-297', x, PLATE_H, 18, 1)
  }

  return s.bricks
}

/** ②a 石中剑 (embedded inside ②): solid brick-built silver blade & gilded crossguard atop the boulder (zero floating). */
const buildStoneSwordBlade = () => {
  const s = createBrickSink('sword')
  s.place('brick-1x1', 'white', 0, 2.8, 14, 0)
  s.place('brick-1x1', 'white', 0, 4.0, 14, 0)
  s.place('plate-1x2', 'yellow', -1, 5.2, 14, 0)
  s.place('brick-1x1', 'yellow', 0, 5.6, 14, 0)
  s.place('round-1x1-plate', 'pearl-gold', 0, 6.8, 14, 0)
  return s.bricks
}

/** ③ 湖中仙女之湖: X[-46,-22] Z[10,28] (24x18), including the shore-side waiting bay. */
const buildLadyLake = () => {
  const s = createBrickSink('lake')
  // North & South green lake banks (X[-46,-26] Z[10,12] & Z[26,28])
  s.plateStripX(-46, -26, 10, 12, 0, 'green')
  s.plateStripX(-46, -26, 26, 28, 0, 'green')
  // West green bank (X[-46,-42] Z[12,26])
  s.place('plate-4x6', 'green', -46, 0, 12, 1)
  s.place('plate-4x6', 'green', -46, 0, 18, 1)
  s.place('plate-2x4', 'green', -46, 0, 24, 0)

  // East wooden jetty X[-30,-26] Z[12,26] (studded flat y = 0..0.4 for ar-area-lake-shore)
  s.plateStripZ(-30, -26, 12, 26, 0, 'tan')
  // Jetty corner lantern bollards (far from (-28,18))
  for (const z of [12, 25]) {
    s.place('brick-1x1', 'brown', -27, PLATE_H, z, 0)
    s.place('brick-1x1', 'brown', -27, 1.6, z, 0)
    s.place('round-1x1-plate', 'yellow', -27, 2.8, z, 0)
  }

  // Translucent blue water basin X[-42,-30] Z[12,26] (12x14)
  s.place('plate-4x10', 'trans-blue', -42, 0, 12, 1)
  s.place('plate-4x10', 'trans-blue', -38, 0, 12, 1)
  s.place('plate-4x10', 'trans-blue', -34, 0, 12, 1)
  s.place('plate-4x6', 'trans-blue', -42, 0, 22, 0)
  s.place('plate-4x6', 'trans-blue', -36, 0, 22, 0)

  // Shimmering arcane water glints around lake center (leaving (-36,18) clear)
  for (const [x, z] of [[-39, 15], [-33, 15], [-39, 21], [-33, 21]] as const) {
    s.place('hogwarts-ldraw-6141', 'lego-43', x, PLATE_H, z, 0)
  }
  // Full-bodied 4x4 lakeside trees & standing stone monolith along west bank
  addArthurTree(s, -46, 10, PLATE_H, { trunkLayers: 3 })
  addArthurTree(s, -46, 24, PLATE_H, { trunkLayers: 3 })
  s.place('brick-2x2', 'gray', -45, PLATE_H, 18, 0)
  s.place('brick-2x2', 'gray', -45, 1.6, 18, 0)
  s.place('brick-2x2', 'tan', -45, 2.8, 18, 0)
  s.place('slope-2x2', 'gray', -45, 4.0, 18, 0)

  // A broken, low shoreline rather than a rectangular blue tray. The
  // southern shoal stops before the jetty and the lake landing stays bare.
  for (const [x, z] of [[-42, 12], [-40, 12], [-42, 14], [-42, 24], [-34, 24], [-32, 24]]) {
    s.place('plate-2x2', 'green', x, PLATE_H, z)
  }
  for (const [x, z] of [[-42, 12], [-34, 24], [-32, 24]]) {
    s.place('slope-2x2', 'lego-72', x, 0.8, z, z === 12 ? 2 : 0)
  }
  for (const [x, z] of [[-40, 12], [-42, 14], [-42, 24]]) {
    s.place('brick-round-1x1', 'green', x, 0.8, z)
    s.place('round-1x1-plate', 'tan', x, 2, z)
    s.place('slope-cheese-1x1', 'lego-288', x + 1, 0.8, z + 1, 2)
  }
  for (const [x, z] of [[-40, 17], [-35, 22], [-32, 16]]) {
    s.place('round-1x1-plate', 'green', x, PLATE_H, z)
    s.place('round-1x1-plate', 'white', x, 0.8, z)
  }

  // A shore-side waiting bay, not a new dock or a boat. It can be entered
  // from the north road or from the east jetty without stepping into water.
  // Leave the old jetty posts, landing marks and every existing brick ID alone.
  const bay = createBrickSink('lake-waiting')
  bay.place('plate-2x4', 'tan', -26, 0, 16)
  bay.place('plate-2x4', 'brown', -26, 0, 18)
  bay.place('plate-2x4', 'tan', -26, 0, 20)
  // A low backed-by-the-bank seat makes this a stopping place. Its east
  // edge is out of the walking lane and much lower than the old lanterns.
  bay.place('brick-1x1', 'lego-72', -23, PLATE_H, 17)
  bay.place('brick-1x1', 'lego-72', -23, PLATE_H, 20)
  bay.place('plate-1x4', 'brown', -23, 1.6, 17, 1)
  return [...s.bricks, ...bay.bricks]
}

/** ④ 绿礼拜堂: X[-46,-30] Z[-32,-16] (16x16), 14.4H mossy rocky mound with bridged 4-stud east entrance Z[-26,-22]. */
const buildGreenChapel = () => {
  const s = createBrickSink('greenchapel')
  // West 4-stud-thick cliff X[-46,-42] Z[-32,-16] (height 7.2)
  s.place('hogwarts-ldraw-6082', 'lego-28', -46, 0, -32, 1) // X[-46,-42] Z[-32,-22]
  s.wallZ2(-46, -22, -16, 0, 6, stone2('gray', 'tan'))
  s.wallZ2(-44, -22, -16, 0, 6, stone2('tan', 'gray'))

  // Towering 8x4x7.2 mound peak 47543 seated 100% on the 4-stud west cliff (height 14.4!)
  s.place('hogwarts-ldraw-47543', 'lego-72', -46, 7.2, -28, 1) // rotated -> X[-46,-42] Z[-28,-20]
  s.place('plate-2x4', 'green', -46, 7.2, -32, 0)
  s.place('plate-2x4', 'green', -46, 7.2, -30, 0)
  s.place('plate-2x4', 'green', -46, 7.2, -20, 0)
  s.place('plate-2x4', 'green', -46, 7.2, -18, 0)

  // North & South 2-stud rock walls X[-42,-30] (height 7.2)
  s.wallX2(-42, -30, -32, 0, 6, stone2('gray', 'tan'))
  s.wallX2(-42, -30, -18, 0, 6, stone2('gray', 'tan'))

  // East mound flanks leaving 4-stud entrance at Z[-26,-22] + bridged 6-stud arch 92950 (10.8H!)
  s.wallZ2(-32, -30, -26, 0, 6, stone2('gray'))
  s.wallZ2(-32, -22, -18, 0, 6, stone2('gray'))
  s.place('hogwarts-ldraw-92950', 'lego-19', -32, 7.2, -27, 1)
  s.place('hogwarts-ldraw-92950', 'lego-19', -31, 7.2, -27, 1)
  s.place('brick-2x4', 'gray', -32, 8.4, -26, 1)
  s.place('slope-2x2', 'green', -32, 9.6, -25, 0)

  // Mossy green roof plates & rock crags seated 100% on north & south walls
  s.plateStripX(-42, -30, -32, -30, 7.2, 'green')
  s.plateStripX(-42, -30, -18, -16, 7.2, 'green')
  s.place('hogwarts-ldraw-38317', 'lego-72', -38, 7.6, -32, 0)
  s.place('hogwarts-ldraw-38317', 'lego-72', -38, 7.6, -18, 0)
  s.place('slope-2x2', 'green', -42, 7.6, -32, 0)
  s.place('slope-2x2', 'green', -42, 7.6, -18, 2)

  // Interior mossy altar floor & corner rocks (leaving (-38,-26) standable!)
  s.place('plate-4x6', 'green', -40, 0, -28, 0)
  s.place('slope-2x2', 'green', -42, 0, -28, 2)
  s.place('slope-2x2', 'green', -42, 0, -22, 0)

  // Carry the mass of the tall western crag down to a low moss shelf.
  // Leave the eastern opening and the line to the altar completely clear.
  for (const [x, z, courses] of [[-42, -30, 4], [-40, -30, 2], [-36, -30, 1], [-42, -20, 2]]) {
    for (let i = 0; i < courses; i++) s.place('brick-2x2', 'lego-28', x, i * BRICK_H, z)
    s.place('slope-2x2', 'green', x, courses * BRICK_H, z, z === -30 ? 2 : 0)
  }
  for (const [x, z] of [[-40, -32], [-34, -32], [-40, -18]]) {
    s.place('slope-2x2', 'green', x, 7.6, z, 1)
  }

  return s.bricks
}

/** ⑤ 摩根勒菲的城堡: X[30,46] Z[-34,-18] (16x16), asymmetric dark gothic fortress; sole west gate Z[-28,-24] bridged by 92950. */
const buildMorganCastle = () => {
  const s = createBrickSink('morgan')
  // Full interior dark stone floor X[32,44] Z[-32,-20] (12x12)
  s.place('plate-6x12', 'black', 32, 0, -32, 0)
  s.place('plate-6x12', 'black', 32, 0, -26, 0)

  // Solid 2-stud-thick dark-stone perimeter walls (7 courses = 8.4 studs tall!)
  s.wallX2(30, 46, -34, 0, 7, stone2('black', 'gray'))
  s.wallX2(30, 46, -20, 0, 7, stone2('black', 'gray'))
  s.wallZ2(44, -32, -20, 0, 7, stone2('black', 'gray'))
  // West wall flanks leaving sole 4-stud opening at X[30,32] Z[-28,-24]
  s.wallZ2(30, -32, -28, 0, 7, stone2('black', 'gray'))
  s.wallZ2(30, -24, -20, 0, 7, stone2('black', 'gray'))
  // Bridged twin 6-stud gate arches 92950 + dark spire (13.2H)
  s.place('hogwarts-ldraw-92950', 'lego-19', 30, 8.4, -29, 1)
  s.place('hogwarts-ldraw-92950', 'lego-19', 31, 8.4, -29, 1)
  s.place('brick-2x4', 'black', 30, 9.6, -28, 1)
  s.place('cone-2x2', 'lego-72', 30, 10.8, -27, 0)

  // A single high watch lantern at the far end of a lower, jagged skyline.
  const lantern = createBrickSink('morgan-lantern')
  for (const [x, z] of [[30, -34], [44, -34], [30, -20], [44, -20]] as const) {
    s.place('brick-2x2', 'black', x, 8.4, z, 0)
    s.place('brick-2x2', 'gray', x, 9.6, z, 0)
    const high = x === 44 && z === -34
    if (high) {
      lantern.place('brick-2x2', 'black', x, 10.8, z)
      lantern.place('brick-2x2', 'black', x, 12, z)
      lantern.place('plate-2x4', 'black', x - 2, 13.2, z)
      for (const xx of [x - 2, x + 1]) lantern.wallZ1(xx, z, z + 2, 13.6, 3, stone1('black'))
      for (const zz of [z, z + 1]) lantern.wallX1(x - 1, x + 1, zz, 13.6, 3, stone1('trans-red'))
      lantern.place('plate-2x4', 'black', x - 2, 17.2, z)
      for (const xx of [x - 2, x]) lantern.place('slope-2x2', 'lego-72', xx, 17.6, z, xx === x ? 1 : 3)
    }
    s.place('cone-2x2', 'lego-72', high ? x - 1 : x, high ? 18.8 : 10.8, z)
  }
  // Dark fortress crag spires seated cleanly on wall tops at y = 8.4 (height 12.0H)
  s.place('hogwarts-ldraw-38317', 'lego-72', 36, 8.4, -34, 0)
  s.place('hogwarts-ldraw-38317', 'lego-72', 36, 8.4, -20, 0)
  s.place('hogwarts-ldraw-38317', 'lego-72', 44, 8.4, -28, 1)

  // Interior crimson drapes (3245c lego-320) & purple magic orbs (6141 lego-52), clear of (38,-28) & (40,-24)
  for (const [x, z] of [[33, -32], [41, -32], [33, -21], [41, -21]] as const) {
    s.place('hogwarts-ldraw-3245c', 'lego-320', x, PLATE_H, z, 0)
    s.place('hogwarts-ldraw-6141', 'lego-52', x, 2.8, z, 0)
  }

  return [...s.bricks, ...lantern.bricks].sort((a, b) => a.pose.yStud - b.pose.yStud)
}

/** ⑥ 渔夫王城堡: X[12,30] Z[10,28] (18x18), 12.4H weathered stronghold with south and east gatehouses and a north postern. */
const buildFisherCastle = () => {
  const s = createBrickSink('fisher')
  // Full studded interior stone hall floor X[14,28] Z[12,26] (14x14)
  s.place('plate-6x12', 'gray', 14, 0, 12, 0)
  s.place('plate-2x6', 'tan', 26, 0, 12, 1)
  s.place('plate-6x12', 'gray', 14, 0, 18, 0)
  s.place('plate-2x6', 'tan', 26, 0, 18, 1)
  s.plateStripX(14, 28, 24, 26, 0, 'gray')

  // Weathered 2-stud perimeter walls (6 courses = 7.2 studs)
  // Keep the battered north wall, with a four-stud pilgrims’ postern
  // aligned to the northern path. The two independent seals stay intact.
  s.wallX2(12, 16, 10, 0, 6, stone2('gray', 'tan'))
  s.wallX2(20, 30, 10, 0, 6, stone2('gray', 'tan'))
  s.place('hogwarts-ldraw-92950', 'lego-19', 15, 7.2, 10)
  s.place('hogwarts-ldraw-92950', 'lego-19', 15, 7.2, 11)
  s.place('brick-1x2', 'gray', 21, 7.2, 10, 1)
  s.place('plate-2x4', 'gray', 16, 0, 10)
  s.wallZ2(12, 12, 28, 0, 6, stone2('gray', 'tan'))
  // South wall flanks leaving 4-stud main gate at X[19,23] Z[26,28]
  s.wallX1(14, 19, 26, 0, 6, stone1('gray', 'lego-72'))
  s.wallX1(14, 19, 27, 0, 6, stone1('gray', 'lego-72'))
  s.wallX1(23, 30, 26, 0, 6, stone1('gray', 'lego-72'))
  s.wallX1(23, 30, 27, 0, 6, stone1('gray', 'lego-72'))
  // South bridged gatehouse (twin 92950 arches spanning X[18,24] -> 12.4H!)
  s.place('hogwarts-ldraw-92950', 'lego-19', 18, 7.2, 26, 0)
  s.place('hogwarts-ldraw-92950', 'lego-19', 18, 7.2, 27, 0)
  s.place('plate-2x6', 'tan', 18, 8.4, 26, 0)
  s.place('brick-2x4', 'gray', 19, 8.8, 26, 0)
  s.place('cone-2x2', 'lego-72', 20, 10.0, 26, 0)

  // East wall flanks leaving 4-stud bridge gate at X[28,30] Z[17,21]
  s.wallZ1(28, 12, 17, 0, 6, stone1('gray', 'lego-72'))
  s.wallZ1(29, 12, 17, 0, 6, stone1('gray', 'lego-72'))
  s.wallZ1(28, 21, 26, 0, 6, stone1('gray', 'lego-72'))
  s.wallZ1(29, 21, 26, 0, 6, stone1('gray', 'lego-72'))
  // East bridged gatehouse (twin 92950 arches spanning Z[16,22] -> 12.4H!)
  s.place('hogwarts-ldraw-92950', 'lego-19', 28, 7.2, 16, 1)
  s.place('hogwarts-ldraw-92950', 'lego-19', 29, 7.2, 16, 1)
  s.place('plate-2x6', 'tan', 28, 8.4, 16, 1)
  s.place('brick-2x4', 'gray', 28, 8.8, 17, 1)
  s.place('cone-2x2', 'lego-72', 28, 10.0, 18, 0)

  // Weathered corner bastions & battlements (10.8H)
  for (const [x, z] of [[12, 10], [28, 10], [12, 26]] as const) {
    s.place('brick-2x2', 'gray', x, 7.2, z, 0)
    s.place('brick-2x2', 'tan', x, 8.4, z, 0)
    s.place('slope-2x2', 'gray', x, 9.6, z, 0)
  }
  s.place('hogwarts-ldraw-2456', 'lego-71', 22, 7.2, 10, 0)

  // Fisher King's north sickbed dais on integer studs (leaving (22,22) open)
  s.place('plate-2x6', 'tan', 18, PLATE_H, 12, 0)
  s.place('hogwarts-ldraw-2343', 'lego-297', 18, 0.8, 12, 0)
  s.place('round-1x1-plate', 'orange', 23, 0.8, 12, 0)

  // Keep the road and the bridge flush with the hall. A two-stud gap
  // makes the player fall and catch on the far lip before landing.
  s.place('plate-2x4', 'gray', 19, 0, 26)
  s.place('plate-2x4', 'gray', 28, 0, 17, 1)

  // An intact bay over the sickbed dissolves into stumps on the east.
  // The new postern is the only opening along this northern wall.
  for (const [x, layers] of [[16, 3], [21, 3], [22, 2], [26, 1]]) {
    s.wallZ1(x, 10, 12, 8.4, layers, stone1('gray', 'tan'))
    if (x > 21) s.place('slope-cheese-1x1', 'lego-72', x, 8.4 + layers * BRICK_H, 11, 1)
  }
  s.place('hogwarts-ldraw-92950', 'lego-19', 16, 12, 11)
  s.place('plate-1x4', 'gray', 16, 13.2, 11)
  s.place('slope-cheese-1x1', 'lego-72', 16, 13.6, 11, 1)
  s.place('tile-1x2', 'white', 19, 0.8, 12, 1)
  s.place('tile-2x2', 'lego-320', 20, 0.8, 12)
  s.place('tile-1x2', 'lego-320', 22, 0.8, 12, 1)
  for (const [x, z] of [[12, 14], [12, 16], [12, 22], [28, 23]]) {
    s.place('brick-2x2', 'lego-28', x, 7.2, z)
    s.place('slope-2x2', 'gray', x, 8.4, z, x === 12 ? 0 : 2)
  }

  return s.bricks
}

/** ⑦ 危险礼拜堂: X[34,46] Z[-6,6] (12x12), gothic trial chapel; sole west gate Z[-2,2] bridged by 92950. */
const buildPerilousChapel = () => {
  const s = createBrickSink('perilous')
  // Full 8x8 studded stone floor covering X[36,44] Z[-4,4] (supports altar & candle on every corner)
  s.place('plate-4x6', 'gray', 36, 0, -4, 0)
  s.place('plate-4x6', 'gray', 36, 0, 0, 0)
  s.place('plate-2x4', 'gray', 42, 0, -4, 1)
  s.place('plate-2x4', 'gray', 42, 0, 0, 1)

  // Solid 2-stud-thick perimeter walls (6 courses = 7.2 studs)
  s.wallX2(34, 46, -6, 0, 6, stone2('gray', 'black'))
  s.wallX2(34, 46, 4, 0, 6, stone2('gray', 'black'))
  s.wallZ2(44, -4, 4, 0, 6, stone2('gray', 'black'))
  // West wall flanks leaving sole 4-stud opening at X[34,36] Z[-2,2]
  s.wallZ2(34, -4, -2, 0, 6, stone2('gray', 'black'))
  s.wallZ2(34, 2, 4, 0, 6, stone2('gray', 'black'))
  // West bridged gatehouse (twin 92950 arches spanning Z[-3,3] -> 12.4H)
  s.place('hogwarts-ldraw-92950', 'lego-19', 34, 7.2, -3, 1)
  s.place('hogwarts-ldraw-92950', 'lego-19', 35, 7.2, -3, 1)
  s.place('plate-2x6', 'gray', 34, 8.4, -3, 1)
  s.place('brick-2x4', 'black', 34, 8.8, -2, 1)
  s.place('cone-2x2', 'lego-72', 34, 10.0, -1, 0)

  // Gothic pointed arch windows (13965 lego-19), corner pinnacles & east bell-gable (12.0H)
  s.place('hogwarts-ldraw-13965', 'lego-19', 38, 7.2, -6, 1)
  s.place('hogwarts-ldraw-13965', 'lego-19', 38, 7.2, 5, 1)
  for (const [x, z] of [[34, -6], [44, -6], [34, 4], [44, 4]] as const) {
    s.place('brick-2x2', 'gray', x, 7.2, z, 0)
    s.place('slope-2x2', 'gray', x, 8.4, z, 0)
  }
  s.place('brick-2x4', 'gray', 44, 7.2, -2, 1)
  s.place('brick-2x2', 'black', 44, 8.4, -1, 0)
  s.place('cone-2x2', 'lego-72', 44, 9.6, -1, 0)

  // East altar & lone candle on integer studs (clear of ar-hermit (41,0) and black knights (38,-2) / (38,3))
  s.place('plate-1x2', 'tan', 43, PLATE_H, -1, 1)
  s.place('brick-1x1', 'white', 43, 0.8, -1, 0)
  s.place('round-1x1-plate', 'orange', 43, 2.0, -1, 0)

  // Narrow amber slits between chamfered shoulders read as a substantially
  // darker trial room than the high blue apse across the Grail bridge.
  for (const z of [-5, 4]) {
    for (const y of [7.2, 8.4, 9.6]) s.place('brick-1x3', 'trans-orange', 38, y, z)
    for (const x of [36, 42]) {
      const outer = z < 0 ? -6 : 4
      s.place('brick-2x2', 'black', x, 7.2, outer)
      s.place('slope-2x2', 'lego-72', x, 8.4, outer, x === 36 ? 3 : 1)
    }
    s.place('plate-1x4', 'black', 38, 10.8, z)
    s.place('slope-2x2', 'lego-72', 38, 11.2, z < 0 ? -6 : 4, 3)
    s.place('slope-2x2', 'lego-72', 40, 11.2, z < 0 ? -6 : 4, 1)
  }

  return s.bricks
}

/** ⑧ 卡博内克圣杯礼拜堂: X[36,48] Z[12,26] (12x14), high-windowed sanctuary; sole west entrance Z[17,21] bridged by 92950. */
const buildCorbenic = () => {
  const s = createBrickSink('corbenic')
  // Studded interior nave floor X[38,42] Z[14,24]
  s.place('plate-4x10', 'tan', 38, 0, 14, 1)

  // Solid 2-stud-thick tan stone walls (6 courses = 7.2 studs)
  s.wallX2(36, 48, 12, 0, 6, stone2('tan'))
  s.wallX2(36, 48, 24, 0, 6, stone2('tan'))
  s.wallZ2(46, 14, 24, 0, 6, stone2('tan'))
  // West wall flanks leaving sole 4-stud opening at X[36,38] Z[17,21]
  s.wallZ1(36, 14, 17, 0, 6, stone1('tan'))
  s.wallZ1(37, 14, 17, 0, 6, stone1('tan'))
  s.wallZ1(36, 21, 24, 0, 6, stone1('tan'))
  s.wallZ1(37, 21, 24, 0, 6, stone1('tan'))
  // West bridged gatehouse (twin 92950 arches spanning Z[16,22] -> 12.4H)
  s.place('hogwarts-ldraw-92950', 'lego-19', 36, 7.2, 16, 1)
  s.place('hogwarts-ldraw-92950', 'lego-19', 37, 7.2, 16, 1)
  s.place('plate-2x6', 'tan', 36, 8.4, 16, 1)
  s.place('brick-2x4', 'tan', 36, 8.8, 17, 1)
  s.place('cone-2x2', 'blue', 36, 10.0, 18, 0)

  // Tall gothic window panels (60808, height 13.2!) & corner buttress pinnacles
  s.place('hogwarts-ldraw-60808', 'lego-19', 39, 7.2, 12, 0)
  s.place('hogwarts-ldraw-60808', 'lego-19', 39, 7.2, 25, 0)
  for (const [x, z] of [[36, 12], [44, 12], [36, 24], [44, 24]] as const) {
    s.place('brick-2x2', 'tan', x, 7.2, z, 0)
    s.place('slope-2x2', 'blue', x, 8.4, z, 0)
  }
  // Continue the bridge on the sanctuary side, clear of its removable seal.
  s.place('plate-2x4', 'tan', 36, 0, 17, 1)

  // Apse triptych: a luminous centre between two sea-blue lancets.
  // It sits wholly on the east wall, independent of the hidden relic.
  for (const z of [14, 22]) {
    s.place('brick-2x2', 'tan', 46, 7.2, z)
    s.place('brick-2x2', 'white', 46, 8.4, z)
    s.place('cone-2x2', 'blue', 46, 9.6, z)
  }
  for (const z of [16, 18, 20]) {
    const centre = z === 18
    s.wallZ1(47, z, z + 2, 7.2, 5, stone1('trans-blue'))
    s.wallZ1(46, z, z + 2, 7.2, 5, stone1(centre ? 'trans-yellow' : 'trans-cyan', 'white'))
  }
  s.place('plate-2x6', 'white', 46, 13.2, 16, 1)
  s.place('slope-2x2', 'blue', 46, 13.6, 16)
  s.place('slope-2x2', 'blue', 46, 13.6, 20, 2)
  s.place('brick-2x2', 'white', 46, 13.6, 18)
  s.place('cone-2x2', 'blue', 46, 14.8, 18)
  for (const z of [13, 24]) s.wallX1(39, 43, z, 7.2, 5, stone1('trans-blue', 'white'))

  // Three-tier studded stone Grail Altar at east end X[42,46] Z[17,21] + twin gilded statuettes (all integer studs!)
  s.place('plate-2x4', 'tan', 42, 0, 17, 1)
  s.place('plate-2x4', 'tan', 44, 0, 17, 1)
  s.place('plate-2x4', 'tan', 44, PLATE_H, 17, 1)
  s.place('plate-2x2', 'white', 44, 0.8, 18, 0)
  s.place('hogwarts-ldraw-90398', 'lego-297', 44, 0.8, 17, 0)
  s.place('hogwarts-ldraw-90398', 'lego-297', 44, 0.8, 20, 0)

  return s.bricks
}

/** ⑧a 圣杯 (embedded inside ⑧, initially hidden): gilded goblet 2343 + twin radiant gems 6141 on exact integer studs. */
const buildGrailRelic = () => {
  const s = createBrickSink('grail')
  s.place('hogwarts-ldraw-2343', 'lego-297', 44, 1.2, 18, 0)
  s.place('hogwarts-ldraw-6141', 'lego-46', 42, PLATE_H, 17, 0)
  s.place('hogwarts-ldraw-6141', 'lego-46', 42, PLATE_H, 20, 0)
  return s.bricks
}

/** ⑨ 卡姆兰战场: X[-22,2] Z[26,36] (24x10), open plain for full-party formation with corner war cairns & battle standards. */
const buildCamlannField = () => {
  const s = createBrickSink('camlann')
  // Four perimeter turf patches anchoring exact X[-22,2] Z[26,36], leaving central formation X[-20,0] Z[27,35] open
  s.place('plate-4x6', 'green', -22, 0, 26, 0)
  s.place('plate-4x6', 'tan', -22, 0, 32, 0)
  s.place('plate-4x6', 'green', -4, 0, 26, 0)
  s.place('plate-4x6', 'tan', -4, 0, 32, 0)

  // Solid brick-built war cairns & battle standards at the four outer corners (zero floating)
  for (const [x, z, bannerColor] of [
    [-22, 26, 'blue'],
    [-22, 34, 'red'],
    [1, 26, 'red'],
    [0, 34, 'blue'],
  ] as const) {
    // Narrow the road-side footing by one stud instead of bending the
    // incoming road straight into a solid cairn at X=0, Z=26.
    if (x === 1) s.place('brick-1x2', 'lego-28', x, PLATE_H, z, 1)
    else s.place('brick-2x2', 'lego-28', x, PLATE_H, z)
    s.place('brick-1x1', 'brown', x, 1.6, z, 0)
    s.place('brick-1x1', 'brown', x, 2.8, z, 0)
    s.place('brick-1x1', 'brown', x, 4.0, z, 0)
    s.place('slope-cheese-1x1', bannerColor, x, 5.2, z, 0)
  }

  // Confine the two ragged banks to the sidelines; the middle remains
  // level and bare for the party's endgame formation.
  for (const [x, z] of [[-22, 28], [-22, 32], [-20, 34], [-19, 26], [-4, 34]]) {
    s.place('plate-2x2', 'lego-28', x, PLATE_H, z)
    s.place('slope-cheese-1x1', 'lego-72', x, 0.8, z, 3)
    s.place('slope-cheese-1x1', 'lego-70', x + 1, 0.8, z + 1, 1)
  }

  return s.bricks
}

/** 机关① 荆棘结界: X[26,30] Z[-28,-24] (4x4), 7.2H dense bramble barrier sealing Morgan Castle until hidden. */
const buildMorganThorns = () => {
  const s = createBrickSink('thorns')
  // Solid 4x4 bramble base (5 courses = 6.0 studs)
  s.wallX2(26, 30, -28, 0, 5, stone2('black', 'gray'))
  s.wallX2(26, 30, -26, 0, 5, stone2('gray', 'black'))
  // Dark green thorn foliage & jagged spikes atop (y = 6.0..7.2, all integer studs!)
  s.place('slope-2x2', 'green', 26, 6.0, -28, 0)
  s.place('slope-2x2', 'green', 28, 6.0, -26, 2)
  for (const [x, z] of [[28, -28], [29, -28], [26, -25], [27, -25]] as const) {
    s.place('brick-1x1', 'black', x, 6.0, z, 0)
    s.place('slope-cheese-1x1', 'lego-288', x, 7.2, z, 0)
  }
  return s.bricks
}

/** 机关② 危险礼拜堂铁门: X[32,34] Z[-2,2] (2x4), 7.2H iron portcullis sealing Perilous Chapel until hidden. */
const buildPerilousDoor = () => {
  const s = createBrickSink('perilousdoor')
  // Solid 2x4 iron-barred stone doorway (5 courses = 6.0 studs)
  s.wallZ1(32, -2, 2, 0, 5, stone1('lego-72', 'black'))
  s.wallZ1(33, -2, 2, 0, 5, stone1('black', 'lego-72'))
  // Crenellated iron spikes crowning the gate on integer studs (y = 6.0..7.2)
  s.place('brick-1x1', 'black', 32, 6.0, -2, 0)
  s.place('brick-1x1', 'black', 32, 6.0, 1, 0)
  s.place('slope-2x2', 'black', 32, 6.0, -1, 3)
  return s.bricks
}

/** 机关③ 圣杯剑桥封印: X[30,36] Z[17,21] (6x4), 6.4H radiant barrier locked onto bridge deck until hidden. */
const buildGrailBridgeSeal = () => {
  const s = createBrickSink('grailbridge')
  // Four courses of dark bluish gray 2x6 beams seated cleanly atop y = 0.4 studded bridge deck
  for (let layer = 0; layer < 4; layer += 1) {
    const y = normalizeYStud(PLATE_H + layer * BRICK_H)
    s.place('hogwarts-ldraw-2456', 'lego-72', 30, y, 17, 0)
    s.place('hogwarts-ldraw-2456', 'lego-72', 30, y, 19, 0)
  }
  // Golden magical light barrier studs & center beacon atop the beams (y = 5.2..6.4)
  s.place('brick-2x2', 'yellow', 32, 5.2, 18, 0)
  for (let x = 30; x < 36; x += 1) {
    s.place('hogwarts-ldraw-6141', 'lego-46', x, 5.2, 17, 0)
    s.place('hogwarts-ldraw-6141', 'lego-46', x, 5.2, 20, 0)
  }
  return s.bricks
}

/** Main kingdom road network, studded Grail Bridge deck, and forest/Wasteland landmarks (zero overlap). */
const buildArthurRoadsAndWasteland = () => {
  const s = createBrickSink('road')
  // 1. Camelot south gate -> Sword Square north edge: X[-2,2] Z[4,8]
  s.plateStripZ(-2, 2, 4, 8, 0, 'tan')
  // 2. Sword Square south edge -> Camlann north edge: X[-2,2] Z[20,26]
  s.plateStripZ(-2, 2, 20, 26, 0, 'tan')
  // 3. Sword Square west edge -> Lake east jetty: X[-26,-8] Z[12,16]
  s.plateStripX(-26, -8, 12, 16, 0, 'tan')
  // 4. Camelot west gate -> Green Chapel east entrance: X[-26,-12] Z[-8,-4] + X[-30,-26] Z[-26,-4]
  s.plateStripX(-26, -12, -8, -4, 0, 'tan')
  s.plateStripZ(-30, -26, -26, -4, 0, 'tan')
  // 5. Camelot east gate -> Eastern Crossroads -> Morgan Thorns & Perilous Door
  s.plateStripX(12, 26, -8, -4, 0, 'tan')
  s.plateStripZ(22, 26, -28, -8, 0, 'tan')
  s.plateStripZ(22, 26, -4, 2, 0, 'tan')
  s.plateStripX(26, 32, -2, 2, 0, 'tan')
  // 6. South-east highway -> Wasteland -> Fisher South Gate
  s.plateStripZ(8, 12, 4, 32, 0, 'tan')
  s.plateStripX(12, 24, 28, 32, 0, 'tan')
  // Pale weathered stones mark the pilgrims’ northbound way, without
  // joining or concealing either of the actual seal structures.
  s.plateStripZ(16, 20, 6, 10, 0, 'tan')
  s.plateStripX(16, 26, 4, 6, 0, 'tan')
  s.plateStripZ(24, 28, 2, 4, 0, 'tan')
  // 7. Studded walkable Grail Bridge stone deck (y = 0..0.4) directly underneath struct-grail-bridge seal
  s.place('plate-2x6', 'tan', 30, 0, 17, 0)
  s.place('plate-2x6', 'tan', 30, 0, 19, 0)

  // Lush kingdom woodland trees strictly outside all roads, structures, and roster spawn points
  addArthurTree(s, -22, -16, 0, { trunkLayers: 3 })
  addArthurTree(s, -22, 18, 0, { trunkLayers: 3 })
  addArthurTree(s, 16, -22, 0, { trunkLayers: 3 })

  // Wasteland dark-tan patches & barren gnarled tree south of Fisher Castle (avoiding wraith spawns)
  s.place('plate-4x6', 'lego-28', 24, 0, 32, 0)
  addArthurTree(s, 25, 32, PLATE_H, { trunkLayers: 3, trunkColor: 'gray', leafColor: 'black' })

  // Complete the last stud of the west road and carry the north lane
  // between the existing turf patches; keep the bridge deck independent.
  s.place('plate-1x4', 'tan', -8, 0, 12, 1)
  s.place('plate-2x4', 'tan', -2, 0, 30)
  for (const z of [16, 21]) {
    s.place('plate-1x6', 'gray', 30, 0, z)
    for (const x of [30, 35]) {
      s.place('brick-1x1', 'tan', x, PLATE_H, z)
      s.place('round-1x1-plate', 'white', x, 1.6, z)
    }
  }

  return s.bricks
}

// ---------------------------------------------------------------------------
// Public deterministic BuildPlan entry point

export const buildArthurMapPlan = (locale: Locale = 'zh-CN'): BuildPlan => {
  const zh = locale === 'zh-CN'

  const builders: Record<ArthurStructureId, () => PlacedBrick[]> = {
    'struct-camelot': buildCamelot,
    'struct-sword-square': buildSwordSquare,
    'struct-stone-sword-blade': buildStoneSwordBlade,
    'struct-lady-lake': buildLadyLake,
    'struct-green-chapel': buildGreenChapel,
    'struct-morgan-castle': buildMorganCastle,
    'struct-fisher-castle': buildFisherCastle,
    'struct-perilous-chapel': buildPerilousChapel,
    'struct-corbenic': buildCorbenic,
    'struct-grail-relic': buildGrailRelic,
    'struct-camlann-field': buildCamlannField,
    'struct-morgan-thorns': buildMorganThorns,
    'struct-perilous-door': buildPerilousDoor,
    'struct-grail-bridge': buildGrailBridgeSeal,
  }

  const allBricks: PlacedBrick[] = []
  const structures: BrickStructure[] = []
  const steps: BuildStep[] = []

  for (const spec of ARTHUR_STRUCTURE_SPECS) {
    const pieceList = builders[spec.id]()
    const brickIds = pieceList.map((brick) => brick.id)
    allBricks.push(...pieceList)
    structures.push({
      id: spec.id,
      name: zh ? spec.nameZh : spec.nameEn,
      description: zh ? spec.descriptionZh : spec.descriptionEn,
      brickIds,
    })
    steps.push({
      id: `step-${spec.id}`,
      title: zh ? `搭建${spec.nameZh}` : `Build ${spec.nameEn}`,
      description: zh ? spec.descriptionZh : spec.descriptionEn,
      brickIds,
    })
  }

  const roadBricks = buildArthurRoadsAndWasteland()
  allBricks.push(...roadBricks)
  steps.push({
    id: 'step-ar-roads',
    title: zh ? '铺设王国干道与荒原地景' : 'Lay Kingdom Roads & Wasteland',
    description: zh ? '铺设贯通卡美洛、石中剑广场、绿礼拜堂、湖岸、渔夫王城堡与卡姆兰的干道及圣杯桥面。' : 'Lay the connecting stone roads, Grail Bridge deck, and Wasteland features.',
    brickIds: roadBricks.map((brick) => brick.id),
  })

  return {
    id: 'scenario-arthur-holy-grail-plan',
    title: zh ? '亚瑟王：卡美洛与圣杯之路' : 'King Arthur: Camelot & the Grail Quest',
    prompt: zh ? '亚瑟王与圆桌骑士：寻找圣杯世界地图' : 'King Arthur and the Knights of the Round Table world map',
    source: 'template-local',
    bricks: allBricks,
    steps,
    structures,
  }
}

// ---------------------------------------------------------------------------
// Stage 3: Cast (25 characters), initial state, and 7 node-graph storylines
// ---------------------------------------------------------------------------

export const ARTHUR_CAMPAIGN_ID = 'ar-holy-grail'

export const ARTHUR_ENTITY_IDS = {
  arthur: 'ar-arthur',
  merlin: 'ar-merlin',
  kay: 'ar-kay',
  guinevere: 'ar-guinevere',
  lancelot: 'ar-lancelot',
  gawain: 'ar-gawain',
  percival: 'ar-percival',
  galahad: 'ar-galahad',
  bors: 'ar-bors',
  mordred: 'ar-mordred',
  morgan: 'ar-morgan',
  greenKnight: 'ar-green-knight',
  ladyBertilak: 'ar-lady-bertilak',
  ladyLake: 'ar-lady-lake',
  fisherKing: 'ar-fisher-king',
  hermit: 'ar-hermit',
  blackKnight1: 'ar-black-knight-1',
  blackKnight2: 'ar-black-knight-2',
  wraith1: 'ar-wraith-1',
  wraith2: 'ar-wraith-2',
  wraith3: 'ar-wraith-3',
  illusion1: 'ar-illusion-1',
  illusion2: 'ar-illusion-2',
  rebel1: 'ar-rebel-1',
  rebel2: 'ar-rebel-2',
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
    essential?: boolean
    spark: WorldEntity['mind']['spark']
  },
): WorldEntity => {
  const definition = worldEntityDefinitionById.get(definitionId)
  if (!definition) throw new Error(`Unknown Arthur entity definition: ${definitionId}`)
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
  if (spec.essential) entity.essential = true
  entity.mind.spark = spec.spark
  return entity
}

const buildArthurCast = (locale: Locale): WorldEntity[] => {
  const zh = locale === 'zh-CN'
  const E = ARTHUR_ENTITY_IDS
  return [
    createCastEntity('knight', {
      id: E.arthur,
      name: zh ? '亚瑟' : 'Arthur',
      description: zh ? '凯爵士年轻的侍从，命中注定拔出石中剑、建立圆桌骑士团并踏上圣杯之路。' : 'Young squire to Sir Kay, destined to draw the Sword in the Stone and lead the Round Table.',
      factionId: 'blue',
      controller: 'player',
      x: 0, z: 11,
      essential: true,
      spark: {
        motive: zh ? '拔出石中剑，以公义凝聚圆桌并寻得圣杯，护住王国不坠内乱' : 'Draw the Sword in the Stone, unite the Round Table, and safeguard the realm.',
        temperament: zh ? '诚恳果断、看重荣誉与誓言' : 'Earnest, resolute, and bound by oath and honor.',
        voice: zh ? '坦荡温和而有王者担当' : 'Clear, warm, and steadily royal.',
        initiative: 0.8,
      },
    }),
    createCastEntity('court-wizard', {
      id: E.merlin,
      name: zh ? '梅林' : 'Merlin',
      description: zh ? '见证石中剑预言与圆桌初立的宫廷法师，洞悉危险席位与圣杯前兆。' : 'Court wizard who guides Arthur from the Sword in the Stone to the vision of the Grail.',
      factionId: 'blue',
      x: 3, z: 12,
      essential: true,
      spark: {
        motive: zh ? '引导亚瑟加冕并见证圆桌立誓，随后归隐湖畔' : 'Guide Arthur to his crown and the Grail oath before retiring to the lake.',
        temperament: zh ? '深邃从容、言语含蓄' : 'Deep, unhurried, and enigmatic.',
        voice: zh ? '低沉克制，常以古老预言点醒众人' : 'Measured and prophetic.',
        initiative: 0.65,
      },
    }),
    createCastEntity('knight', {
      id: E.kay,
      name: zh ? '凯爵士' : 'Sir Kay',
      description: zh ? '亚瑟的义兄与宫廷总管，嘴硬心善，拔剑之后始终效忠于王。' : 'Arthur’s foster brother and seneschal—sharp-tongued yet steadfastly loyal.',
      factionId: 'blue',
      x: -3, z: 12,
      essential: true,
      spark: {
        motive: zh ? '照看义弟亚瑟，替卡美洛守好门面与规矩' : 'Watch over Arthur and uphold Camelot’s discipline.',
        temperament: zh ? '直爽爱争强，但关键时刻忠心不二' : 'Blunt and proud, yet unfailingly loyal.',
        voice: zh ? '干脆带点调侃' : 'Brisk with dry humor.',
        initiative: 0.6,
      },
    }),
    createCastEntity('priest', {
      id: E.guinevere,
      name: zh ? '桂妮维亚' : 'Guinevere',
      description: zh ? '卡美洛王后，气度雍容，身处王权与旧情的微妙夹缝之中。' : 'Queen of Camelot, poised yet caught between royal duty and hidden affection.',
      factionId: 'blue',
      x: 2, z: -10,
      essential: true,
      spark: {
        motive: zh ? '守护卡美洛体面，在风波中保持王后的端庄与克制' : 'Preserve Camelot’s dignity and navigate court intrigue with grace.',
        temperament: zh ? '端庄敏锐、重情却克己' : 'Gracious, perceptive, and restrained.',
        voice: zh ? '温婉从容' : 'Poised and articulate.',
        initiative: 0.55,
      },
    }),
    createCastEntity('heavy-knight', {
      id: E.lancelot,
      name: zh ? '兰斯洛特' : 'Sir Lancelot',
      description: zh ? '湖上第一骑士，武艺冠绝圆桌，在忠君与倾慕王后之间备受煎熬。' : 'Foremost knight of the Round Table, torn between fealty to Arthur and devotion to Guinevere.',
      factionId: 'neutral',
      x: -24, z: 8,
      maxHealth: 230,
      essential: true,
      spark: {
        motive: zh ? '以无双武艺侍奉明主，并守住骑士应有的克制' : 'Serve a worthy king while keeping his honor unstained.',
        temperament: zh ? '英武傲岸、重情重诺' : 'Gallant, intense, and deeply bound by chivalry.',
        voice: zh ? '沉稳而有锋芒' : 'Composed and noble.',
        initiative: 0.7,
      },
    }),
    createCastEntity('knight', {
      id: E.gawain,
      name: zh ? '高文' : 'Sir Gawain',
      description: zh ? '亚瑟的外甥与圆桌中坚，勇于接下绿骑士的圣诞斩首之约。' : 'Arthur’s nephew who accepts the Green Knight’s Christmas beheading wager.',
      factionId: 'blue',
      x: -5, z: -6,
      essential: true,
      spark: {
        motive: zh ? '替王分忧、恪守骑士信义，直面绿礼拜堂之约' : 'Stand in for his king and honor his word at the Green Chapel.',
        temperament: zh ? '光明磊落、知耻而勇' : 'Honorable, courageous, and honest about his flaws.',
        voice: zh ? '坦率清朗' : 'Candid and forthright.',
        initiative: 0.72,
      },
    }),
    createCastEntity('grail-knight', {
      id: E.percival,
      name: zh ? '珀西瓦尔' : 'Sir Percival',
      description: zh ? '出自林间的纯朴圣杯骑士，唯有鼓起勇气向渔夫王发问，方能令荒原复苏。' : 'Forest-raised Grail knight whose courage to ask the Grail question heals the Wasteland.',
      factionId: 'neutral',
      x: -20, z: -4,
      spark: {
        motive: zh ? '追随圆桌之道，学会该问的圣杯之问' : 'Learn true chivalry and ask the question that heals the Fisher King.',
        temperament: zh ? '质朴赤诚、渐趋沉稳' : 'Sincere, earnest, and growing in wisdom.',
        voice: zh ? '诚恳直率' : 'Plainspoken and heartfelt.',
        initiative: 0.62,
      },
    }),
    createCastEntity('grail-knight', {
      id: E.galahad,
      name: zh ? '加拉哈德' : 'Sir Galahad',
      description: zh ? '能够安坐危险席位的无瑕骑士，肩负迎现圣杯的天命。' : 'The pure knight able to sit in the Siege Perilous and achieve the Holy Grail.',
      factionId: 'neutral',
      x: 0, z: -6,
      maxHealth: 210,
      spark: {
        motive: zh ? '护卫同伴抵达卡博内克，迎来真正的圣杯显现' : 'Reach Corbenic unblemished and achieve the Grail.',
        temperament: zh ? '澄澈坚定、无所畏惧' : 'Serene, unwavering, and fearless.',
        voice: zh ? '清越平缓' : 'Calm and luminous.',
        initiative: 0.68,
      },
    }),
    createCastEntity('knight', {
      id: E.bors,
      name: zh ? '鲍斯' : 'Sir Bors',
      description: zh ? '忠厚稳重的圆桌骑士，随加拉哈德并肩追寻圣杯。' : 'Steadfast Round Table knight accompanying Galahad on the Grail quest.',
      factionId: 'blue',
      x: 5, z: -6,
      essential: true,
      spark: {
        motive: zh ? '护持同袍走完圣杯之途' : 'Guard his companions along the Grail road.',
        temperament: zh ? '忠贞务实' : 'Devoted and grounded.',
        voice: zh ? '朴实坚定' : 'Plain and resolute.',
        initiative: 0.5,
      },
    }),
    createCastEntity('heavy-knight', {
      id: E.mordred,
      name: zh ? '莫德雷德' : 'Mordred',
      description: zh ? '随侍王座的年轻重甲骑士，野心暗藏；一旦王离开卡美洛，便可能举旗叛乱。' : 'Ambitious knight left as regent in Camelot—capable of seizing the throne if unchecked.',
      factionId: 'blue',
      x: 7, z: -2,
      essential: true,
      spark: {
        motive: zh ? '伺机夺取卡美洛王权，借宫廷裂痕动摇亚瑟统治' : 'Seize Camelot’s crown when Arthur departs on the Grail quest.',
        temperament: zh ? '冷峻隐忍、精于算计' : 'Cold, calculating, and resentful.',
        voice: zh ? '礼貌中藏着尖刺' : 'Polite yet barbed.',
        initiative: 0.64,
      },
    }),
    createCastEntity('enchantress', {
      id: E.morgan,
      name: zh ? '摩根勒菲' : 'Morgan le Fay',
      description: zh ? '精通暗影魔法的神秘女巫，觊觎王者之剑鞘并暗中联络莫德雷德。' : 'Sorceress of dark castle magic who covets Excalibur’s scabbard and plots with Mordred.',
      factionId: 'neutral',
      x: -6, z: -10,
      essential: true,
      spark: {
        motive: zh ? '骗走护身剑鞘、削弱亚瑟，坐看卡美洛崩解' : 'Steal the protective scabbard and undermine Arthur’s reign.',
        temperament: zh ? '神秘冷艳、步步为营' : 'Enigmatic, sharp, and scheming.',
        voice: zh ? '慵懒而带嘲讽' : 'Velvet-voiced and mocking.',
        initiative: 0.66,
      },
    }),
    createCastEntity('green-giant-knight', {
      id: E.greenKnight,
      name: zh ? '绿骑士' : 'The Green Knight',
      description: zh ? '通体翠绿、手持长柄巨斧的奇异巨汉，在圣诞宴提出一击换一击的考验。' : 'Towering emerald knight wielding a greataxe who tests Camelot’s honor with a beheading game.',
      factionId: 'neutral',
      x: 0, z: -3,
      essential: true,
      spark: {
        motive: zh ? '考验圆桌骑士的勇气、信义与诚实' : 'Test the Round Table’s courage, oath-keeping, and honesty.',
        temperament: zh ? '豪放戏谑、赏识真勇与谦卑' : 'Boisterous, theatrical, and appreciative of true honesty.',
        voice: zh ? '洪亮带笑' : 'Booming and jovial.',
        initiative: 0.6,
      },
    }),
    createCastEntity('priest', {
      id: E.ladyBertilak,
      name: zh ? '城堡女主人' : 'Lady Bertilak',
      description: zh ? '绿礼拜堂以东古堡的女主人，暗中将保命绿腰带赠予高文以试其诚。' : 'Mistress of the castle near the Green Chapel who offers Gawain the green girdle.',
      factionId: 'neutral',
      x: -26, z: -14,
      essential: true,
      spark: {
        motive: zh ? '赠出绿腰带考验骑士在生死前的诚实' : 'Offer the green girdle to test a knight’s honesty.',
        temperament: zh ? '温雅狡黠' : 'Charming and clever.',
        voice: zh ? '轻柔含笑' : 'Soft and knowing.',
        initiative: 0.45,
      },
    }),
    createCastEntity('lake-spirit', {
      id: E.ladyLake,
      name: zh ? '湖中仙女' : 'Lady of the Lake',
      description: zh ? '守护阿瓦隆与王者之剑的湖灵，在危难时刻以湖水托起倒地的亚瑟。' : 'Guardian spirit of the lake who bestows Excalibur and rescues Arthur in dire need.',
      factionId: 'neutral',
      x: -36, z: 18,
      essential: true,
      spark: {
        motive: zh ? '赐下王者之剑并在三次危难中护持亚瑟' : 'Bestow Excalibur and shelter Arthur up to three times before Camlann.',
        temperament: zh ? '空灵慈悲、恪守天命限度' : 'Ethereal, compassionate, yet bound by fate’s limits.',
        voice: zh ? '清澈如水波回响' : 'Clear and serene.',
        initiative: 0.5,
      },
    }),
    createCastEntity('priest', {
      id: E.fisherKing,
      name: zh ? '渔夫王' : 'The Fisher King',
      description: zh ? '身负难愈旧伤的圣杯守望者，唯有圣杯之问可令其痊愈、令荒原返青。' : 'Wounded keeper of the Grail castle whose healing restores the Wasteland.',
      factionId: 'neutral',
      x: 22, z: 22,
      essential: true,
      spark: {
        motive: zh ? '等待怀着怜悯发问的骑士到来，开启通往卡博内克的剑桥' : 'Await a compassionate knight to ask the Grail question and open the bridge to Corbenic.',
        temperament: zh ? '疲惫而尊贵' : 'Weary yet regal.',
        voice: zh ? '低缓隐忍' : 'Quiet and dignified.',
        initiative: 0.45,
      },
    }),
    createCastEntity('priest', {
      id: E.hermit,
      name: zh ? '隐士' : 'The Hermit',
      description: zh ? '居于危险礼拜堂的苦修隐士，点破解开渔夫王诅咒的关键之问。' : 'Ascetic sage of Chapel Perilous who reveals the Grail question.',
      factionId: 'neutral',
      x: 41, z: 0,
      essential: true,
      spark: {
        motive: zh ? '向通过试炼的骑士点明「圣杯侍奉的是谁」' : 'Reveal the Grail question to those who reach Chapel Perilous.',
        temperament: zh ? '古朴肃穆' : 'Austere and wise.',
        voice: zh ? '沉静简短' : 'Quiet and direct.',
        initiative: 0.4,
      },
    }),
    createCastEntity('heavy-knight', {
      id: E.blackKnight1,
      name: zh ? '黑骑士·甲' : 'Black Knight I',
      description: zh ? '驻守危险礼拜堂的黑甲试炼骑士。' : 'Armored black knight testing all who enter Chapel Perilous.',
      factionId: 'neutral',
      x: 38, z: -2,
      spark: {
        motive: zh ? '检验闯入危险礼拜堂者的谦卑与武勇' : 'Test the humility and arms of intruders in Chapel Perilous.',
        temperament: zh ? '冷硬严苛' : 'Stern and unyielding.',
        voice: zh ? '沉闷威严' : 'Grim and formal.',
        initiative: 0.55,
      },
    }),
    createCastEntity('heavy-knight', {
      id: E.blackKnight2,
      name: zh ? '黑骑士·乙' : 'Black Knight II',
      description: zh ? '驻守危险礼拜堂南侧的黑甲试炼骑士。' : 'Armored black knight guarding the south nave of Chapel Perilous.',
      factionId: 'neutral',
      x: 38, z: 3,
      spark: {
        motive: zh ? '与同伴守住危险礼拜堂' : 'Hold Chapel Perilous beside his fellow black knight.',
        temperament: zh ? '冷硬严苛' : 'Stern and watchful.',
        voice: zh ? '简短低沉' : 'Curt and heavy.',
        initiative: 0.55,
      },
    }),
    createCastEntity('skeleton', {
      id: E.wraith1,
      name: zh ? '荒原亡灵·一' : 'Wasteland Wraith I',
      description: zh ? '因荒原诅咒苏醒的古战场骷髅。' : 'Restless undead roaming the cursed Wasteland.',
      factionId: 'red',
      x: 8, z: 30,
      spark: { motive: zh ? '拦阻踏入荒原的生者' : 'Strike down the living.', temperament: zh ? '狂躁' : 'Fierce.', voice: zh ? '沙哑低吼' : 'Raspy hiss.', initiative: 0.5 },
    }),
    createCastEntity('skeleton', {
      id: E.wraith2,
      name: zh ? '荒原亡灵·二' : 'Wasteland Wraith II',
      description: zh ? '游荡于渔夫王城南荒原的亡灵。' : 'Restless undead south of the Fisher King’s castle.',
      factionId: 'red',
      x: 14, z: 34,
      spark: { motive: zh ? '袭击荒原过客' : 'Ambush travelers.', temperament: zh ? '狂躁' : 'Fierce.', voice: zh ? '沙哑低吼' : 'Raspy hiss.', initiative: 0.5 },
    }),
    createCastEntity('skeleton', {
      id: E.wraith3,
      name: zh ? '荒原亡灵·三' : 'Wasteland Wraith III',
      description: zh ? '游荡于枯树与断石间的亡灵。' : 'Undead warrior lurking among the Wasteland stones.',
      factionId: 'red',
      x: 20, z: 32,
      spark: { motive: zh ? '吞噬误入荒原的骑士' : 'Hunt knights in the Wasteland.', temperament: zh ? '狂躁' : 'Fierce.', voice: zh ? '沙哑低吼' : 'Raspy hiss.', initiative: 0.5 },
    }),
    createCastEntity('mage', {
      id: E.illusion1,
      name: zh ? '镜影骑士·一' : 'Mirror Illusion I',
      description: zh ? '摩根勒菲在大厅里唤出的幻影施法者。' : 'Arcane phantom conjured inside Morgan’s Hall.',
      factionId: 'red',
      x: 38, z: -28,
      spark: { motive: zh ? '拱卫摩根勒菲' : 'Defend Morgan le Fay.', temperament: zh ? '冷漠' : 'Cold.', voice: zh ? '空洞回声' : 'Hollow echo.', initiative: 0.55 },
    }),
    createCastEntity('mage', {
      id: E.illusion2,
      name: zh ? '镜影骑士·二' : 'Mirror Illusion II',
      description: zh ? '摩根勒菲在大厅里唤出的第二道幻影。' : 'Second arcane phantom inside Morgan’s Hall.',
      factionId: 'red',
      x: 40, z: -24,
      spark: { motive: zh ? '击退闯入古堡的圆桌骑士' : 'Repel intruders in Morgan’s Hall.', temperament: zh ? '冷漠' : 'Cold.', voice: zh ? '空洞回声' : 'Hollow echo.', initiative: 0.55 },
    }),
    createCastEntity('pikeman', {
      id: E.rebel1,
      name: zh ? '叛军枪兵·一' : 'Camlann Rebel I',
      description: zh ? '追随莫德雷德在卡姆兰列阵的叛军长枪兵。' : 'Rebel pikeman marshaled under Mordred’s banner at Camlann.',
      factionId: 'red',
      x: -14, z: 30,
      spark: { motive: zh ? '在卡姆兰替莫德雷德守住阵线' : 'Hold the Camlann line for Mordred.', temperament: zh ? '好战' : 'Militant.', voice: zh ? '呐喊' : 'Battle cry.', initiative: 0.55 },
    }),
    createCastEntity('pikeman', {
      id: E.rebel2,
      name: zh ? '叛军枪兵·二' : 'Camlann Rebel II',
      description: zh ? '守在莫德雷德身侧的叛军枪兵。' : 'Rebel pikeman flanking Mordred at Camlann.',
      factionId: 'red',
      x: -6, z: 32,
      spark: { motive: zh ? '冲垮亚瑟王军阵' : 'Break Arthur’s knights at Camlann.', temperament: zh ? '好战' : 'Militant.', voice: zh ? '呐喊' : 'Battle cry.', initiative: 0.55 },
    }),
  ]
}

const buildArthurStorylines = (locale: Locale): WorldScenarioRuntime[] => {
  const zh = locale === 'zh-CN'
  const E = ARTHUR_ENTITY_IDS
  const partyName = zh ? '圆桌' : 'Round Table'

  const grantClue = (entityId: string, id: string, textZh: string, textEn: string, tags: string[]): WorldScenarioAction => ({
    type: 'grant-clue',
    entityId,
    clue: { id, text: zh ? textZh : textEn, kind: 'fact', confidence: 1, tags },
  })
  const revokeClue = (entityId: string, clueId: string): WorldScenarioAction => ({
    type: 'revoke-clue',
    entityId,
    clueId,
  })
  // A march across sealed terrain is a scene cut, not a flight. Only the
  // final crossing from Camlann has a known, open approach to the jetty.
  const sceneCut = (): WorldTeleportAnimation => ({
    path: 'instant', durationSeconds: 1.4, easing: 'linear',
    departureEffects: ['fade'], travelEffects: [], arrivalEffects: ['fade'],
  })
  const lakeMist = (): WorldTeleportAnimation => ({
    path: 'instant', durationSeconds: 2, easing: 'ease-in-out',
    departureEffects: ['mist', 'fade'], travelEffects: [], arrivalEffects: ['mist', 'fade', 'spark'],
  })
  const shadowEscape = (): WorldTeleportAnimation => ({
    path: 'instant', durationSeconds: 1.8, easing: 'ease-out',
    departureEffects: ['spark', 'mist', 'fade'], travelEffects: [], arrivalEffects: ['fade'],
  })
  const avalonCrossing: WorldTeleportAnimation = {
    path: 'arc', durationSeconds: 3.6, easing: 'ease-in-out', arcRadiusStuds: 7, arcAngleDegrees: -20,
    departureEffects: ['mist'], travelEffects: ['mist'], arrivalEffects: ['mist', 'spark'],
  }
  const rescueMist = lakeMist()
  const tragedyRetreat = lakeMist()
  const teleportPoint = (
    entityId: string,
    x: number,
    z: number,
    options: { includeParty?: boolean; suppressAreaEvents?: boolean; animation?: WorldTeleportAnimation; focusCamera?: boolean } = {},
  ): WorldScenarioAction => ({
    type: 'teleport',
    entityId,
    target: { kind: 'waypoint', id: `point:${x},0,${z}` },
    ...options,
  })
  const summonLady = (): WorldScenarioAction => ({
    type: 'teleport',
    entityId: E.ladyLake,
    target: { kind: 'entity', id: E.arthur },
    animation: rescueMist,
  })
  const haltMordredPlot: WorldScenarioAction = {
    type: 'set-scenario-state',
    scenarioId: 'ar-side-mordred',
    state: 'halted',
    reason: zh ? '圣杯已尘埃落定，叛乱暗潮随之平息' : 'The Grail quest concludes, halting Mordred’s rebellion countdown',
  }

  // -------------------------------------------------------------------------
  // 1. Main storyline: ar-main-grail (11 milestones: ar-m1 .. ar-m11, 7 endings)
  // -------------------------------------------------------------------------
  const buildMainGraph = () => {
    const g = scenarioGraph()
    const m1 = g.wait('ar-m1', {
      default: { label: zh ? '询问石中剑预言' : 'Hear the prophecy', value: talkTo(E.arthur, E.merlin) },
    }, {
      title: zh ? '石中剑的预言' : 'Prophecy of the Sword in the Stone',
      description: zh ? '在石中剑广场与梅林交谈，听取石上铭文的预言。' : 'Speak with Merlin in the square to hear the inscription on the stone.',
    })
    const m2 = g.wait('ar-m2', {
      default: {
        label: zh ? '拔出石中剑' : 'Draw the sword',
        value: enters(E.arthur, 'ar-area-sword-stone', {
          conditions: { mode: 'all', conditions: [hasClue(E.arthur, 'ar-clue-sword-in-stone')] },
        }),
      },
    }, {
      title: zh ? '拔出石中剑' : 'Draw the Sword in the Stone',
      description: zh ? '走向广场中央巨石，拔出石中剑成为王者骑士。' : 'Step before the central stone to draw the sword and claim your crown.',
    })
    const m3 = g.wait('ar-m3', {
      default: { label: zh ? '卡美洛加冕' : 'Coronation at Camelot', value: enters(E.arthur, 'ar-area-throne') },
    }, {
      title: zh ? '卡美洛加冕' : 'Coronation at Camelot',
      description: zh ? '北上进入卡美洛城堡，登上北端王座台加冕称王。' : 'Enter Camelot and ascend the northern throne dais for coronation.',
    })
    const m4 = g.wait('ar-m4', {
      default: {
        label: zh ? '危险席位显现' : 'The Siege Perilous',
        value: talkTo(E.arthur, E.merlin, {
          conditions: { mode: 'all', conditions: [{ type: 'party-size', leaderId: E.arthur, comparison: 'gte', value: 4, aliveOnly: true }] },
        }),
      },
    }, {
      title: zh ? '危险席位' : 'The Siege Perilous',
      description: zh ? '集结至少四位圆桌同伴后与梅林交谈，见证加拉哈德坐上危险席位。' : 'With at least four companions in your party, speak with Merlin to witness Galahad take the Siege Perilous.',
    })
    const m5 = g.wait('ar-m5', {
      default: { label: zh ? '圣杯显现' : 'Vision of the Grail', value: afterSeconds(6) },
    }, {
      title: zh ? '圣杯显现' : 'Vision of the Holy Grail',
      description: zh ? '圆桌之上将浮现圣杯异象，众骑士立誓踏上圣杯之路。' : 'A vision of the Holy Grail appears above the Round Table.',
    })
    const m6 = g.wait('ar-m6', {
      default: {
        label: zh ? '踏入荒原' : 'Enter the Wasteland',
        value: enters(E.arthur, 'ar-area-wasteland', {
          alternatives: [enters(E.arthur, 'ar-area-fisher-hall')],
        }),
      },
    }, {
      title: zh ? '荒原的诅咒' : 'Curse of the Wasteland',
      description: zh ? '东南行经荒原，前往渔夫王城堡查明大地枯萎之谜。' : 'Travel southeast across the Wasteland toward the Fisher King’s castle.',
    })
    const m7 = g.wait('ar-m7', {
      default: { label: zh ? '觐见渔夫王' : 'Meet the Fisher King', value: talkTo(E.arthur, E.fisherKing) },
    }, {
      title: zh ? '圣杯行列与沉默' : 'The Silent Grail Procession',
      description: zh ? '在渔夫王主厅与受伤的渔夫王交谈，开启通往危险礼拜堂的铁门。' : 'Speak with the wounded Fisher King in his hall to open Chapel Perilous.',
    })
    const m8 = g.wait('ar-m8', {
      yield: {
        label: zh ? '谦卑者通过' : 'Humble passage',
        value: enters(E.arthur, 'ar-area-perilous-nave', {
          conditions: { mode: 'all', conditions: [hasClue(E.gawain, 'ar-clue-gawain-humility')] },
        }),
      },
      default: { label: zh ? '力战黑骑士' : 'Fight the Black Knights', value: enters(E.arthur, 'ar-area-perilous-nave') },
    }, {
      title: zh ? '危险礼拜堂' : 'Chapel Perilous',
      description: zh ? '步入危险礼拜堂中殿向隐士求问；若高文已获谦卑记号，黑骑士将和平让路。' : 'Enter Chapel Perilous to hear the Hermit’s question; Gawain’s humility wins peaceful passage.',
    })
    const m9PercivalCond: WorldScenarioCondition[] = [
      hasClue(E.arthur, 'ar-clue-grail-question'),
      { type: 'party-member', entityId: E.percival, status: 'active' },
      { type: 'entity-alive', entityId: E.percival, alive: true },
    ]
    const m9 = g.wait('ar-m9', {
      percival: {
        label: zh ? '珀西瓦尔发问' : 'Percival asks the question',
        value: talkTo(E.arthur, E.fisherKing, {
          conditions: { mode: 'all', conditions: m9PercivalCond },
          alternatives: [talkTo(E.percival, E.fisherKing, {
            conditions: { mode: 'all', conditions: [hasClue(E.arthur, 'ar-clue-grail-question')] },
          })],
        }),
      },
      default: {
        label: zh ? '亚瑟代为发问' : 'Arthur asks in his stead',
        value: talkTo(E.arthur, E.fisherKing, {
          conditions: { mode: 'all', conditions: [hasClue(E.arthur, 'ar-clue-grail-question')] },
        }),
      },
    }, {
      title: zh ? '再访渔夫王' : 'Return to the Fisher King',
      description: zh ? '带着隐士的圣杯之问再访渔夫王，治愈荒原并解封圣杯剑桥。' : 'Return to the Fisher King with the Hermit’s question to heal the land and unseal the Grail Bridge.',
    })

    const m10GoldenCond: WorldScenarioCondition[] = [
      { type: 'party-member', entityId: E.galahad, status: 'active' },
      { type: 'entity-alive', entityId: E.galahad, alive: true },
      { type: 'scenario-outcome', scenarioId: 'ar-side-mordred', outcomeId: 'ar-mordred-exiled' },
      { type: 'scenario-outcome', scenarioId: 'ar-side-lancelot', outcomeId: 'ar-lancelot-loyal' },
    ]
    const m10GalahadCond: WorldScenarioCondition[] = [
      { type: 'party-member', entityId: E.galahad, status: 'active' },
      { type: 'entity-alive', entityId: E.galahad, alive: true },
    ]
    const m10PercivalCond: WorldScenarioCondition[] = [
      { type: 'entity-alive', entityId: E.galahad, alive: false },
      { type: 'party-member', entityId: E.percival, status: 'active' },
      { type: 'entity-alive', entityId: E.percival, alive: true },
      hasClue(E.arthur, 'ar-clue-percival-asked'),
    ]
    const m10 = g.wait('ar-m10', {
      camlann: {
        label: zh ? '莫德雷德叛乱·转战卡姆兰' : 'Mordred rebels · March to Camlann',
        value: enters(E.arthur, 'ar-area-grail-altar', {
          conditions: {
            mode: 'all',
            conditions: [
              { type: 'scenario-outcome', scenarioId: 'ar-side-mordred', outcomeId: 'ar-mordred-rebelled' },
              { type: 'entity-alive', entityId: E.mordred, alive: true },
            ],
          },
        }),
      },
      goldenAge: {
        label: zh ? '圆桌永固' : 'Golden Age of Camelot',
        value: enters(E.arthur, 'ar-area-grail-altar', {
          conditions: { mode: 'all', conditions: m10GoldenCond },
          alternatives: [enters(E.galahad, 'ar-area-grail-altar', { conditions: { mode: 'all', conditions: m10GoldenCond } })],
        }),
      },
      galahad: {
        label: zh ? '加拉哈德取得圣杯' : 'Galahad achieves the Grail',
        value: enters(E.arthur, 'ar-area-grail-altar', {
          conditions: { mode: 'all', conditions: m10GalahadCond },
          alternatives: [enters(E.galahad, 'ar-area-grail-altar', { conditions: { mode: 'all', conditions: m10GalahadCond } })],
        }),
      },
      percival: {
        label: zh ? '荒原复苏' : 'The Wasteland Renewed',
        value: enters(E.arthur, 'ar-area-grail-altar', {
          conditions: { mode: 'all', conditions: m10PercivalCond },
          alternatives: [enters(E.percival, 'ar-area-grail-altar', { conditions: { mode: 'all', conditions: m10PercivalCond } })],
        }),
      },
      default: {
        label: zh ? '圣杯隐去' : 'The Grail Veiled',
        value: enters(E.arthur, 'ar-area-grail-altar', {
          conditions: {
            mode: 'all',
            conditions: [
              { type: 'entity-alive', entityId: E.galahad, alive: false },
              hasClue(E.arthur, 'ar-clue-percival-silent'),
            ],
          },
          alternatives: [enters(E.arthur, 'ar-area-grail-altar', {
            conditions: {
              mode: 'all',
              conditions: [
                { type: 'entity-alive', entityId: E.galahad, alive: false },
                { type: 'entity-alive', entityId: E.percival, alive: false },
              ],
            },
          })],
        }),
      },
    }, {
      title: zh ? '卡博内克的圣杯' : 'The Grail of Corbenic',
      description: zh ? '跨过圣杯剑桥进入卡博内克礼拜堂，根据圆桌诸事与骑士生死迎来最终圣杯结局或卡姆兰决战。' : 'Cross the Grail Bridge into Corbenic to face the Grail’s judgment—or march to Camlann if Mordred has rebelled.',
    })

    const m11 = g.wait('ar-m11', {
      avalon: {
        label: zh ? '亚瑟濒死·仙女载往阿瓦隆' : 'Arthur falls · Borne to Avalon',
        value: healthBelow(E.arthur, 0.15, {
          alternatives: [
            {
              eventType: 'damage',
              targetId: E.arthur,
              conditions: { mode: 'all', conditions: [{ type: 'health-ratio', entityId: E.arthur, comparison: 'lte', value: 0.15 }] },
            },
            downed(E.arthur),
          ],
        }),
      },
      scabbard: {
        label: zh ? '剑鞘护王·击杀莫德雷德' : 'Scabbard protects the King',
        value: defeated(E.mordred, {
          conditions: { mode: 'all', conditions: [hasClue(E.arthur, 'ar-clue-scabbard')] },
        }),
      },
      default: {
        label: zh ? '卡姆兰悲剧' : 'Tragedy of Camlann',
        value: defeated(E.mordred),
      },
    }, {
      title: zh ? '卡姆兰之战' : 'Battle of Camlann',
      description: zh ? '在卡姆兰平原与叛乱的莫德雷德决一死战。' : 'Face the rebel Mordred on the field of Camlann.',
    })

    g.chain(g.start('ar-main-start'), m1)

    // m1 -> m2
    g.chain(
      g.port(m1, 'default'),
      g.say('ar-m1-say', [
        [E.merlin, zh ? '亚瑟，石上铭文写道：凡能自石中拔出此剑者，乃不列颠天命之王。上前试一试吧。' : 'Arthur, the stone reads: whoso pulleth out this sword is rightwise king born of all Britain. Step forward and try.'],
      ]),
      g.act('ar-m1-clue', grantClue(E.arthur, 'ar-clue-sword-in-stone', '石上铭文：拔出此剑者即为生而为王者。', 'Inscription on the stone: whoever draws this sword is the rightful king.', ['石中剑', '预言'])),
      m2,
    )

    // m2 -> draw sword -> transform into crowned-knight -> join Kay & Merlin -> m3
    g.chain(
      g.port(m2, 'default'),
      g.acts('ar-m2-act', [
        hide({ kind: 'structure', id: 'struct-stone-sword-blade' }),
        { type: 'set-definition', entityId: E.arthur, definitionId: 'crowned-knight', healthMode: 'full' },
        { type: 'join-party', entityId: E.kay, leaderId: E.arthur, partyName, status: 'active' },
        { type: 'join-party', entityId: E.merlin, leaderId: E.arthur, partyName, status: 'active' },
        { type: 'adjust-relationship', fromId: E.kay, toId: E.arthur, trustDelta: 20, reason: zh ? '亚瑟拔出石中剑' : 'Arthur drew the Sword in the Stone' },
      ]),
      g.say('ar-m2-say', [
        [E.kay, zh ? '竟真的被你拔出来了……亚瑟，看来从今往后我得尊称你一声陛下了。' : 'You truly drew it… From this day on, Arthur, I kneel to my king.'],
        [E.arthur, zh ? '凯兄不必多礼。梅林，我们北上卡美洛，整顿圆桌！' : 'Rise, Brother Kay. Merlin, north to Camelot!'],
      ]),
      m3,
    )

    // m3 -> coronation -> Mordred joins -> Guinevere affinity +20 -> m4
    g.chain(
      g.port(m3, 'default'),
      g.acts('ar-m3-act', [
        story(
          zh ? '卡美洛加冕' : 'Coronation at Camelot',
          zh ? '亚瑟在卡美洛王座台加冕称王，圆桌初成，莫德雷德入席护驾。' : 'Arthur is crowned upon the dais of Camelot as Mordred takes a seat beside the throne.',
        ),
        { type: 'join-party', entityId: E.mordred, leaderId: E.arthur, partyName, status: 'active' },
        { type: 'adjust-relationship', fromId: E.guinevere, toId: E.arthur, affinityDelta: 20, reason: zh ? '卡美洛加冕大典' : 'Coronation at Camelot' },
      ]),
      g.say('ar-m3-say', [
        [E.guinevere, zh ? '愿卡美洛在陛下治下长享太平。' : 'May Camelot know peace beneath your crown, my lord.'],
        [E.mordred, zh ? '莫德雷德愿效犬马之劳，听候陛下差遣。' : 'Mordred stands ready at your command, Your Majesty.'],
      ]),
      m4,
    )

    // m4 -> Galahad appears & sits in Siege Perilous -> Galahad & Bors join -> m5
    g.chain(
      g.port(m4, 'default'),
      g.acts('ar-m4-show', [
        setFaction(E.galahad, 'blue'),
        teleportPoint(E.galahad, 0, -6),
        show({ kind: 'entity', id: E.galahad }),
      ]),
      g.say('ar-m4-say', [
        [E.merlin, zh ? '看那北侧的危险席位——唯有心无尘垢之人方能安坐。加拉哈德已经到来。' : 'Behold the Siege Perilous—only the spotless knight may sit there unharmed. Galahad has arrived.'],
        [E.galahad, zh ? '愿以赤诚之心追随陛下与诸位圆桌同袍，共寻圣杯。' : 'I pledge my sword to the Round Table and the quest for the Grail.'],
      ]),
      g.acts('ar-m4-join', [
        grantClue(E.arthur, 'ar-clue-siege-perilous', '加拉哈德安坐危险席位，圆桌圣杯之期已至。', 'Galahad sat unharmed in the Siege Perilous.', ['危险席位', '加拉哈德']),
        { type: 'join-party', entityId: E.galahad, leaderId: E.arthur, partyName, status: 'active' },
        { type: 'join-party', entityId: E.bors, leaderId: E.arthur, partyName, status: 'active' },
      ]),
      m5,
    )

    // m5 -> Grail Vision -> Merlin departs to Lake Shore -> m6
    g.chain(
      g.port(m5, 'default'),
      g.say('ar-m5-say', [
        [E.arthur, zh ? '圣杯的辉光掠过圆桌！众骑士随我立誓，踏上寻杯之路！' : 'The light of the Holy Grail has graced our table! Knights, swear the quest!'],
        [E.merlin, zh ? '陛下之路至此已明，老夫该去湖畔归隐了。前路吉凶，系于诸位本心。' : 'Your road is clear now, Majesty. I leave for the quiet lake; the realm’s fate rests in your hands.'],
      ]),
      g.acts('ar-m5-act', [
        grantClue(E.arthur, 'ar-clue-grail-vision', '圣杯在圆桌上显现，骑士们立誓踏上寻杯之旅。', 'The Grail appeared above the Round Table and the knights swore the quest.', ['圣杯', '立誓']),
        { type: 'leave-party', entityId: E.merlin },
        teleportPoint(E.merlin, -28, 18, { animation: { ...sceneCut(), durationSeconds: 1.8, departureEffects: ['spark', 'fade'] } }),
      ]),
      m6,
    )

    // m6 -> Wasteland curse: Fisher King at 25% HP, Wraiths appear -> m7
    g.chain(
      g.port(m6, 'default'),
      g.acts('ar-m6-act', [
        healthRatio(E.fisherKing, 0.25),
        show({ kind: 'entity', id: E.wraith1 }),
        show({ kind: 'entity', id: E.wraith2 }),
        show({ kind: 'entity', id: E.wraith3 }),
      ]),
      g.say('ar-m6-say', [
        [E.arthur, zh ? '这片大地枯萎死寂，亡灵横行……快护着队伍杀入渔夫王城堡！' : 'The land lies withered and haunted—press through to the Fisher King’s castle!'],
      ]),
      m7,
    )

    // m7 -> Silent procession -> open Perilous Door & spawn neutral Black Knights -> m8
    g.chain(
      g.port(m7, 'default'),
      g.say('ar-m7-say', [
        [E.fisherKing, zh ? '圣杯与长矛自厅前缓缓走过……可你们为何默然不语？去北边危险礼拜堂问问隐士吧，铁门已为你们打开。' : 'The Grail and bleeding lance passed before you, yet none spoke a word… Go north to Chapel Perilous and ask the Hermit; the iron gate stands unlocked.'],
      ]),
      g.acts('ar-m7-act', [
        grantClue(E.arthur, 'ar-clue-percival-silent', '骑士们在渔夫王大厅见到圣杯行列，却无人开口发问。', 'The knights watched the Grail procession in silence.', ['圣杯行列', '沉默']),
        setFaction(E.blackKnight1, 'neutral'),
        setFaction(E.blackKnight2, 'neutral'),
        show({ kind: 'entity', id: E.blackKnight1 }),
        show({ kind: 'entity', id: E.blackKnight2 }),
        hide({ kind: 'structure', id: 'struct-perilous-door' }),
      ]),
      m8,
    )

    // m8 -> Hermit reveals question; yield if Gawain has humility, else Black Knights turn red after 3s -> m9
    const m8Shared = (prefix: string) => [
      g.say(`${prefix}-hermit`, [
        [E.hermit, zh ? '当圣杯再现，你须怀着慈悲发问：「圣杯侍奉的是谁？」唯有此问能解开渔夫王与荒原的诅咒。' : 'Ask with compassion: “Whom does the Grail serve?” That question alone heals the Fisher King and the Wasteland.'],
      ]),
      g.act(`${prefix}-clue`, grantClue(E.arthur, 'ar-clue-grail-question', '隐士点明：见到圣杯时须问「圣杯侍奉的是谁？」', 'The Hermit revealed the question: “Whom does the Grail serve?”', ['圣杯之问', '隐士'])),
    ]
    g.chain(
      g.port(m8, 'yield'),
      ...m8Shared('ar-m8-yield'),
      g.say('ar-m8-yield-say', [
        [E.blackKnight1, zh ? '高文爵士腰间系着谦卑的绿带。谦卑者可以通过，我们绝不阻拦。' : 'Sir Gawain wears the green girdle of humility. The humble may pass in peace.'],
      ]),
      m9,
    )
    g.chain(
      g.port(m8, 'default'),
      ...m8Shared('ar-m8-fight'),
      g.delay('ar-m8-delay', 3),
      g.acts('ar-m8-hostile', [
        setFaction(E.blackKnight1, 'red'),
        setFaction(E.blackKnight2, 'red'),
        { type: 'issue-command', entityId: E.blackKnight1, command: { type: 'attack', target: { kind: 'entity', id: E.arthur } } },
        { type: 'issue-command', entityId: E.blackKnight2, command: { type: 'attack', target: { kind: 'entity', id: E.arthur } } },
      ]),
      m9,
    )

    // m9 -> Fisher King healed & Grail Bridge unsealed -> Percival asks vs Arthur asks -> m10
    const m9Shared = g.acts('ar-m9-shared', [
      healthRatio(E.fisherKing, 1.0),
      grantClue(E.arthur, 'ar-clue-wasteland-healed', '渔夫王旧伤痊愈，荒原重现生机，通往卡博内克的圣杯剑桥已解封。', 'The Fisher King is healed and the Grail Bridge to Corbenic is unsealed.', ['渔夫王', '剑桥']),
      hide({ kind: 'structure', id: 'struct-grail-bridge' }),
    ])
    g.chain(
      g.port(m9, 'percival'),
      g.say('ar-m9-percival-say', [
        [E.percival, zh ? '陛下，请容我问一句——那光辉流转的圣杯，侍奉的究竟是谁？' : 'My lord, forgive my earlier silence—whom does the Holy Grail serve?'],
        [E.fisherKing, zh ? '你终于问出来了！旧伤顷刻痊愈，东面圣杯剑桥的光幕已散，去卡博内克吧！' : 'At last the question is spoken! My wound closes, and the bridge east to Corbenic lies open!'],
      ]),
      g.acts('ar-m9-percival-act', [
        revokeClue(E.arthur, 'ar-clue-percival-silent'),
        grantClue(E.arthur, 'ar-clue-percival-asked', '珀西瓦尔怀着怜悯问出了圣杯之问。', 'Percival spoke the Grail question with compassion.', ['珀西瓦尔', '圣杯之问']),
        { type: 'adjust-relationship', fromId: E.fisherKing, toId: E.percival, affinityDelta: 40, reason: zh ? '珀西瓦尔问出圣杯之问' : 'Percival asked the Grail question' },
      ]),
      m9Shared,
      m10,
    )
    g.chain(
      g.port(m9, 'default'),
      g.say('ar-m9-default-say', [
        [E.arthur, zh ? '渔夫王，我代圆桌骑士问你：圣杯侍奉的究竟是谁？' : 'Fisher King, I ask on behalf of the Round Table: whom does the Grail serve?'],
        [E.fisherKing, zh ? '旧伤虽解，东面剑桥已开，能否得见圣杯真容，仍看登坛者的本心。' : 'My pain eases and the bridge opens; whether the Grail unveils itself rests on who approaches the altar.'],
      ]),
      m9Shared[0],
    )

    // m10 -> 5 branches: Camlann OR 4 Grail endings (Plan A narrow halt: halt ar-side-mordred only)
    g.chain(
      g.port(m10, 'camlann'),
      g.say('ar-m10-camlann-say', [
        [E.kay, zh ? '陛下不好了！快马急报，莫德雷德已在卡姆兰举旗称王，王国危在旦夕！' : 'Sire, dire news! Mordred has raised his rebel banner at Camlann!'],
        [E.arthur, zh ? '圣杯在前，王国在后——圆桌众将，随我急赴卡姆兰平叛！' : 'Then the Grail must wait—knights of the Round Table, ride with me to Camlann!'],
      ]),
      g.act('ar-m10-camlann-tp', teleportPoint(E.arthur, -10, 31, { includeParty: true, animation: sceneCut(), focusCamera: true })),
      m11,
    )
    g.chain(
      g.port(m10, 'goldenAge'),
      g.acts('ar-m10-golden-act', [
        show({ kind: 'structure', id: 'struct-grail-relic' }),
        { type: 'set-controller', entityId: E.galahad, controller: 'player', focusCamera: true },
        haltMordredPlot,
        story(
          zh ? '结局 · 圆桌永固' : 'Ending · Golden Age of Camelot',
          zh ? '内忧已除，兰斯洛特守住誓言，加拉哈德登坛迎现圣杯金辉，卡美洛迎来前所未有的盛世。' : 'With Mordred exiled and Lancelot true, Galahad unveils the Holy Grail and ushers in Camelot’s golden age.',
        ),
      ]),
      g.say('ar-m10-golden-say', [
        [E.galahad, zh ? '圣杯的光辉照遍卡美洛与荒原——圆桌同心，王国永固。' : 'The light of the Grail blesses Camelot and the healed land alike.'],
      ]),
      g.outcome('ar-m10-golden-end', 'ar-ending-golden-age', {
        title: zh ? '结局 · 圆桌永固' : 'Ending · Golden Age of Camelot',
        lock: true,
      }),
    )
    g.chain(
      g.port(m10, 'galahad'),
      g.acts('ar-m10-galahad-act', [
        show({ kind: 'structure', id: 'struct-grail-relic' }),
        { type: 'set-controller', entityId: E.galahad, controller: 'player', focusCamera: true },
        haltMordredPlot,
        story(
          zh ? '结局 · 加拉哈德取得圣杯' : 'Ending · Galahad Achieves the Grail',
          zh ? '无瑕骑士加拉哈德登上卡博内克祭坛，黄金圣杯在光柱中显现，圆桌百年追寻终告圆满。' : 'The spotless knight Galahad ascends Corbenic’s altar and achieves the Holy Grail.',
        ),
      ]),
      g.say('ar-m10-galahad-say', [
        [E.galahad, zh ? '圣杯已经显现，我辈此行无憾。' : 'The Holy Grail stands revealed; our quest is fulfilled.'],
      ]),
      g.outcome('ar-m10-galahad-end', 'ar-ending-galahad-grail', {
        title: zh ? '结局 · 加拉哈德取得圣杯' : 'Ending · Galahad Achieves the Grail',
        lock: true,
      }),
    )
    g.chain(
      g.port(m10, 'percival'),
      g.acts('ar-m10-percival-act', [
        show({ kind: 'structure', id: 'struct-grail-relic' }),
        haltMordredPlot,
        story(
          zh ? '结局 · 荒原复苏' : 'Ending · The Wasteland Renewed',
          zh ? '加拉哈德虽已陨落，曾怀怜悯发问的珀西瓦尔独自登坛，令圣杯降临甘露、荒原彻底复苏。' : 'Though Galahad fell, Percival—who spoke the compassionate question—unveils the Grail and renews the land.',
        ),
      ]),
      g.say('ar-m10-percival-say', [
        [E.percival, zh ? '加拉哈德的精神仍在，看啊，圣杯之光正洒向枯萎的大地！' : 'Galahad’s spirit endures—behold the Grail’s grace restoring the earth!'],
      ]),
      g.outcome('ar-m10-percival-end', 'ar-ending-wasteland-renewed', {
        title: zh ? '结局 · 荒原复苏' : 'Ending · The Wasteland Renewed',
        lock: true,
      }),
    )
    g.chain(
      g.port(m10, 'default'),
      g.acts('ar-m10-veiled-act', [
        haltMordredPlot,
        story(
          zh ? '结局 · 圣杯隐去' : 'Ending · The Grail Veiled',
          zh ? '祭坛上光芒渐熄，圣杯隐入迷雾之中——圆桌诸骑士终究无人配得上触碰圣杯真容。' : 'The radiance fades from the altar as the Holy Grail withdraws from unworthy eyes.',
        ),
      ]),
      g.say('ar-m10-veiled-say', [
        [E.arthur, zh ? '圣杯隐去了……纵然如此，我们仍要守住尚存的骑士之道。' : 'The Grail has veiled itself… Yet we must still guard what remains of our oath.'],
      ]),
      g.outcome('ar-m10-veiled-end', 'ar-ending-grail-veiled', {
        title: zh ? '结局 · 圣杯隐去' : 'Ending · The Grail Veiled',
        lock: true,
      }),
    )

    // m11 -> 3 Camlann endings (all lock + haltCampaign: true)
    g.chain(
      g.port(m11, 'avalon'),
      g.acts('ar-m11-avalon-act', [
        hide({ kind: 'entity', id: E.rebel1 }),
        hide({ kind: 'entity', id: E.rebel2 }),
        summonLady(),
      ]),
      // Relocation sets the simulation position immediately, but the player
      // still sees the full cue. Do not speak or log the ending mid-flight.
      g.delay('ar-m11-avalon-lady-arrives', rescueMist.durationSeconds),
      g.say('ar-m11-avalon-say', [
        [E.ladyLake, zh ? '别再挥剑了，陛下。顺着这道湖雾去，前面就是栈道。' : 'Lay down your sword, Majesty. Follow the mist; the jetty is just ahead.', { listenerId: E.arthur }],
      ]),
      g.act('ar-m11-avalon-tp', teleportPoint(E.arthur, -28, 18, { suppressAreaEvents: true, animation: avalonCrossing, focusCamera: true })),
      g.delay('ar-m11-avalon-king-arrives', avalonCrossing.durationSeconds),
      // Set the rescue health once Arthur is out of the fight, not where
      // stray hits can undo it during the Lady's arrival.
      g.act('ar-m11-avalon-act-4', healthRatio(E.arthur, 0.4)),
      g.act('ar-m11-avalon-act-5', story(
        zh ? '结局 · 卡姆兰·提前离场' : 'Ending · Camlann · Borne to Avalon',
        zh ? '亚瑟重伤离开卡姆兰。湖中仙女唤出的雾将他送到了栈道，战场留在了身后。阿瓦隆在湖雾之外。' : 'Wounded at Camlann, Arthur reaches the jetty on a current of mist called up by the Lady of the Lake. Behind him lies the battlefield; beyond the fog lies Avalon.',
      )),
      g.outcome('ar-m11-avalon-end', 'ar-ending-camlann-avalon', {
        title: zh ? '结局 · 卡姆兰·提前离场' : 'Ending · Camlann · Borne to Avalon',
        lock: true,
        haltCampaign: true,
      }),
    )
    g.chain(
      g.port(m11, 'scabbard'),
      g.acts('ar-m11-scabbard-act', [
        hide({ kind: 'entity', id: E.rebel1 }),
        hide({ kind: 'entity', id: E.rebel2 }),
        story(
          zh ? '结局 · 卡姆兰·剑鞘护王' : 'Ending · Camlann · Saved by the Scabbard',
          zh ? '莫德雷德伏诛，夺回的王者之剑鞘令亚瑟滴血未损，卡美洛历经劫波而重归安宁。' : 'Mordred falls, and the recovered scabbard keeps Arthur from mortal harm, preserving Camelot.',
        ),
      ]),
      g.say('ar-m11-scabbard-say', [
        [E.arthur, zh ? '叛乱已平，多亏夺回的剑鞘护体，卡美洛终究守住了。' : 'The rebellion is over. Thanks to the recovered scabbard, Camelot endures.'],
      ]),
      g.outcome('ar-m11-scabbard-end', 'ar-ending-camlann-survived', {
        title: zh ? '结局 · 卡姆兰·剑鞘护王' : 'Ending · Camlann · Saved by the Scabbard',
        lock: true,
        haltCampaign: true,
      }),
    )
    g.chain(
      g.port(m11, 'default'),
      g.acts('ar-m11-tragedy-act', [
        hide({ kind: 'entity', id: E.rebel1 }),
        hide({ kind: 'entity', id: E.rebel2 }),
        { type: 'set-health', entityId: E.arthur, mode: 'damage', value: 999 },
        summonLady(),
      ]),
      g.say('ar-m11-tragedy-say', [
        [E.arthur, zh ? '叛贼已除……请把王者之剑还回湖中，我的时代落幕了。' : 'The traitor falls… Return Excalibur to the lake; my reign closes.'],
        [E.ladyLake, zh ? '扶住我，陛下。我先带您到湖岸，阿瓦隆就在那片雾之后。' : 'Hold on to me, Majesty. I will take you to the shore. Avalon lies beyond the mist.'],
      ]),
      g.acts('ar-m11-tragedy-retreat', [
        // No flight over battlefield obstacles, and no boarding beat: the
        // scene ends on the existing jetty before the journey to Avalon.
        teleportPoint(E.arthur, -28, 18, { suppressAreaEvents: true, animation: tragedyRetreat, focusCamera: true }),
        // Background staging does not override the authored Arthur cue.
        teleportPoint(E.ladyLake, -28, 20, { suppressAreaEvents: true }),
      ]),
      g.delay('ar-m11-tragedy-mist', tragedyRetreat.durationSeconds),
      g.act('ar-m11-tragedy-record', story(
        zh ? '结局 · 卡姆兰悲剧' : 'Ending · Tragedy of Camlann',
        zh ? '莫德雷德倒下，但失去剑鞘护体的亚瑟已身负致命重伤。湖中仙女扶他离开战场，来到雾里的栈道。阿瓦隆在湖雾之外。' : 'Mordred falls, but without his scabbard Arthur suffers a mortal wound. The Lady of the Lake leads him from the battlefield to the mistbound jetty. Avalon lies beyond the fog.',
      )),
      g.outcome('ar-m11-tragedy-end', 'ar-ending-camlann', {
        title: zh ? '结局 · 卡姆兰悲剧' : 'Ending · Tragedy of Camlann',
        lock: true,
        haltCampaign: true,
      }),
    )

    return g.build()
  }

  // -------------------------------------------------------------------------
  // 2. Side 1: ar-side-round-table (圆桌集结)
  // -------------------------------------------------------------------------
  const buildRoundTableGraph = () => {
    const g = scenarioGraph()
    const s11 = g.wait('ar-s1-1', {
      default: {
        label: zh ? '高文入席' : 'Recruit Sir Gawain',
        value: talkTo(E.arthur, E.gawain, {
          conditions: { mode: 'all', conditions: [{ type: 'stage-status', scenarioId: 'ar-main-grail', stageId: 'ar-m3', status: 'completed' }] },
        }),
      },
    }, { title: zh ? '高文入席' : 'Sir Gawain Joins', description: zh ? '加冕后与圆桌旁的高文交谈邀其入队。' : 'Speak with Gawain after coronation to recruit him.' })
    const s12 = g.wait('ar-s1-2', {
      default: {
        label: zh ? '湖上骑士入队' : 'Recruit Sir Lancelot',
        value: talkTo(E.arthur, E.lancelot, {
          conditions: {
            mode: 'any',
            conditions: [
              { type: 'relationship', fromId: E.lancelot, toId: E.arthur, metric: 'affinity', comparison: 'gte', value: 25 },
              hasClue(E.arthur, 'ar-clue-excalibur'),
            ],
          },
        }),
      },
    }, { title: zh ? '湖上骑士' : 'Knight of the Lake', description: zh ? '凭高文举荐或王者之剑前往湖畔林地招募兰斯洛特。' : 'Recruit Lancelot by the lake with Gawain’s endorsement or Excalibur.' })
    const s13 = g.wait('ar-s1-3', {
      default: { label: zh ? '招募珀西瓦尔' : 'Recruit Sir Percival', value: talkTo(E.arthur, E.percival) },
    }, { title: zh ? '林中少年' : 'Boy of the Woods', description: zh ? '前往西部林间空地招募圣杯骑士珀西瓦尔。' : 'Recruit Percival in the western glade.' })

    const s13Check = g.check('ar-s1-3-check', {
      oath: {
        label: zh ? '圆桌满编誓约' : 'Full Round Table Oath',
        value: [{ type: 'party-size', leaderId: E.arthur, comparison: 'gte', value: 7, aliveOnly: true }],
      },
    }, { title: zh ? '圆桌规模判定' : 'Round Table Strength' })

    g.chain(g.start('ar-rt-start'), s11)
    g.chain(
      g.port(s11, 'default'),
      g.say('ar-s1-1-say', [
        [E.gawain, zh ? '舅父既登大宝，高文愿随侍圆桌。湖畔的兰斯洛特素重贤主，我愿为陛下举荐他！' : 'I pledge my blade to you, Uncle—and I will vouch for you to Lancelot by the lake!'],
      ]),
      g.acts('ar-s1-1-act', [
        { type: 'join-party', entityId: E.gawain, leaderId: E.arthur, partyName, status: 'active' },
        { type: 'adjust-relationship', fromId: E.lancelot, toId: E.arthur, affinityDelta: 15, reason: zh ? '高文的举荐' : 'Gawain’s recommendation' },
      ]),
      s12,
    )
    g.chain(
      g.port(s12, 'default'),
      g.say('ar-s1-2-say', [
        [E.lancelot, zh ? '既得高文推举与王者气象，兰斯洛特愿执盾随行，效忠卡美洛。' : 'Your fame and honor ring true. Lancelot joins the Round Table.'],
      ]),
      g.acts('ar-s1-2-act', [
        setFaction(E.lancelot, 'blue'),
        { type: 'join-party', entityId: E.lancelot, leaderId: E.arthur, partyName, status: 'active' },
        { type: 'adjust-relationship', fromId: E.lancelot, toId: E.arthur, affinityDelta: 10, reason: zh ? '兰斯洛特加入圆桌' : 'Lancelot joined the Round Table' },
      ]),
      s13,
    )
    g.chain(
      g.port(s13, 'default'),
      g.say('ar-s1-3-say', [
        [E.percival, zh ? '我虽出身山林，却愿向圆桌诸位学习真正的骑士之道！' : 'Though raised in the woods, I long to learn true chivalry at your side!'],
      ]),
      g.acts('ar-s1-3-act', [
        setFaction(E.percival, 'blue'),
        { type: 'join-party', entityId: E.percival, leaderId: E.arthur, partyName, status: 'active' },
      ]),
      s13Check,
    )
    g.chain(
      g.port(s13Check, 'oath'),
      g.acts('ar-s1-3-oath-act', [
        story(
          zh ? '圆桌誓约' : 'Oath of the Round Table',
          zh ? '群英齐聚卡美洛，圆桌满编立誓共赴圣杯之途，众骑士对亚瑟的信任倍增。' : 'The full fellowship of the Round Table swears brotherhood around King Arthur.',
        ),
        { type: 'adjust-relationship', fromId: E.gawain, toId: E.arthur, trustDelta: 10, reason: zh ? '圆桌誓约' : 'Round Table Oath' },
        { type: 'adjust-relationship', fromId: E.lancelot, toId: E.arthur, trustDelta: 10, reason: zh ? '圆桌誓约' : 'Round Table Oath' },
        { type: 'adjust-relationship', fromId: E.percival, toId: E.arthur, trustDelta: 10, reason: zh ? '圆桌誓约' : 'Round Table Oath' },
        { type: 'adjust-relationship', fromId: E.kay, toId: E.arthur, trustDelta: 10, reason: zh ? '圆桌誓约' : 'Round Table Oath' },
      ]),
      g.outcome('ar-s1-3-full', 'ar-table-full', { lock: true }),
    )
    g.chain(
      g.port(s13Check, 'else'),
      g.outcome('ar-s1-3-partial', 'ar-table-partial', { lock: true }),
    )

    return g.build()
  }

  // -------------------------------------------------------------------------
  // 3. Side 2: ar-side-green-knight (绿骑士的斩首之约)
  // -------------------------------------------------------------------------
  const buildGreenKnightGraph = () => {
    const g = scenarioGraph()
    const gawainActive: WorldScenarioCondition[] = [{ type: 'party-member', entityId: E.gawain, status: 'active' }]
    const s21 = g.wait('ar-s2-1', {
      default: {
        label: zh ? '圣诞宴挑战' : 'Christmas Challenge',
        value: enters(E.arthur, 'ar-area-round-table', {
          conditions: {
            mode: 'all',
            conditions: [
              { type: 'stage-status', scenarioId: 'ar-main-grail', stageId: 'ar-m3', status: 'completed' },
              { type: 'party-member', entityId: E.gawain },
            ],
          },
        }),
      },
    }, { title: zh ? '圣诞宴的挑战' : 'The Christmas Challenge', description: zh ? '高文入队后返回圆桌，绿骑士将携巨斧前来下战书。' : 'Return to the Round Table with Gawain to meet the Green Knight.' })
    const s22 = g.wait('ar-s2-2', {
      default: {
        label: zh ? '获赠绿腰带' : 'Receive the green girdle',
        value: talkTo(E.arthur, E.ladyBertilak, {
          conditions: { mode: 'all', conditions: gawainActive },
          alternatives: [talkTo(E.gawain, E.ladyBertilak)],
        }),
      },
    }, { title: zh ? '城堡女主人的腰带' : 'The Lady’s Green Girdle', description: zh ? '带高文西行途中拜访城堡女主人。' : 'Visit Lady Bertilak with Gawain on the road to the Green Chapel.' })
    const s23 = g.wait('ar-s2-3', {
      default: {
        label: zh ? '抵达绿礼拜堂' : 'Arrive at the Green Chapel',
        value: enters(E.arthur, 'ar-area-green-altar', {
          conditions: { mode: 'all', conditions: gawainActive },
          alternatives: [enters(E.gawain, 'ar-area-green-altar')],
        }),
      },
    }, { title: zh ? '抵达绿礼拜堂' : 'Arrive at the Green Chapel', description: zh ? '带高文步入西北山丘里的绿礼拜堂赴约。' : 'Enter the Green Chapel with Gawain to fulfill the wager.' })
    const s24 = g.wait('ar-s2-4', {
      confess: {
        label: zh ? '坦白绿腰带' : 'Confess the green girdle',
        value: talkTo(E.arthur, E.greenKnight, {
          conditions: { mode: 'all', conditions: gawainActive },
          alternatives: [talkTo(E.gawain, E.greenKnight)],
        }),
      },
      default: { label: zh ? '沉默受斧' : 'Endure the axe in silence', value: afterSeconds(20) },
    }, { title: zh ? '还斧之约' : 'The Return Blow', description: zh ? '20 秒内上前交谈主动坦白绿腰带，或沉默承受还斧之约。' : 'Confess the green girdle within 20 seconds, or endure the return stroke in silence.' })

    g.chain(g.start('ar-gk-start'), s21)
    g.chain(
      g.port(s21, 'default'),
      g.acts('ar-s2-1-in', [
        setFaction(E.greenKnight, 'neutral'),
        teleportPoint(E.greenKnight, 0, -6),
        show({ kind: 'entity', id: E.greenKnight }),
      ]),
      g.say('ar-s2-1-chal', [
        [E.greenKnight, zh ? '圆桌可有胆大的骑士？准你先砍我一斧，一年零一天后再来绿礼拜堂还我一击！' : 'Who at this table dares a Christmas game? Strike me one blow today, and take mine at the Green Chapel in a year and a day!'],
        [E.gawain, zh ? '此约由我高文接下！' : 'Let this wager fall to me, Sir Gawain!'],
      ]),
      g.delay('ar-s2-1-d1', 4),
      g.act('ar-s2-1-hit', { type: 'set-health', entityId: E.greenKnight, mode: 'damage', value: 999 }),
      g.delay('ar-s2-1-d2', 2),
      g.act('ar-s2-1-heal', healthRatio(E.greenKnight, 1.0)),
      g.say('ar-s2-1-vow', [
        [E.greenKnight, zh ? '哈哈哈，好一斧！记住约期，我在西北绿礼拜堂等你！' : 'Ha! A worthy stroke! Keep your word—I await you at the Green Chapel!'],
      ]),
      g.delay('ar-s2-1-d3', 3),
      g.acts('ar-s2-1-out', [
        hide({ kind: 'entity', id: E.greenKnight }),
        teleportPoint(E.greenKnight, -38, -26),
      ]),
      s22,
    )
    g.chain(
      g.port(s22, 'default'),
      g.say('ar-s2-2-say', [
        [E.ladyBertilak, zh ? '高文爵士，这条绿腰带系在身上可保免受利刃之伤，请收下吧，不必告知旁人。' : 'Take this green girdle, Sir Gawain—it shields its wearer from any blade. Keep it secret.'],
      ]),
      g.acts('ar-s2-2-act', [
        grantClue(E.gawain, 'ar-clue-green-girdle', '城堡女主人暗中赠予高文一条护身绿腰带。', 'Lady Bertilak gifted Gawain a protective green girdle.', ['绿腰带', '高文']),
        { type: 'adjust-relationship', fromId: E.ladyBertilak, toId: E.gawain, affinityDelta: 20, reason: zh ? '赠予绿腰带' : 'Gifted the green girdle' },
      ]),
      s23,
    )
    g.chain(
      g.port(s23, 'default'),
      g.act('ar-s2-3-show', show({ kind: 'entity', id: E.greenKnight })),
      g.say('ar-s2-3-say', [
        [E.greenKnight, zh ? '磨斧声止——高文爵士果真守约而来。俯首之前，你可还有何事未曾言明？' : 'The whetstone stills—Sir Gawain keeps his word. Before the axe falls, have you anything to confess?'],
      ]),
      s24,
    )

    const s24Reveal = (prefix: string) => [
      g.act(`${prefix}-humility`, grantClue(E.gawain, 'ar-clue-gawain-humility', '高文承认过失，将绿腰带当作谦卑的记号长系腰间。', 'Gawain wears the green girdle as a lasting emblem of humility.', ['谦卑', '绿腰带'])),
      g.delay(`${prefix}-delay`, 2),
      g.act(`${prefix}-def`, { type: 'set-definition', entityId: E.greenKnight, definitionId: 'knight', healthMode: 'keep-ratio' }),
      g.say(`${prefix}-say`, [
        [E.greenKnight, zh ? '我便是东边城堡之主贝希拉克。你既知敬畏谦卑，愿此绿带护你通过危险礼拜堂。' : 'I am Bertilak, lord of the eastern castle. Wear that girdle in humility; it will earn you passage through Chapel Perilous.'],
      ]),
    ]
    g.chain(
      g.port(s24, 'confess'),
      g.say('ar-s2-4-confess-say', [
        [E.gawain, zh ? '是我贪生藏了城堡女主人的绿腰带，愿坦承过失，绝不欺瞒！' : 'I hid Lady Bertilak’s green girdle out of fear for my life—I confess it freely!'],
      ]),
      ...s24Reveal('ar-s2-4-honest'),
      g.act('ar-s2-4-honest-rel', { type: 'adjust-relationship', fromId: E.greenKnight, toId: E.gawain, affinityDelta: 30, reason: zh ? '高文主动坦白绿腰带' : 'Gawain confessed the green girdle' }),
      g.outcome('ar-s2-4-honest-end', 'ar-green-honest', { lock: true }),
    )
    g.chain(
      g.port(s24, 'default'),
      g.act('ar-s2-4-nick', { type: 'set-health', entityId: E.gawain, mode: 'damage', value: 16 }),
      ...s24Reveal('ar-s2-4-nicked'),
      g.outcome('ar-s2-4-nicked-end', 'ar-green-nicked', { lock: true }),
    )

    return g.build()
  }

  // -------------------------------------------------------------------------
  // 4. Side 3: ar-side-lancelot (兰斯洛特与桂妮维亚)
  // -------------------------------------------------------------------------
  const buildLancelotGraph = () => {
    const g = scenarioGraph()
    const lanceActive: WorldScenarioCondition[] = [{ type: 'party-member', entityId: E.lancelot, status: 'active' }]
    const s31 = g.wait('ar-s3-1', {
      default: {
        label: zh ? '宫廷初见' : 'Meeting at court',
        value: talkTo(E.arthur, E.guinevere, {
          conditions: { mode: 'all', conditions: lanceActive },
          alternatives: [talkTo(E.lancelot, E.guinevere)],
        }),
      },
    }, { title: zh ? '宫廷初见' : 'Court Introduction', description: zh ? '招募兰斯洛特后回卡美洛觐见王后桂妮维亚。' : 'After recruiting Lancelot, speak with Queen Guinevere in Camelot.' })

    const s32ExposedCond: WorldScenarioCondition[] = [
      { type: 'party-member', entityId: E.lancelot, status: 'active' },
      { type: 'relationship', fromId: E.lancelot, toId: E.guinevere, metric: 'affinity', comparison: 'gte', value: 50 },
    ]
    const s32 = g.wait('ar-s3-2', {
      loyal: {
        label: zh ? '向王立誓守忠' : 'Swear loyalty to Arthur',
        value: talkTo(E.arthur, E.lancelot, {
          conditions: { mode: 'all', conditions: [{ type: 'relationship', fromId: E.lancelot, toId: E.arthur, metric: 'affinity', comparison: 'gte', value: 40 }] },
        }),
      },
      default: {
        label: zh ? '宫廷流言败露' : 'Secret exposed at court',
        value: talkTo(E.arthur, E.guinevere, {
          conditions: { mode: 'all', conditions: s32ExposedCond },
          alternatives: [talkTo(E.lancelot, E.guinevere, { conditions: { mode: 'all', conditions: s32ExposedCond } })],
        }),
      },
    }, { title: zh ? '忠诚与情感' : 'Loyalty & Devotion', description: zh ? '与兰斯洛特深谈令其守住忠义，否则宫廷私情可能被莫德雷德察觉。' : 'Speak with Lancelot to anchor his loyalty, lest Mordred seize upon court rumors.' })

    g.chain(g.start('ar-lan-start'), s31)
    g.chain(
      g.port(s31, 'default'),
      g.say('ar-s3-1-say', [
        [E.guinevere, zh ? '湖上骑士的大名久闻已久，愿你护佑卡美洛。' : 'Camelot has long awaited the Knight of the Lake.'],
        [E.lancelot, zh ? '能效命于陛下与王后殿下，乃兰斯洛特毕生荣幸。' : 'To serve King and Queen alike is my highest honor.'],
      ]),
      g.act('ar-s3-1-rel', { type: 'adjust-relationship', fromId: E.lancelot, toId: E.guinevere, affinityDelta: 30, mutual: true, reason: zh ? '卡美洛宫廷初见' : 'First meeting at Camelot' }),
      s32,
    )
    g.chain(
      g.port(s32, 'loyal'),
      g.say('ar-s3-2-loyal-say', [
        [E.lancelot, zh ? '陛下明鉴，兰斯洛特愿斩断私念，此生只守圆桌誓言，绝不负王！' : 'My king, I set aside all private longing—my sword and honor belong solely to Camelot.'],
      ]),
      g.act('ar-s3-2-loyal-rel', { type: 'adjust-relationship', fromId: E.lancelot, toId: E.guinevere, affinityDelta: -30, mutual: true, reason: zh ? '兰斯洛特克己守忠' : 'Lancelot chose fealty to Arthur' }),
      g.outcome('ar-s3-2-loyal-end', 'ar-lancelot-loyal', { lock: true }),
    )
    g.chain(
      g.port(s32, 'default'),
      g.say('ar-s3-2-exp-say', [
        [E.mordred, zh ? '哼，王后与湖上骑士眉目传情……这把柄留在手里，迟早大有用处！' : 'Hmph—such devotion between Queen and knight… A weapon worth keeping.'],
      ]),
      g.acts('ar-s3-2-exp-act', [
        grantClue(E.mordred, 'ar-clue-lancelot-secret', '莫德雷德握住了兰斯洛特与王后之间的宫廷流言。', 'Mordred learned the secret between Lancelot and Guinevere.', ['流言', '莫德雷德']),
        { type: 'adjust-relationship', fromId: E.mordred, toId: E.arthur, hostilityDelta: 20, reason: zh ? '察觉宫廷私情' : 'Uncovered court scandal' },
        { type: 'issue-command', entityId: E.mordred, command: { type: 'interact', target: { kind: 'entity', id: E.guinevere } } },
      ]),
      g.outcome('ar-s3-2-exp-end', 'ar-lancelot-exposed', { lock: true }),
    )

    return g.build()
  }

  // -------------------------------------------------------------------------
  // 5. Side 4: ar-side-mordred (莫德雷德的阴谋)
  // -------------------------------------------------------------------------
  const buildMordredGraph = () => {
    const g = scenarioGraph()
    const m5Done: WorldScenarioCondition[] = [{ type: 'stage-status', scenarioId: 'ar-main-grail', stageId: 'ar-m5', status: 'completed' }]
    const s41 = g.wait('ar-s4-1', {
      default: {
        label: zh ? '莫德雷德留守摄政' : 'Mordred stays as regent',
        value: enters(E.arthur, 'ar-area-wasteland', {
          conditions: { mode: 'all', conditions: m5Done },
          alternatives: [talkTo(E.arthur, E.mordred, { conditions: { mode: 'all', conditions: m5Done } })],
        }),
      },
    }, { title: zh ? '留守摄政' : 'Regent of Camelot', description: zh ? '立誓寻杯后出征荒原，莫德雷德将留守卡美洛摄政，叛乱倒计时随即启动。' : 'Once Arthur marches to the Wasteland, Mordred stays behind as regent and the rebellion clock begins.' })

    const secretCond: WorldScenarioCondition[] = [hasClue(E.mordred, 'ar-clue-lancelot-secret')]
    const s42 = g.wait('ar-s4-2', {
      exiled: {
        label: zh ? '凭密信放逐莫德雷德' : 'Exile Mordred with the letter',
        value: talkTo(E.arthur, E.mordred, {
          conditions: { mode: 'all', conditions: [hasClue(E.arthur, 'ar-clue-mordred-plot')] },
        }),
      },
      default: {
        label: zh ? '卡姆兰举旗叛乱' : 'Mordred rebels at Camlann',
        value: afterSeconds(360),
        // v1.2 alternatives: secret exposed accelerates rebellion via 10s timer or court confrontation
      },
    }, { title: zh ? '卡美洛的旗帜' : 'Banner Over Camelot', description: zh ? '须在 360 秒内自摩根城取得密信回卡美洛放逐莫德雷德，否则他将在卡姆兰举旗叛乱。' : 'Obtain Mordred’s letter from Morgan’s Castle within 360s to exile him, or face rebellion at Camlann.' })

    // Judge proximity before sending the regent back to his throne. The oath
    // can fire at a meeting or on a march; neither is a conversation at range.
    const farewell = g.check('ar-s4-1-within-earshot', {
      nearby: [{ type: 'near-entity', entityId: E.arthur, targetId: E.mordred, maxDistanceStuds: 6 }],
    }, { title: zh ? '莫德雷德在身旁？' : 'Is Mordred within earshot?' })
    const takeSeat = g.act('ar-s4-1-act-2', teleportPoint(E.mordred, 0, -13, { animation: sceneCut() }))
    g.chain(g.start('ar-mordred-start'), s41)
    g.chain(
      g.port(s41, 'default'),
      g.act('ar-s4-1-act-1', { type: 'leave-party', entityId: E.mordred }),
      g.act('ar-s4-1-act-3', { type: 'adjust-relationship', fromId: E.mordred, toId: E.arthur, hostilityDelta: 30, reason: zh ? '独掌卡美洛摄政权' : 'Left alone as regent of Camelot' }),
      farewell,
    )
    g.chain(
      g.port(farewell, 'nearby'),
      g.say('ar-s4-1-say', [
        [E.mordred, zh ? '陛下安心去寻圣杯吧，卡美洛的王座……就由我替您好好看着。' : 'Seek your Grail in peace, Majesty—I shall watch Camelot’s throne closely.', { listenerId: E.arthur }],
      ]),
      takeSeat,
    )
    g.chain(
      g.port(farewell, 'else'),
      g.say('ar-s4-1-march-say', [
        [E.arthur, zh ? '卡美洛由莫德雷德镇守。先把王城的事放一放，咱们得找到圣杯的下落。' : 'Mordred will hold Camelot in my stead. For now, we must follow the trail of the Grail.', zh ? 4.5 : 10],
      ]),
      takeSeat,
    )
    g.chain(takeSeat, s42)
    g.chain(
      g.port(s42, 'exiled'),
      g.say('ar-s4-2-exile-say', [
        [E.arthur, zh ? '莫德雷德，这封自摩根城搜出的密信你还想抵赖吗？立刻卸甲离开卡美洛！' : 'Mordred, can you deny this letter from Morgan’s hall? Lay down your arms and go into exile!'],
        [E.mordred, zh ? '……事既败露，无话可说。' : '…Exposed before my time. I leave Camelot.'],
      ]),
      g.acts('ar-s4-2-exile-act', [
        setFaction(E.mordred, 'neutral'),
        teleportPoint(E.mordred, 38, -26, { animation: sceneCut() }),
      ]),
      g.outcome('ar-s4-2-exile-end', 'ar-mordred-exiled', { lock: true }),
    )
    g.chain(
      g.port(s42, 'default'),
      g.acts('ar-s4-2-rebel-act', [
        { type: 'set-essential', entityId: E.mordred, essential: false },
        setFaction(E.mordred, 'red'),
        teleportPoint(E.mordred, -10, 31, { animation: sceneCut() }),
        show({ kind: 'entity', id: E.rebel1 }),
        show({ kind: 'entity', id: E.rebel2 }),
        story(
          zh ? '莫德雷德自立' : 'Mordred’s Rebellion',
          zh ? '莫德雷德撕毁誓约，率叛军在卡姆兰平原举旗自立！一旦抵达卡博内克，便须先回师决战。' : 'Mordred breaks his oath and raises a rebel host on the Field of Camlann!',
        ),
      ]),
      g.outcome('ar-s4-2-rebel-end', 'ar-mordred-rebelled', { lock: true }),
    )

    const built = g.build()
    const s42Node = built.nodes.find((node) => node.id === 'ar-s4-2')
    if (s42Node?.kind === 'wait') {
      const defCase = s42Node.cases.find((item) => item.id === 'default')
      if (defCase) {
        defCase.trigger.alternatives = [
          { eventType: 'stage-timer', delaySeconds: 10, conditions: { mode: 'all', conditions: secretCond } },
          talkTo(E.mordred, E.guinevere, { conditions: { mode: 'all', conditions: secretCond } }),
          talkTo(E.arthur, E.guinevere, { conditions: { mode: 'all', conditions: secretCond } }),
        ]
      }
    }
    return built
  }

  // -------------------------------------------------------------------------
  // 6. Side 5: ar-side-excalibur (王者之剑与摩根勒菲)
  // -------------------------------------------------------------------------
  const buildExcaliburGraph = () => {
    const g = scenarioGraph()
    const s51 = g.wait('ar-s5-1', {
      default: {
        label: zh ? '湖中仙女授剑' : 'Receive Excalibur',
        value: enters(E.arthur, 'ar-area-lake-shore', {
          conditions: { mode: 'all', conditions: [{ type: 'stage-status', scenarioId: 'ar-main-grail', stageId: 'ar-m2', status: 'completed' }] },
        }),
      },
    }, { title: zh ? '湖中之剑' : 'Sword from the Lake', description: zh ? '拔出石中剑后西行前往湖东岸栈道，拜见湖中仙女获赠王者之剑与护身剑鞘。' : 'Visit the eastern lake jetty after drawing the stone sword to receive Excalibur and its scabbard.' })
    const s52 = g.wait('ar-s5-2', {
      default: {
        label: zh ? '摩根骗走剑鞘' : 'Morgan takes the scabbard',
        value: talkTo(E.arthur, E.morgan, {
          conditions: { mode: 'all', conditions: [hasClue(E.arthur, 'ar-clue-scabbard')] },
        }),
      },
    }, { title: zh ? '借走的剑鞘' : 'The Stolen Scabbard', description: zh ? '在卡美洛与摩根勒菲交谈，提防她觊觎王者剑鞘。' : 'Speak with Morgan le Fay in Camelot—beware her design on the scabbard.' })
    const s53 = g.wait('ar-s5-3', {
      default: {
        label: zh ? '斩破荆棘结界' : 'Clear the Thorn Barrier',
        value: enters(E.arthur, 'ar-area-morgan-thorns', {
          conditions: {
            mode: 'any',
            conditions: [
              hasClue(E.arthur, 'ar-clue-excalibur'),
              { type: 'party-size', leaderId: E.arthur, comparison: 'gte', value: 6, aliveOnly: true },
            ],
          },
        }),
      },
    }, { title: zh ? '荆棘结界' : 'The Thorn Barrier', description: zh ? '持王者之剑（或率六人圆桌）东行至摩根古堡前的荆棘结界。' : 'Approach the Thorn Barrier east of Camelot with Excalibur or six companions.' })
    const s54 = g.wait('ar-s5-4', {
      default: { label: zh ? '闯入摩根大厅' : 'Enter Morgan’s Hall', value: enters(E.arthur, 'ar-area-morgan-hall') },
    }, { title: zh ? '摩根的大厅' : 'Morgan’s Hall', description: zh ? '步入摩根城堡大厅索回剑鞘。' : 'Enter Morgan’s Hall to demand the scabbard back.' })
    const s55 = g.wait('ar-s5-5', {
      fled: { label: zh ? '重创摩根迫其逃遁' : 'Wound Morgan below 30%', value: healthBelow(E.morgan, 0.3) },
      default: { label: zh ? '击败摩根勒菲' : 'Defeat Morgan le Fay', value: defeated(E.morgan) },
    }, { title: zh ? '夺回剑鞘' : 'Reclaim the Scabbard', description: zh ? '将摩根勒菲打至重伤或将其击败，夺回王者剑鞘与莫德雷德密信。' : 'Wound Morgan below 30% health or defeat her to recover the scabbard and Mordred’s letter.' })

    g.chain(g.start('ar-exc-start'), s51)
    g.chain(
      g.port(s51, 'default'),
      g.say('ar-s5-1-say', [
        [E.ladyLake, zh ? '王者之剑与剑鞘赐予陛下。切记：剑鞘比宝剑更珍贵，佩之则永不流血而死。' : 'Excalibur and its scabbard are yours. Remember: the scabbard is worth more than the blade, for while you wear it you shall lose no blood.'],
      ]),
      g.acts('ar-s5-1-act', [
        grantClue(E.arthur, 'ar-clue-excalibur', '湖中仙女赐予亚瑟王者之剑，可斩破荆棘结界。', 'The Lady of the Lake bestowed Excalibur.', ['王者之剑']),
        grantClue(E.arthur, 'ar-clue-scabbard', '王者剑鞘：佩戴者不会流血而死。', 'Excalibur’s scabbard protects its wearer from bleeding to death.', ['剑鞘']),
      ]),
      s52,
    )
    g.chain(
      g.port(s52, 'default'),
      g.acts('ar-s5-2-steal', [
        revokeClue(E.arthur, 'ar-clue-scabbard'),
        grantClue(E.morgan, 'ar-clue-scabbard', '摩根勒菲以保管为名带走了王者剑鞘。', 'Morgan le Fay carried off Excalibur’s scabbard.', ['剑鞘', '摩根']),
      ]),
      g.say('ar-s5-2-say', [
        [E.morgan, zh ? '这样贵重的剑鞘留在军营岂不可惜？姑且由妹妹替王兄收在东北古堡吧。' : 'Such a precious scabbard is wasted in camp—let your sister keep it safe in my eastern fortress.'],
      ]),
      g.delay('ar-s5-2-delay', 2),
      g.act('ar-s5-2-tp', teleportPoint(E.morgan, 38, -26, { animation: shadowEscape() })),
      s53,
    )
    g.chain(
      g.port(s53, 'default'),
      g.act('ar-s5-3-open', hide({ kind: 'structure', id: 'struct-morgan-thorns' })),
      g.say('ar-s5-3-say', [
        [E.arthur, zh ? '王者之剑斩开荆棘——冲进摩根大厅，夺回剑鞘！' : 'Excalibur cleaves the thorns—into Morgan’s Hall!'],
      ]),
      s54,
    )
    g.chain(
      g.port(s54, 'default'),
      g.say('ar-s5-4-say', [
        [E.morgan, zh ? '王兄竟真能斩开荆棘？可惜，我的镜影骑士与暗影咒法正恭候大驾！' : 'You broke the thorns after all? Then face my mirror illusions and dark hexes!'],
      ]),
      g.delay('ar-s5-4-delay', 6),
      g.acts('ar-s5-4-fight', [
        { type: 'set-essential', entityId: E.morgan, essential: false },
        setFaction(E.morgan, 'red'),
        show({ kind: 'entity', id: E.illusion1 }),
        show({ kind: 'entity', id: E.illusion2 }),
      ]),
      s55,
    )

    const s55Clues = (prefix: string) => g.acts(prefix, [
      revokeClue(E.morgan, 'ar-clue-scabbard'),
      grantClue(E.arthur, 'ar-clue-scabbard', '从摩根勒菲手中夺回王者剑鞘。', 'Recovered Excalibur’s scabbard from Morgan le Fay.', ['剑鞘']),
      grantClue(E.arthur, 'ar-clue-mordred-plot', '在摩根大厅搜出莫德雷德意图谋反的密信。', 'Found Mordred’s treasonous letter inside Morgan’s Hall.', ['密信', '莫德雷德']),
    ])
    const s55DispelMirrors = (prefix: string) => g.acts(prefix, [
      hide({ kind: 'entity', id: E.illusion1 }),
      hide({ kind: 'entity', id: E.illusion2 }),
    ])
    g.chain(
      g.port(s55, 'fled'),
      g.acts('ar-s5-5-fled-act', [
        { type: 'set-faction', entityId: E.morgan, factionId: 'neutral', ceasefire: true },
        { type: 'issue-command', entityId: E.morgan, command: { type: 'stop' } },
        { type: 'issue-command', entityId: E.arthur, command: { type: 'stop' } },
      ]),
      s55DispelMirrors('ar-s5-5-fled-dispel'),
      g.say('ar-s5-5-fled-say', [
        [E.morgan, zh ? '够了，王兄。剑鞘就在这儿，你拿回去吧。湖畔再见。' : 'Enough, brother. Your scabbard is here; take it. We will meet again by the lake.', { listenerId: E.arthur }],
      ]),
      s55Clues('ar-s5-5-fled-rew'),
      g.act('ar-s5-5-fled-escape', teleportPoint(E.morgan, -28, 18, { animation: shadowEscape() })),
      g.outcome('ar-s5-5-fled-end', 'ar-morgan-fled', { lock: true }),
    )
    g.chain(
      g.port(s55, 'default'),
      s55Clues('ar-s5-5-def-rew'),
      s55DispelMirrors('ar-s5-5-def-dispel'),
      g.outcome('ar-s5-5-def-end', 'ar-morgan-defeated', { lock: true }),
    )

    return g.build()
  }

  // -------------------------------------------------------------------------
  // 7. Side 6: ar-side-avalon (湖中仙女的守护, repeatable loop max 3, cooldown 60s)
  // -------------------------------------------------------------------------
  const buildAvalonGuardGraph = () => {
    const g = scenarioGraph()
    const s61 = g.wait('ar-s6-1', {
      rescue: {
        label: zh ? '亚瑟倒地·湖水援手' : 'Arthur downed · Lake rescues',
        value: downed(E.arthur, {
          conditions: {
            mode: 'all',
            conditions: [
              { type: 'stage-status', scenarioId: 'ar-side-excalibur', stageId: 'ar-s5-1', status: 'completed' },
              { type: 'stage-status', scenarioId: 'ar-main-grail', stageId: 'ar-m11', status: 'locked' },
            ],
          },
        }),
      },
    }, {
      title: zh ? '湖中仙女的援手' : 'Shelter of the Lady of the Lake',
      description: zh ? '获得王者之剑后且卡姆兰之战未开启前，亚瑟倒地将由湖中仙女护送回湖岸并恢复至 60% 血量（最多 3 次，冷却 60 秒）。' : 'After receiving Excalibur and before Camlann, the Lady of the Lake rescues downed Arthur up to 3 times (60s cooldown).',
      cooldownSeconds: 60,
    })

    const countCheck = g.check('ar-s6-1-check', {
      last: {
        label: zh ? '第三次守护用尽' : 'Third & final rescue',
        value: [passedAtLeast('ar-side-avalon', 'ar-s6-1', 3)],
      },
    }, { title: zh ? '守护次数判定' : 'Avalon Charges' })

    g.chain(g.start('ar-avalon-start'), s61)
    g.chain(
      g.port(s61, 'rescue'),
      g.act('ar-s6-1-in', summonLady()),
      g.delay('ar-s6-1-lady-arrives', rescueMist.durationSeconds),
      g.say('ar-s6-1-say', [
        [E.ladyLake, zh ? '别硬撑了，陛下。随湖雾回岸上歇一歇吧。' : 'Easy, Majesty. Let the mist take you back to the shore to rest.', { listenerId: E.arthur }],
      ]),
      g.act('ar-s6-1-heal', healthRatio(E.arthur, 0.6)),
      g.delay('ar-s6-1-delay', 2),
      g.acts('ar-s6-1-tp', [
        // Rescue can start anywhere, even indoors. Keep the party together and
        // leave the Lady’s subsequent reset unanimated so Arthur owns this cue.
        teleportPoint(E.arthur, -28, 18, {
          includeParty: true, suppressAreaEvents: true, animation: rescueMist, focusCamera: true,
        }),
        teleportPoint(E.ladyLake, -36, 18),
      ]),
      g.delay('ar-s6-1-king-arrives', rescueMist.durationSeconds),
      countCheck,
    )
    g.chain(
      g.port(countCheck, 'last'),
      g.say('ar-s6-1-last-say', [
        [E.ladyLake, zh ? '湖水已回应三次，命运不会再允许第四次援手。愿陛下珍重前程。' : 'The lake has answered thrice; fate permits no fourth rescue. Walk carefully, Majesty.'],
      ]),
      g.outcome('ar-s6-1-spent', 'ar-avalon-spent', { lock: true }),
    )
    g.link(g.port(countCheck, 'else'), s61)

    return g.build()
  }

  const allCast = Object.values(E)

  return [
    {
      id: 'ar-main-grail',
      assetId: 'scenario-arthur-holy-grail',
      title: zh ? '寻找圣杯' : 'Quest for the Holy Grail',
      description: zh
        ? '主线剧情：自石中剑加冕、圆桌立誓、荒原与危险礼拜堂一路抵达卡博内克圣杯祭坛，内含 4 个圣杯结局与 3 个卡姆兰结局。'
        : 'Main quest: from the Sword in the Stone and Camelot’s coronation across the Wasteland to Corbenic—or Camlann if Mordred rebels.',
      enabled: true,
      priority: 100,
      campaignId: ARTHUR_CAMPAIGN_ID,
      castEntityIds: allCast,
      areas: buildArthurAreas(locale),
      processedEventIds: [],
      claimedEventIds: [],
      authoringVersion: 9,
      graph: buildMainGraph(),
    },
    {
      id: 'ar-side-round-table',
      assetId: 'scenario-arthur-holy-grail',
      title: zh ? '圆桌集结' : 'Knights of the Round Table',
      description: zh ? '招募高文、兰斯洛特与珀西瓦尔，达成七人圆桌誓约。' : 'Recruit Gawain, Lancelot, and Percival to forge the full Round Table oath.',
      enabled: true,
      priority: 85,
      campaignId: ARTHUR_CAMPAIGN_ID,
      castEntityIds: [E.arthur, E.gawain, E.lancelot, E.percival, E.kay],
      processedEventIds: [],
      claimedEventIds: [],
      authoringVersion: 9,
      graph: buildRoundTableGraph(),
    },
    {
      id: 'ar-side-green-knight',
      assetId: 'scenario-arthur-holy-grail',
      title: zh ? '绿骑士的斩首之约' : 'The Green Knight’s Wager',
      description: zh ? '圣诞宴斩首之约与绿礼拜堂还斧试炼，赋予高文谦卑记号。' : 'The Christmas beheading game and Green Chapel trial earning Gawain’s humility mark.',
      enabled: true,
      priority: 80,
      campaignId: ARTHUR_CAMPAIGN_ID,
      castEntityIds: [E.arthur, E.gawain, E.greenKnight, E.ladyBertilak],
      processedEventIds: [],
      claimedEventIds: [],
      authoringVersion: 9,
      graph: buildGreenKnightGraph(),
    },
    {
      id: 'ar-side-lancelot',
      assetId: 'scenario-arthur-holy-grail',
      title: zh ? '兰斯洛特与桂妮维亚' : 'Lancelot & Guinevere',
      description: zh ? '化解湖上骑士与王后的宫廷危机，决定兰斯洛特守忠或流言败露。' : 'Resolve the tension between Lancelot and Guinevere before Mordred exploits it.',
      enabled: true,
      priority: 75,
      campaignId: ARTHUR_CAMPAIGN_ID,
      castEntityIds: [E.arthur, E.lancelot, E.guinevere, E.mordred],
      processedEventIds: [],
      claimedEventIds: [],
      authoringVersion: 9,
      graph: buildLancelotGraph(),
    },
    {
      id: 'ar-side-mordred',
      assetId: 'scenario-arthur-holy-grail',
      title: zh ? '莫德雷德的阴谋' : 'Mordred’s Conspiracy',
      description: zh ? '王出征后莫德雷德独掌摄政；须于 360 秒内凭密信放逐，否则引爆卡姆兰叛乱。' : 'Mordred governs Camelot in Arthur’s absence—exile him with proof within 360s or face rebellion at Camlann.',
      enabled: true,
      priority: 90,
      campaignId: ARTHUR_CAMPAIGN_ID,
      castEntityIds: [E.arthur, E.mordred, E.guinevere, E.rebel1, E.rebel2],
      processedEventIds: [],
      claimedEventIds: [],
      authoringVersion: 9,
      graph: buildMordredGraph(),
    },
    {
      id: 'ar-side-excalibur',
      assetId: 'scenario-arthur-holy-grail',
      title: zh ? '王者之剑与摩根勒菲' : 'Excalibur & Morgan le Fay',
      description: zh ? '自湖中仙女处获赠王者之剑与剑鞘，追入摩根城堡夺回剑鞘与叛乱密信。' : 'Claim Excalibur from the Lake, then storm Morgan’s Castle to recover the scabbard and Mordred’s letter.',
      enabled: true,
      priority: 82,
      campaignId: ARTHUR_CAMPAIGN_ID,
      castEntityIds: [E.arthur, E.ladyLake, E.morgan, E.illusion1, E.illusion2],
      processedEventIds: [],
      claimedEventIds: [],
      authoringVersion: 9,
      graph: buildExcaliburGraph(),
    },
    {
      id: 'ar-side-avalon',
      assetId: 'scenario-arthur-holy-grail',
      title: zh ? '湖中仙女的守护' : 'Shelter of Avalon',
      description: zh ? '卡姆兰决战前，湖中仙女最多三次将倒地的亚瑟护送回湖岸恢复状态。' : 'Before Camlann, the Lady of the Lake rescues downed Arthur up to three times.',
      enabled: true,
      priority: 95,
      campaignId: ARTHUR_CAMPAIGN_ID,
      castEntityIds: [E.arthur, E.ladyLake],
      processedEventIds: [],
      claimedEventIds: [],
      authoringVersion: 9,
      graph: buildAvalonGuardGraph(),
    },
  ]
}

const groundArthurEntitiesOnFloorPlates = (entities: WorldEntity[], bricks: PlacedBrick[]): WorldEntity[] => {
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

export const createArthurScenario = (locale: Locale = 'zh-CN'): WorldScenarioAsset => {
  const zh = locale === 'zh-CN'
  const plan = buildArthurMapPlan(locale)
  const entities = groundArthurEntitiesOnFloorPlates(buildArthurCast(locale), plan.bricks)
  const E = ARTHUR_ENTITY_IDS
  const [mainScenario, ...additionalScenarios] = buildArthurStorylines(locale)

  const world: WorldState = {
    ...createEmptyWorldState(plan.id),
    paused: true,
    randomSeed: 14850,
    entities,
    hiddenTargets: [
      { kind: 'structure', id: 'struct-grail-relic' },
      { kind: 'entity', id: E.galahad },
      { kind: 'entity', id: E.greenKnight },
      { kind: 'entity', id: E.blackKnight1 },
      { kind: 'entity', id: E.blackKnight2 },
      { kind: 'entity', id: E.wraith1 },
      { kind: 'entity', id: E.wraith2 },
      { kind: 'entity', id: E.wraith3 },
      { kind: 'entity', id: E.illusion1 },
      { kind: 'entity', id: E.illusion2 },
      { kind: 'entity', id: E.rebel1 },
      { kind: 'entity', id: E.rebel2 },
    ],
    narrative: {
      processedEventIds: [],
      memoriesByEntityId: {},
      cluesByEntityId: {},
      directorTurns: [],
      relationshipsByEntityId: {
        [E.merlin]: { [E.arthur]: makeRelationship(E.arthur, { affinity: 50, trust: 60 }) },
        [E.kay]: { [E.arthur]: makeRelationship(E.arthur, { affinity: 20, trust: 20 }) },
        [E.guinevere]: { [E.arthur]: makeRelationship(E.arthur, { affinity: 30, trust: 40 }) },
        [E.gawain]: { [E.arthur]: makeRelationship(E.arthur, { affinity: 35, trust: 40 }) },
        [E.lancelot]: {
          [E.arthur]: makeRelationship(E.arthur, { affinity: 15, trust: 20 }),
          [E.guinevere]: makeRelationship(E.guinevere, { affinity: 25, trust: 25 }),
        },
        [E.mordred]: { [E.arthur]: makeRelationship(E.arthur, { affinity: -10, hostility: 15 }) },
        [E.morgan]: { [E.arthur]: makeRelationship(E.arthur, { affinity: -45, hostility: 55 }) },
      },
      stories: [{
        id: 'ar-opening-chapter',
        title: zh ? '第 1 章 · 石中剑广场' : 'Chapter 1 · Sword-in-the-Stone Square',
        body: zh
          ? '不列颠王位空悬，灰石广场中央的巨石上插着一柄刻满古铭的长剑。先与身旁的梅林交谈，听取石中剑的预言。'
          : 'Britain stands without a king. A longsword gleams from the anvil rock at the center of the plaza. Speak with Merlin to hear its prophecy.',
        createdAtSeconds: 0,
        eventIds: [],
        characterIds: [E.arthur, E.merlin, E.kay],
        chapterNumber: 1,
        source: 'local',
      }],
    },
  }

  return {
    id: 'scenario-arthur-holy-grail',
    title: zh ? '亚瑟王与圆桌骑士：寻找圣杯' : 'King Arthur & the Round Table: Quest for the Holy Grail',
    category: zh ? '剧情场景' : 'Story Scene',
    description: zh
      ? '大型史诗剧情场景：含 9 座乐高建筑群、3 处机关、2 处圣物子结构、25 名具名角色、7 条战役联动节点图剧情线与 7 个主线结局，覆盖石中剑、绿骑士、王者之剑、圣杯与卡姆兰之战。'
      : 'Flagship epic story world with 9 LEGO complexes, 3 gates, 2 relic sub-structures, 25 characters, 7 linked node-graph storylines, and 7 main endings spanning Camelot, the Holy Grail, and Camlann.',
    plan,
    world,
    scenario: mainScenario,
    additionalScenarios,
  }
}
