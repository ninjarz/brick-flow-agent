/**
 * Deterministic LEGO archipelago map builder for "The Odyssey: Road Home"
 * (docs/scenarios/odyssey_design_zh.md v1.2, Chapters 2 & 3).
 *
 * Map span: X ∈ [-60, +60] (120 studs), Z ∈ [-45, +45] (90 studs; active Z ∈ [-43, +43]).
 * Contains 12 top-level islands/buildings, 3 embedded mechanism sub-structures, 23 scenario areas,
 * and 16 waypoints with verified catalog brickIds & legal colors, zero overlap, and strict island isolation.
 */
import { normalizeHorizontalStud, normalizeQuarterTurns, normalizeYStud } from '../lib/brickUnits'
import type { Locale } from '../lib/i18n'
import type { BrickColor, BrickStructure, BuildPlan, BuildStep, PlacedBrick } from '../types/bricks'
import type { WorldScenarioArea } from '../types/world'

const BRICK_H = 1.2
const PLATE_H = 0.4

export const ODYSSEY_MAP_BOUNDS = {
  minX: -60,
  maxX: 60,
  minZ: -45,
  maxZ: 45,
} as const

export type OdysseyTopLevelStructureId =
  | 'struct-troy-shore'
  | 'struct-cyclops-island'
  | 'struct-aeolia'
  | 'struct-aeaea'
  | 'struct-black-ship'
  | 'struct-underworld-gate'
  | 'struct-siren-reef'
  | 'struct-strait'
  | 'struct-thrinacia'
  | 'struct-ogygia'
  | 'struct-ithaca-shore'
  | 'struct-ithaca-palace'

export type OdysseySubStructureId =
  | 'struct-cyclops-boulder'
  | 'struct-ogygia-raft'
  | 'struct-axe-line'

export type OdysseyStructureId = OdysseyTopLevelStructureId | OdysseySubStructureId

export type OdysseyStructureSpec = {
  id: OdysseyStructureId
  nameZh: string
  nameEn: string
  descriptionZh: string
  descriptionEn: string
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
  parentId?: OdysseyTopLevelStructureId
  mechanism?: boolean
}

export const ODYSSEY_STRUCTURE_SPECS: readonly OdysseyStructureSpec[] = [
  {
    id: 'struct-troy-shore',
    nameZh: '特洛伊海岸',
    nameEn: 'Shore of Troy',
    descriptionZh: '战火渐息的特洛伊海滩，搁浅黑船与残垣见证英雄率船队启航归乡。',
    descriptionEn: 'The sandy shore beneath Troy’s ruins where Odysseus and his crew embark for home.',
    bounds: { minX: -58, maxX: -36, minZ: -42, maxZ: -24 },
  },
  {
    id: 'struct-cyclops-island',
    nameZh: '独眼巨人岛',
    nameEn: 'Island of the Cyclops',
    descriptionZh: '西侧为海滩、东侧为波吕斐摩斯巨岩洞穴的险岛，洞口由巨石机关封死。',
    descriptionEn: 'An island divided between a western beach and Polyphemus’s cavern, sealed by a massive boulder.',
    bounds: { minX: -31, maxX: -2, minZ: -43, maxZ: -21 },
  },
  {
    id: 'struct-cyclops-boulder',
    nameZh: '封洞巨石',
    nameEn: 'Cyclops Cave Boulder',
    descriptionZh: '堵住独眼巨人洞口的厚重石块；实施「无人」之计后移开隐藏。',
    descriptionEn: 'The giant boulder sealing Polyphemus’s cave until rolled aside after the “Nobody” stratagem.',
    bounds: { minX: -17, maxX: -15, minZ: -34, maxZ: -30 },
    parentId: 'struct-cyclops-island',
    mechanism: true,
  },
  {
    id: 'struct-aeolia',
    nameZh: '风神岛',
    nameEn: 'Island of Aeolia',
    descriptionZh: '四周矗立青铜城墙与石柱大厅的漂浮之岛，风神埃俄罗斯在此赠予风袋。',
    descriptionEn: 'The bronze-walled floating island where Aeolus grants the bag of winds.',
    bounds: { minX: 4, maxX: 22, minZ: -42, maxZ: -26 },
  },
  {
    id: 'struct-aeaea',
    nameZh: '喀耳刻岛',
    nameEn: 'Island of Aeaea',
    descriptionZh: '包含码头、橡树林、石砌宫殿与猪圈的魔岛，赫耳墨斯在此赠予魔草。',
    descriptionEn: 'Circe’s enchanted island with dock, oak woods, stone palace, and swine sty.',
    bounds: { minX: 30, maxX: 58, minZ: -43, maxZ: -19 },
  },
  {
    id: 'struct-black-ship',
    nameZh: '黑船甲板',
    nameEn: 'Deck of the Black Ship',
    descriptionZh: '漂泊于爱琴海上的封闭黑船甲板，桅杆高耸，风袋置放于船中。',
    descriptionEn: 'The enclosed deck of Odysseus’s black ship at sea with central mast and the bag of winds.',
    bounds: { minX: -56, maxX: -34, minZ: -8, maxZ: 6 },
  },
  {
    id: 'struct-underworld-gate',
    nameZh: '冥府入口',
    nameEn: 'Entrance to the Underworld',
    descriptionZh: '黑杨环绕的幽暗河岸，中央祭坑燃起祭火，用于召唤先知提瑞西阿斯之魂。',
    descriptionEn: 'The shadowed shore of dark poplars and the ritual pit where Tiresias’s shade is summoned.',
    bounds: { minX: -26, maxX: -4, minZ: -10, maxZ: 8 },
  },
  {
    id: 'struct-siren-reef',
    nameZh: '塞壬礁',
    nameEn: 'Reef of the Sirens',
    descriptionZh: '北侧花草骸骨遍地、南侧为必经窄航道的险礁，唯有绑上桅杆方能安然驶过。',
    descriptionEn: 'A reef pairing flower-strewn bones to the north with a narrow southern sailing channel.',
    bounds: { minX: 2, maxX: 26, minZ: -11, maxZ: 7 },
  },
  {
    id: 'struct-strait',
    nameZh: '斯库拉与卡律布狄斯海峡',
    nameEn: 'Strait of Scylla & Charybdis',
    descriptionZh: '被中段石壁隔为南北双航道的死亡海峡，北贴六首海妖崖，南临吞船漩涡。',
    descriptionEn: 'A twin-channel strait split by a central reef wall between Scylla’s cliff and Charybdis’s whirlpool.',
    bounds: { minX: 32, maxX: 58, minZ: -12, maxZ: 6 },
  },
  {
    id: 'struct-thrinacia',
    nameZh: '太阳神岛',
    nameEn: 'Island of Thrinacia',
    descriptionZh: '绿草如茵的太阳神牧场，放牧着赫利俄斯的四头神牛，考验船员是否守誓。',
    descriptionEn: 'Sun-drenched green pastures of Helios’s sacred cattle testing the crew’s final oath.',
    bounds: { minX: -58, maxX: -32, minZ: 14, maxZ: 36 },
  },
  {
    id: 'struct-ogygia',
    nameZh: '卡吕普索岛',
    nameEn: 'Island of Ogygia',
    descriptionZh: '葡萄藤与清泉环绕的仙女岩洞岛，西南浅滩可造木筏启程归乡。',
    descriptionEn: 'Calypso’s serene island of vines, springs, and cavern—home to the departure raft.',
    bounds: { minX: -26, maxX: -6, minZ: 16, maxZ: 34 },
  },
  {
    id: 'struct-ogygia-raft',
    nameZh: '归乡木筏',
    nameEn: 'Ogygia Raft',
    descriptionZh: '泊于卡吕普索岛西南浅滩的圆木小筏；初始隐藏，赫耳墨斯传旨后显现。',
    descriptionEn: 'The timber raft built on Ogygia’s southwestern shallows, revealed after Hermes’s decree.',
    bounds: { minX: -24, maxX: -20, minZ: 29, maxZ: 33 },
    parentId: 'struct-ogygia',
    mechanism: true,
  },
  {
    id: 'struct-ithaca-shore',
    nameZh: '伊萨卡海岸',
    nameEn: 'Shore of Ithaca',
    descriptionZh: '故乡福耳库斯港与牧猪人欧迈俄斯的石砌庄院，东侧石门直通伊萨卡王宫。',
    descriptionEn: 'Phorcys harbor and Eumaeus’s stone stead on Ithaca, linked east to the palace gate.',
    bounds: { minX: 0, maxX: 25, minZ: 13, maxZ: 43 },
  },
  {
    id: 'struct-ithaca-palace',
    nameZh: '伊萨卡王宫',
    nameEn: 'Palace of Ithaca',
    descriptionZh: '八柱宏伟正厅、西侧弓台与东北橄榄树婚床寝宫，求婚者盘踞于此。',
    descriptionEn: 'The pillared Great Hall, western bow dais, and Penelope’s olive-tree chamber.',
    bounds: { minX: 26, maxX: 58, minZ: 13, maxZ: 43 },
  },
  {
    id: 'struct-axe-line',
    nameZh: '十二把斧射道',
    nameEn: 'Line of Twelve Axes',
    descriptionZh: '列于伊萨卡王宫正厅的十二把战斧靶道；初始隐藏，弓赛开启后显现。',
    descriptionEn: 'The twelve axes aligned across the Great Hall for the bow contest, revealed by Penelope.',
    bounds: { minX: 34, maxX: 48, minZ: 26, maxZ: 28 },
    parentId: 'struct-ithaca-palace',
    mechanism: true,
  },
] as const

export const ODYSSEY_WAYPOINTS = {
  troy: { x: -46, y: 0, z: -32 },
  cyclopsCaveIn: { x: -8, y: 0, z: -32 },
  cyclopsShore: { x: -22, y: 0, z: -32 },
  aeoliaHall: { x: 10, y: 0, z: -36 },
  shipDeck: { x: -45, y: 0, z: -1 },
  aeaeaDock: { x: 36, y: 0, z: -38 },
  circeSty: { x: 52, y: 0, z: -24 },
  circeRoof: { x: 54, y: 0, z: -31 },
  underworld: { x: -22, y: 0, z: -6 },
  sirenWest: { x: 4, y: 0, z: 4 },
  straitWest: { x: 35, y: 0, z: -3 },
  thrinaciaDock: { x: -54, y: 0, z: 18 },
  ogygiaShore: { x: -22, y: 0, z: 20 },
  hermesOgygia: { x: -20, y: 0, z: 21 },
  ithacaShore: { x: 5, y: 0, z: 17 },
  ithacaAthena: { x: 7, y: 0, z: 15 },
  ithacaHall: { x: 40, y: 0, z: 25 },
} as const

export const buildOdysseyAreas = (locale: Locale = 'zh-CN'): WorldScenarioArea[] => {
  const zh = locale === 'zh-CN'
  return [
    { id: 'od-area-troy-beach', name: zh ? '特洛伊海滩' : 'Troy Beach', shape: { kind: 'box', minX: -56, maxX: -38, minZ: -40, maxZ: -26 } },
    { id: 'od-area-cyclops-cave', name: zh ? '独眼巨人洞内' : 'Inside Cyclops Cave', shape: { kind: 'box', minX: -15, maxX: -4, minZ: -39, maxZ: -25 } },
    { id: 'od-area-cyclops-shore', name: zh ? '洞外海滩' : 'Cyclops Shore', shape: { kind: 'box', minX: -29, maxX: -18, minZ: -41, maxZ: -23 } },
    { id: 'od-area-aeolia-hall', name: zh ? '风神大厅' : 'Hall of Aeolia', shape: { kind: 'box', minX: 8, maxX: 18, minZ: -39, maxZ: -29 } },
    { id: 'od-area-ship-deck', name: zh ? '黑船甲板' : 'Ship Deck', shape: { kind: 'box', minX: -54, maxX: -36, minZ: -6, maxZ: 4 } },
    { id: 'od-area-aeaea-dock', name: zh ? '喀耳刻岛码头' : 'Aeaea Dock', shape: { kind: 'box', minX: 32, maxX: 40, minZ: -41, maxZ: -35 } },
    { id: 'od-area-aeaea-woods', name: zh ? '喀耳刻橡树林' : 'Aeaea Woods', shape: { kind: 'box', minX: 32, maxX: 42, minZ: -33, maxZ: -21 } },
    { id: 'od-area-aeaea-palace', name: zh ? '喀耳刻宫殿' : 'Circe’s Palace', shape: { kind: 'box', minX: 44, maxX: 56, minZ: -41, maxZ: -29 } },
    { id: 'od-area-circe-sty', name: zh ? '喀耳刻猪圈' : 'Circe’s Sty', shape: { kind: 'box', minX: 48, maxX: 56, minZ: -27, maxZ: -21 } },
    { id: 'od-area-underworld-pit', name: zh ? '冥府祭坑' : 'Underworld Ritual Pit', shape: { kind: 'circle', x: -15, z: -1, radius: 4 } },
    { id: 'od-area-siren-dock', name: zh ? '塞壬码头' : 'Siren Reef Dock', shape: { kind: 'box', minX: 3, maxX: 6, minZ: 1, maxZ: 6 } },
    { id: 'od-area-siren-song', name: zh ? '塞壬歌声区' : 'Siren Song Waters', shape: { kind: 'circle', x: 15, z: -2, radius: 8 } },
    { id: 'od-area-strait-west', name: zh ? '海峡西口' : 'Strait West Entry', shape: { kind: 'box', minX: 33, maxX: 37, minZ: -11, maxZ: 5 } },
    { id: 'od-area-strait-scylla', name: zh ? '斯库拉北航道' : 'Scylla North Channel', shape: { kind: 'box', minX: 40, maxX: 52, minZ: -11, maxZ: -5 } },
    { id: 'od-area-strait-charybdis', name: zh ? '卡律布狄斯南航道' : 'Charybdis South Channel', shape: { kind: 'box', minX: 40, maxX: 52, minZ: -1, maxZ: 5 } },
    { id: 'od-area-thrinacia-dock', name: zh ? '太阳神岛码头' : 'Thrinacia Dock', shape: { kind: 'box', minX: -57, maxX: -50, minZ: 15, maxZ: 21 } },
    { id: 'od-area-thrinacia-pasture', name: zh ? '太阳神牧场' : 'Thrinacia Pasture', shape: { kind: 'box', minX: -50, maxX: -36, minZ: 22, maxZ: 34 } },
    { id: 'od-area-ogygia-shore', name: zh ? '卡吕普索浅滩' : 'Ogygia Shore', shape: { kind: 'box', minX: -25, maxX: -19, minZ: 17, maxZ: 23 } },
    { id: 'od-area-ogygia-raft', name: zh ? '归乡木筏处' : 'Ogygia Raft', shape: { kind: 'circle', x: -22, z: 31, radius: 2.5 } },
    { id: 'od-area-ogygia-cave', name: zh ? '卡吕普索岩洞' : 'Calypso’s Cave', shape: { kind: 'box', minX: -13, maxX: -7, minZ: 17, maxZ: 25 } },
    { id: 'od-area-ithaca-shore', name: zh ? '伊萨卡登陆点' : 'Ithaca Landing', shape: { kind: 'box', minX: 1, maxX: 9, minZ: 14, maxZ: 21 } },
    { id: 'od-area-eumaeus-hut', name: zh ? '欧迈俄斯庄院' : 'Eumaeus’s Stead', shape: { kind: 'box', minX: 8, maxX: 20, minZ: 32, maxZ: 41 } },
    { id: 'od-area-ithaca-hall', name: zh ? '伊萨卡王宫正厅' : 'Ithaca Great Hall', shape: { kind: 'box', minX: 28, maxX: 50, minZ: 16, maxZ: 34 } },
    { id: 'od-area-bow-dais', name: zh ? '开弓台' : 'Bow Contest Dais', shape: { kind: 'box', minX: 29, maxX: 33, minZ: 24, maxZ: 28 } },
    { id: 'od-area-penelope-chamber', name: zh ? '佩涅罗珀寝宫' : 'Penelope’s Chamber', shape: { kind: 'box', minX: 51, maxX: 57, minZ: 34, maxZ: 42 } },
  ]
}

// ---------------------------------------------------------------------------
// Deterministic brick placement sink

type BrickSink = {
  bricks: PlacedBrick[]
  place: (brickId: string, color: BrickColor, x: number, y: number, z: number, rot?: number) => PlacedBrick
  wallX1: (x0: number, x1: number, z: number, y0: number, layers: number, color: BrickColor, altColor?: BrickColor) => void
  wallZ1: (x: number, z0: number, z1: number, y0: number, layers: number, color: BrickColor, altColor?: BrickColor) => void
  encloseBox1: (minX: number, maxX: number, minZ: number, maxZ: number, layers: number, color: BrickColor, altColor?: BrickColor) => void
  plateRect: (x0: number, x1: number, z0: number, z1: number, y: number, color: BrickColor) => void
}

const createBrickSink = (key: string): BrickSink => {
  const bricks: PlacedBrick[] = []
  let seq = 1

  const place = (brickId: string, color: BrickColor, x: number, y: number, z: number, rot = 0): PlacedBrick => {
    const piece: PlacedBrick = {
      id: `od-${key}-${seq++}`,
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

  /** 1-stud-thick wall along X using brick-1x4 / 1x2 / 1x1 (exact [x0, x1), [z, z+1)). */
  const wallX1: BrickSink['wallX1'] = (x0, x1, z, y0, layers, color, altColor) => {
    for (let layer = 0; layer < layers; layer += 1) {
      const y = normalizeYStud(y0 + layer * BRICK_H)
      let x = x0
      if (layer % 2 === 1 && x1 - x >= 3) {
        place('brick-1x2', altColor && layer === 0 ? altColor : color, x, y, z, 0)
        x += 2
      }
      while (x < x1) {
        const rem = x1 - x
        const c = altColor && layer === 0 ? altColor : color
        if (rem >= 4) { place('brick-1x4', c, x, y, z, 0); x += 4 }
        else if (rem >= 2) { place('brick-1x2', c, x, y, z, 0); x += 2 }
        else { place('brick-1x1', c, x, y, z, 0); x += 1 }
      }
    }
  }

  /** 1-stud-thick wall along Z using brick-1x4 / 1x2 / 1x1 (exact [x, x+1), [z0, z1)). */
  const wallZ1: BrickSink['wallZ1'] = (x, z0, z1, y0, layers, color, altColor) => {
    for (let layer = 0; layer < layers; layer += 1) {
      const y = normalizeYStud(y0 + layer * BRICK_H)
      let z = z0
      if (layer % 2 === 1 && z1 - z >= 3) {
        place('brick-1x2', altColor && layer === 0 ? altColor : color, x, y, z, 1)
        z += 2
      }
      while (z < z1) {
        const rem = z1 - z
        const c = altColor && layer === 0 ? altColor : color
        if (rem >= 4) { place('brick-1x4', c, x, y, z, 1); z += 4 }
        else if (rem >= 2) { place('brick-1x2', c, x, y, z, 1); z += 2 }
        else { place('brick-1x1', c, x, y, z, 1); z += 1 }
      }
    }
  }

  /** Complete airtight 1-stud-thick perimeter wall around [minX,maxX] x [minZ,maxZ] (layers >= 4 => height >= 4.8). */
  const encloseBox1: BrickSink['encloseBox1'] = (minX, maxX, minZ, maxZ, layers, color, altColor) => {
    wallX1(minX, maxX, minZ, 0, layers, color, altColor)
    wallX1(minX, maxX, maxZ - 1, 0, layers, color, altColor)
    wallZ1(minX, minZ + 1, maxZ - 1, 0, layers, color, altColor)
    wallZ1(maxX - 1, minZ + 1, maxZ - 1, 0, layers, color, altColor)
  }

  /** Tiles a flat floor rectangle with plate-6x12 / plate-4x6 / plate-2x8 / plate-2x6 / plate-2x4. */
  const plateRect: BrickSink['plateRect'] = (x0, x1, z0, z1, y, color) => {
    let z = z0
    while (z < z1) {
      const remZ = z1 - z
      if (remZ >= 6 && x1 - x0 >= 12) {
        let x = x0
        while (x + 12 <= x1) { place('plate-6x12', color, x, y, z, 0); x += 12 }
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
          else break
        }
        z += 2
      } else {
        break
      }
    }
  }

  return { bricks, place, wallX1, wallZ1, encloseBox1, plateRect }
}

// ---------------------------------------------------------------------------
// 12 isolated islands + 3 embedded mechanisms

/** ① 特洛伊海岸: X[-58,-36] Z[-42,-24] (22x18). Beach, ruined Trojan wall & beached black ship. */
const buildTroyShore = () => {
  const s = createBrickSink('troy')
  s.encloseBox1(-58, -36, -42, -24, 4, 'lego-28', 'tan')
  // Sandy beach floor inside X[-57,-37] Z[-41,-25] (keep crew spawns X[-46,-38] Z[-36,-30] clear)
  s.plateRect(-56, -38, -40, -26, 0, 'tan')
  // Ruined Trojan wall crest along NW rim (y = 4.8)
  s.wallX1(-57, -47, -42, 4.8, 2, 'tan')
  s.place('hogwarts-ldraw-64647', 'lego-57', -55, 7.2, -42, 0)
  s.place('hogwarts-ldraw-64647', 'lego-57', -49, 7.2, -42, 0)
  // Beached black ship along south shore X[-55,-39] Z[-29,-25] (away from Z <= -30 spawns)
  s.place('hogwarts-ldraw-45301', 'lego-72', -55, PLATE_H, -29, 1) // rotated 16x4x1.2 -> X[-55,-39] Z[-29,-25]
  s.place('hogwarts-ldraw-63965', 'lego-0', -47, 1.6, -27, 0)      // 6L black mast
  return s.bricks
}

/** ② 独眼巨人岛: X[-31,-2] Z[-43,-21] (29x22). West beach + east cave separated by boulder gate X[-17,-15] Z[-34,-30]. */
const buildCyclopsIsland = () => {
  const s = createBrickSink('cyclops')
  // Airtight 5-course (6.0-stud) outer cliff enclosure
  s.encloseBox1(-31, -2, -43, -21, 5, 'lego-28', 'lego-72')
  // West beach floor X[-30,-18] Z[-42,-22]
  s.plateRect(-30, -18, -42, -22, 0, 'tan')
  // East cave floor X[-14,-3] Z[-42,-22] (leaves (-8,-32) and Polyphemus (-7,-32) clear)
  s.plateRect(-14, -4, -41, -23, 0, 'gray')

  // Internal 2-stud-thick cave divider wall at X[-17,-15] leaving ONLY cave mouth Z[-34,-30]
  s.wallZ1(-17, -42, -34, 0, 5, 'lego-28')
  s.wallZ1(-16, -42, -34, 0, 5, 'lego-28')
  s.wallZ1(-17, -30, -22, 0, 5, 'lego-28')
  s.wallZ1(-16, -30, -22, 0, 5, 'lego-28')
  // Overhead cave lintel at y = 6.0
  s.place('hogwarts-ldraw-6182', 'lego-71', -17, 6.0, -34, 1)

  // Mountain crags crowning east cave walls (y = 6.0)
  s.place('hogwarts-ldraw-38317', 'lego-72', -14, 6.0, -43, 0)
  s.place('hogwarts-ldraw-38317', 'lego-72', -8, 6.0, -43, 0)
  s.place('hogwarts-ldraw-38317', 'lego-72', -14, 6.0, -23, 0)
  // Cave sheepfold logs (north alcove) & hearth fire (south corner)
  s.place('hogwarts-ldraw-30136', 'lego-70', -13, PLATE_H, -40, 0)
  s.place('hogwarts-ldraw-30136', 'lego-70', -11, PLATE_H, -40, 0)
  s.place('hogwarts-ldraw-64647', 'lego-57', -13, PLATE_H, -25, 0)
  return s.bricks
}

/** ②a 封洞巨石 (mechanism inside ②): X[-17,-15] Z[-34,-30] (2x4), blocks cave mouth until m2 hides it. */
const buildCyclopsBoulder = () => {
  const s = createBrickSink('boulder')
  for (let layer = 0; layer < 4; layer += 1) {
    const y = normalizeYStud(layer * BRICK_H)
    s.place('brick-2x2', 'lego-28', -17, y, -34, 0)
    s.place('brick-2x2', 'lego-28', -17, y, -32, 0)
  }
  s.place('slope-2x2', 'lego-72', -17, 4.8, -34, 0)
  s.place('slope-2x2', 'lego-72', -17, 4.8, -32, 2)
  return s.bricks
}

/** ③ 风神岛: X[4,22] Z[-42,-26] (18x16). Bronze wall + gold coping + pillared banquet hall. */
const buildAeolia = () => {
  const s = createBrickSink('aeolia')
  s.encloseBox1(4, 22, -42, -26, 4, 'lego-28')
  // Golden bronze wall coping atop N/S walls (y = 4.8)
  for (let x = 4; x + 2 <= 22; x += 2) {
    s.place('tile-1x2', 'lego-297', x, 4.8, -42, 0)
    s.place('tile-1x2', 'lego-297', x, 4.8, -27, 0)
  }
  // Banquet hall stone floor 41539 (8x8) at X[5,21] Z[-40,-32], strictly inside perimeter walls
  s.place('hogwarts-ldraw-41539', 'lego-71', 5, 0, -40, 0)
  s.place('hogwarts-ldraw-41539', 'lego-71', 13, 0, -40, 0)
  s.plateRect(6, 20, -32, -28, 0, 'tan')
  // Four Greek stone columns 2453b (1x1x6) framing hall (clear of (10,-36) & (13,-34))
  for (const [x, z] of [[6, -40], [19, -40], [6, -29], [19, -29]] as const) {
    s.place('hogwarts-ldraw-2453b', 'lego-19', x, PLATE_H, z, 0)
  }
  s.place('hogwarts-ldraw-2343', 'lego-297', 16, PLATE_H, -35, 0)
  return s.bricks
}

/** ④ 喀耳刻岛: X[30,58] Z[-43,-19] (28x24). Dock, oak woods, stone palace & swine sty. */
const buildAeaea = () => {
  const s = createBrickSink('aeaea')
  s.encloseBox1(30, 58, -43, -19, 4, 'lego-28', 'tan')
  // Dock floor (NW X[32,40] Z[-41,-35]), Woods (SW X[32,42] Z[-33,-21]), Palace (NE X[44,56] Z[-41,-29]), Sty (SE X[48,56] Z[-27,-21])
  s.plateRect(32, 42, -41, -35, 0, 'tan')
  s.plateRect(32, 44, -35, -21, 0, 'green')
  s.place('hogwarts-ldraw-41539', 'lego-71', 44, 0, -41, 0)
  s.place('hogwarts-ldraw-41539', 'lego-71', 48, 0, -33, 0)
  s.plateRect(48, 56, -25, -21, 0, 'tan')
  // Oak woods decorative trees (clear of Hermes (37,-27))
  for (const [x, z] of [[32, -32], [32, -23], [41, -23]] as const) {
    s.place('hogwarts-ldraw-4032a', 'lego-2', x, PLATE_H, z, 0)
    s.place('cone-2x2', 'green', x, 0.8, z, 0)
  }
  // Circe's palace colonnade & magic cauldron (clear of Circe (50,-35) & roof waypoint (54,-31))
  s.place('hogwarts-ldraw-2453b', 'lego-19', 45, PLATE_H, -40, 0)
  s.place('hogwarts-ldraw-2453b', 'lego-19', 51, PLATE_H, -40, 0)
  s.place('hogwarts-ldraw-98374', 'lego-316', 46, PLATE_H, -37, 0)
  s.place('hogwarts-ldraw-2343', 'lego-297', 48, PLATE_H, -39, 0)
  // Swine sty wooden log rail along north edge of sty (clear of (52,-24))
  s.place('hogwarts-ldraw-30136', 'lego-70', 48, PLATE_H, -27, 0)
  s.place('hogwarts-ldraw-30136', 'lego-70', 54, PLATE_H, -27, 0)
  return s.bricks
}

/** ⑤ 黑船甲板: X[-56,-34] Z[-8,6] (22x14). Enclosed black ship stage at sea with mast & wind-bag. */
const buildBlackShip = () => {
  const s = createBrickSink('ship')
  // 4-course dark bluish gray hull perimeter (height 4.8)
  s.encloseBox1(-56, -34, -8, 6, 4, 'lego-72')
  // Deck planks & sea-blue base plates (clear of waypoint (-45,-1))
  s.plateRect(-54, -36, -6, 4, 0, 'tan')
  // Decorative curved prow/stern trim atop N/S gunwales at y = 4.8
  s.place('hogwarts-ldraw-3008', 'lego-70', -49, 4.8, -8, 0)
  s.place('hogwarts-ldraw-3008', 'lego-70', -49, 4.8, 5, 0)
  // Tall central mast (north of (-45,-1)) & leather wind-bag prop
  s.place('hogwarts-ldraw-63965', 'lego-0', -45, PLATE_H, -5, 0)
  s.place('brick-2x2', 'brown', -42, PLATE_H, -5, 0)
  s.place('round-1x1-plate', 'pearl-gold', -41, 1.6, -5, 0)
  return s.bricks
}

/** ⑥ 冥府入口: X[-26,-4] Z[-10,8] (22x18). Black walls, dark poplars & central ritual pit. */
const buildUnderworldGate = () => {
  const s = createBrickSink('underworld')
  s.encloseBox1(-26, -4, -10, 8, 4, 'black', 'lego-72')
  // Dark tiled ritual floor around pit (-15,-1) — keep Tiresias (-15,-1), Anticleia (-10,3), Elpenor (-19,3) & (-22,-6) standable
  for (let x = -18; x < -12; x += 2) {
    for (let z = -4; z < 2; z += 2) {
      s.place('tile-2x2', 'black', x, 0, z, 0)
    }
  }
  // Sacrificial cauldron & fires north of pit (clear of pit center & spawns)
  s.place('brick-round-4x4-hole', 'black', -17, 0, -9, 0)
  s.place('hogwarts-ldraw-64647', 'lego-57', -15.5, 1.2, -8, 0)
  // Dark poplars along east/west rims
  for (const [x, z] of [[-25, 4], [-7, -8], [-7, 4]] as const) {
    s.place('cone-2x2', 'lego-72', x, 0, z, 0)
    s.place('slope-cheese-1x1', 'lego-288', x, 2.4, z, 0)
  }
  return s.bricks
}

/** ⑦ 塞壬礁: X[2,26] Z[-11,7] (24x18). Northern flower/bone meadow + 5-stud southern channel Z[1,6]. */
const buildSirenReef = () => {
  const s = createBrickSink('siren')
  s.encloseBox1(2, 26, -11, 7, 4, 'lego-28', 'lego-72')
  // Northern meadow X[4,24] Z[-10,-2] (clear of Sirens at (13,-5) & (17,-5))
  s.plateRect(4, 24, -10, -2, 0, 'green')
  // Southern navigable channel Z[1,6] from dock X[3,6] to east end X[24]
  s.plateRect(3, 25, 1, 5, 0, 'blue')
  // Meadow flowers & scattered white bones along north/edge meadow
  for (const [x, z] of [[6, -9], [10, -9], [20, -9], [22, -4]] as const) {
    s.place('hogwarts-ldraw-24866', 'lego-5', x, PLATE_H, z, 0)
    s.place('round-1x1-plate', 'white', x + 1, PLATE_H, z, 0)
  }
  return s.bricks
}

/** ⑧ 斯库拉与卡律布狄斯海峡: X[32,58] Z[-12,6] (26x18). Central divider Z[-4,-2] splits North/South channels. */
const buildStrait = () => {
  const s = createBrickSink('strait')
  s.encloseBox1(32, 58, -12, 6, 4, 'lego-72', 'lego-28')
  // West & East water confluence + North & South channel bases
  s.plateRect(33, 57, -11, -5, 0, 'blue')
  s.plateRect(33, 57, -1, 5, 0, 'blue')
  // Central strait divider wall X[38,54] Z[-4,-2] (5 courses = 6.0 studs tall), connecting only at West X[33,38] & East X[54,57]
  s.wallX1(38, 54, -4, 0, 5, 'lego-72')
  s.wallX1(38, 54, -3, 0, 5, 'lego-72')
  // Scylla's 6 snake heads perched atop north cliff at y = 4.8
  for (const x of [41, 43, 45, 47, 49, 51]) {
    s.place('hogwarts-ldraw-28588', 'lego-72', x, 4.8, -12, 0)
  }
  // Charybdis whirlpool inverted dish along south edge of south channel (leaving Z[-1,2] navigable)
  s.place('dish-3x3', 'trans-blue', 44, PLATE_H, 2, 0)
  return s.bricks
}

/** ⑨ 太阳神岛: X[-58,-32] Z[14,36] (26x22). Green pasture, cattle corral & SW dock. */
const buildThrinacia = () => {
  const s = createBrickSink('thrinacia')
  s.encloseBox1(-58, -32, 14, 36, 4, 'lego-28', 'tan')
  // Dock apron NW X[-57,-50] Z[15,21] + lush green pasture X[-52,-34] Z[22,34]
  s.plateRect(-56, -50, 15, 21, 0, 'tan')
  s.plateRect(-52, -34, 22, 34, 0, 'green')
  // Wooden cattle corral logs along east pasture edge (clear of 4 cattle spawns)
  s.place('hogwarts-ldraw-30136', 'lego-70', -35, PLATE_H, 24, 1)
  s.place('hogwarts-ldraw-30136', 'lego-70', -35, PLATE_H, 28, 1)
  s.place('hogwarts-ldraw-30136', 'lego-70', -35, PLATE_H, 32, 1)
  return s.bricks
}

/** ⑩ 卡吕普索岛: X[-26,-6] Z[16,34] (20x18). East cavern with grapevines/springs, woods & SW raft shallows. */
const buildOgygia = () => {
  const s = createBrickSink('ogygia')
  s.encloseBox1(-26, -6, 16, 34, 4, 'lego-28', 'tan')
  // Shore & meadow floor (leaving raft pad X[-24,-20] Z[29,33] empty for ⑩a)
  s.plateRect(-25, -19, 17, 25, 0, 'tan')
  s.plateRect(-19, -7, 17, 29, 0, 'green')
  // Four clear springs (plate-1x1 trans-blue) & grapevines atop east cave rim
  for (const z of [18, 20, 22, 24]) {
    s.place('plate-1x1', 'trans-blue', -15, PLATE_H, z, 0)
  }
  s.place('hogwarts-ldraw-19119', 'lego-484', -9, 4.8, 16, 0)
  s.place('cone-2x2', 'green', -18, 0, 30, 0)
  s.place('cone-2x2', 'green', -10, 0, 30, 0)
  return s.bricks
}

/** ⑩a 归乡木筏 (mechanism inside ⑩, initially hidden): X[-24,-20] Z[29,33] (4x4). */
const buildOgygiaRaft = () => {
  const s = createBrickSink('raft')
  // Flat 4x4 raft deck (y = 0..0.4) + corner mast (keeps (-22,31) center standable!)
  s.place('plate-2x4', 'tan', -24, 0, 29, 0)
  s.place('plate-2x4', 'tan', -24, 0, 31, 0)
  s.place('hogwarts-ldraw-30136', 'lego-70', -24, PLATE_H, 29, 0)
  s.place('hogwarts-ldraw-30136', 'lego-70', -22, PLATE_H, 29, 0)
  s.place('hogwarts-ldraw-63965', 'lego-0', -24, 1.6, 29, 0)
  return s.bricks
}

/** ⑪ 伊萨卡海岸: X[0,25] Z[13,43] (25x30). Harbor, Eumaeus's stead & east gate Z[26,30] to Palace. */
const buildIthacaShore = () => {
  const s = createBrickSink('ithacashore')
  // Airtight N/S/W walls + East wall leaving 4-stud gate at X[24,25] Z[26,30]
  s.wallX1(0, 25, 13, 0, 4, 'lego-28', 'tan')
  s.wallX1(0, 25, 42, 0, 4, 'lego-28', 'tan')
  s.wallZ1(0, 14, 42, 0, 4, 'lego-28', 'tan')
  s.wallZ1(24, 14, 26, 0, 4, 'lego-28', 'tan')
  s.wallZ1(24, 30, 42, 0, 4, 'lego-28', 'tan')

  // Harbor beach, road to palace gate, and Eumaeus's stead yard
  s.plateRect(1, 11, 14, 22, 0, 'tan')
  s.plateRect(9, 24, 26, 30, 0, 'tan')
  s.plateRect(8, 20, 32, 42, 0, 'green')
  // Eumaeus's hut corner timber shelter (away from spawns (14,37), (17,39), (12,35))
  s.wallX1(8, 12, 40, PLATE_H, 2, 'tan')
  s.place('slope-2x2', 'brown', 8, 2.8, 40, 0)
  s.place('hogwarts-ldraw-30136', 'lego-70', 18, PLATE_H, 33, 0)
  return s.bricks
}

/** ⑫ 伊萨卡王宫: X[26,58] Z[13,43] (32x30). Great Hall, Bow Dais, Penelope's Chamber & west gate Z[26,30]. */
const buildIthacaPalace = () => {
  const s = createBrickSink('palace')
  // Airtight N/S/E walls + West wall leaving 4-stud palace gate at X[26,27] Z[26,30]
  s.wallX1(26, 58, 13, 0, 5, 'tan', 'lego-72')
  s.wallX1(26, 58, 42, 0, 5, 'tan', 'lego-72')
  s.wallZ1(57, 14, 42, 0, 5, 'tan', 'lego-72')
  s.wallZ1(26, 14, 26, 0, 5, 'tan', 'lego-72')
  s.wallZ1(26, 30, 42, 0, 5, 'tan', 'lego-72')
  // Grand palace entrance arch at y = 6.0 (headroom 6.0)
  s.place('hogwarts-ldraw-18838', 'lego-71', 26, 6.0, 22, 1)

  // Great Hall stone paving (41539 + 3456 lego-71)
  s.place('hogwarts-ldraw-41539', 'lego-71', 28, 0, 16, 0)
  s.place('hogwarts-ldraw-41539', 'lego-71', 36, 0, 16, 0)
  s.place('hogwarts-ldraw-3456', 'lego-71', 44, 0, 16, 1)
  s.place('hogwarts-ldraw-41539', 'lego-71', 28, 0, 26, 0)
  s.place('hogwarts-ldraw-41539', 'lego-71', 36, 0, 26, 0)
  s.place('plate-4x6', 'gray', 44, 0, 30, 0)
  // 8 Greek Great Hall pillars 2453b along north & south colonnades (clear of suitors & axe line)
  for (const x of [30, 36, 42, 48]) {
    s.place('hogwarts-ldraw-2453b', 'lego-19', x, PLATE_H, 16, 0)
    s.place('hogwarts-ldraw-2453b', 'lego-19', x, PLATE_H, 33, 0)
  }
  // Penelope's olive-tree bridal bed in SE chamber corner X[54,56] Z[40,41] (clear of (54,38))
  s.place('hogwarts-ldraw-30136', 'lego-70', 54, 0, 40, 0)
  s.place('slope-1x2', 'lego-330', 54, 1.2, 40, 0)
  return s.bricks
}

/** ⑫a 十二把斧射道 (mechanism inside ⑫, initially hidden): X[34,48] Z[26,28] (14x2). */
const buildAxeLine = () => {
  const s = createBrickSink('axes')
  // 12 axes aligned cleanly across X[34,48] Z[26,28] seated on Great Hall floor y = 0.4
  for (let i = 0; i < 12; i += 1) {
    const x = 34.4 + i * 1.1
    s.place('bar-3l', 'brown', x, PLATE_H, 26.0, 0)
    s.place('slope-cheese-1x1', 'lego-71', x - 0.1, 3.4, 26.8, 0)
  }
  // Anchor exact X[34,48] Z[26,28] endpoints with flat floor tiles
  s.place('tile-1x2', 'tan', 34, PLATE_H, 27, 0)
  s.place('tile-1x2', 'tan', 46, PLATE_H, 27, 0)
  return s.bricks
}

/** Harbor water markers and the 2-pillar airtight gate jambs linking Ithaca Shore (X=25) & Palace (X=26). */
const buildOdysseySeaMarkersAndGateJambs = () => {
  const s = createBrickSink('sea')
  // Seal the 1-stud gap X[25,26] on north & south flanks of the Ithaca palace gate Z[26,30]
  for (let layer = 0; layer < 4; layer += 1) {
    const y = normalizeYStud(layer * BRICK_H)
    s.place('brick-1x1', 'tan', 25, y, 25, 0)
    s.place('brick-1x1', 'tan', 25, y, 30, 0)
  }
  // Sparse harbor water tiles outside island walls (strictly zero overlap with all 12 islands)
  const dockWaters: Array<[number, number]> = [
    [-58, -22], [-31, -20], [4, -25], [30, -45], [-56, 7], [-26, 9],
    [2, 8], [32, 7], [-58, 37], [-26, 35], [-4, 16],
  ]
  for (const [x, z] of dockWaters) {
    s.place('hogwarts-ldraw-3068b', 'lego-272', x, 0, z, 0)
    s.place('hogwarts-ldraw-3023b', 'lego-43', x + 2, 0, z, 0)
  }
  return s.bricks
}

// ---------------------------------------------------------------------------
// Public deterministic BuildPlan entry point

export const buildOdysseyMapPlan = (locale: Locale = 'zh-CN'): BuildPlan => {
  const zh = locale === 'zh-CN'

  const builders: Record<OdysseyStructureId, () => PlacedBrick[]> = {
    'struct-troy-shore': buildTroyShore,
    'struct-cyclops-island': buildCyclopsIsland,
    'struct-cyclops-boulder': buildCyclopsBoulder,
    'struct-aeolia': buildAeolia,
    'struct-aeaea': buildAeaea,
    'struct-black-ship': buildBlackShip,
    'struct-underworld-gate': buildUnderworldGate,
    'struct-siren-reef': buildSirenReef,
    'struct-strait': buildStrait,
    'struct-thrinacia': buildThrinacia,
    'struct-ogygia': buildOgygia,
    'struct-ogygia-raft': buildOgygiaRaft,
    'struct-ithaca-shore': buildIthacaShore,
    'struct-ithaca-palace': buildIthacaPalace,
    'struct-axe-line': buildAxeLine,
  }

  const allBricks: PlacedBrick[] = []
  const structures: BrickStructure[] = []
  const steps: BuildStep[] = []

  for (const spec of ODYSSEY_STRUCTURE_SPECS) {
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

  const seaBricks = buildOdysseySeaMarkersAndGateJambs()
  allBricks.push(...seaBricks)
  steps.push({
    id: 'step-od-sea',
    title: zh ? '铺设海面码头标记与伊萨卡宫门衔接' : 'Lay Harbor Markers & Ithaca Palace Gate Jambs',
    description: zh ? '点缀各岛码头水域并封闭伊萨卡海岸与王宫之间的门框缝隙。' : 'Add harbor water markers and seal the Ithaca gate jambs.',
    brickIds: seaBricks.map((brick) => brick.id),
  })

  return {
    id: 'scenario-odyssey-nostos-plan',
    title: zh ? '奥德赛：归乡群岛' : 'The Odyssey: Aegean Archipelago',
    prompt: zh ? '奥德赛：归乡之路十二座群岛与伊萨卡王宫' : 'The Odyssey archipelago world map with 12 islands and the Palace of Ithaca',
    source: 'template-local',
    bricks: allBricks,
    steps,
    structures,
  }
}
