/**
 * Deterministic LEGO archipelago map builder for "The Odyssey: Road Home"
 * (docs/scenarios/odyssey_design_zh.md v1.2, Chapters 2 & 3).
 *
 * Classic map: X ∈ [-60, +60], Z ∈ [-45, +45]. The expanded Ithaca extends to X=90, Z=73.
 * Contains 12 top-level islands/buildings, 3 embedded mechanisms, 25 classic / 26 expanded scenario areas,
 * and 17 waypoints with verified catalog brickIds & legal colors, zero overlap, and strict island isolation.
 */
import { sculptOdysseyStrait } from './odysseyStrait'
import { rigOdysseyBlackShip } from './odysseyBlackShip'
import { carveOgygia, erodeSirenReef, frameHeliosPasture, launchOgygiaRaft, ODYSSEY_SIREN_MAST } from './odysseyIslandShores'
import { shapeOdysseyUnderworld } from './odysseyUnderworld'
import { ArchitectureBuilder, slopeFacingRotation } from '../lib/brickArchitecture'
import { normalizeHorizontalStud, normalizeQuarterTurns, normalizeYStud } from '../lib/brickUnits'
import type { Locale } from '../types/locale'
import { AEOLIA, buildAeolia as buildAeoliaWindHall } from './odysseyAeolia'
export { ODYSSEY_AEOLIA_ROUTE } from './odysseyAeolia'
import { buildCircePalace, CIRCE_PALACE } from './odysseyCircePalace'
export { ODYSSEY_CIRCE_ROUTE } from './odysseyCircePalace'
import { buildCyclopsCove, COVE_RAIL, CYCLOPS_COVE } from './odysseyCyclopsCove'
export { ODYSSEY_CYCLOPS_ROUTE } from './odysseyCyclopsCove'
import { buildEumaeusWings, ITHACA_DISTRICTS, ithacaDistrictBuilders, type IthacaDistrictId } from './odysseyIthacaEstate'
export { ODYSSEY_ITHACA_ROUTE } from './odysseyIthacaEstate'
import { createTroyVoyage } from './odysseyTroyVoyage'
import { buildTroySlipway, TROY_SLIPWAY } from './odysseyTroySlipway'
export { ODYSSEY_TROY_ROUTE } from './odysseyTroySlipway'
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
  WorldScenarioCondition,
  WorldScenarioArea,
  WorldScenarioDialogueLine,
  WorldScenarioRuntime,
  WorldState,
  WorldTeleportAnimation,
} from '../types/world'
import type { WorldScenarioAsset } from '../types/worldScenario'
import { worldEntityDefinitionById } from './worldEntityDefinitions'

const BRICK_H = 1.2
const PLATE_H = 0.4
const OGYGIA_RAFT_DECK = { minX: -24, maxX: -20, minZ: 29, maxZ: 33 } as const

export type OdysseyEdition = 'classic' | 'expanded'

export const ODYSSEY_CLASSIC_MAP_BOUNDS = {
  minX: -60,
  maxX: 60,
  minZ: -45,
  maxZ: 45,
} as const

// Only the expanded Troy lodging reaches two studs farther north.
export const ODYSSEY_MAP_BOUNDS = { ...ODYSSEY_CLASSIC_MAP_BOUNDS, minX: -76, maxX: 90, minZ: -47, maxZ: 73 } as const

export type OdysseyTopLevelStructureId =
  | IthacaDistrictId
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

export const ODYSSEY_CLASSIC_STRUCTURE_SPECS: readonly OdysseyStructureSpec[] = [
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
    bounds: OGYGIA_RAFT_DECK,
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
    descriptionZh: '红瓦八柱正厅内，蓝边石道通向西侧弓台；东南拱门后是橄榄树婚床。',
    descriptionEn: 'A red-roofed hall of eight columns, the western bow dais and Penelope’s olive-tree bed beyond the southeast arch.',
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

export const ODYSSEY_STRUCTURE_SPECS: readonly OdysseyStructureSpec[] = [
  ...ODYSSEY_CLASSIC_STRUCTURE_SPECS.map(spec => {
    if (spec.id === TROY_SLIPWAY.id) return TROY_SLIPWAY
    if (spec.id === CYCLOPS_COVE.id) return CYCLOPS_COVE
    if (spec.id === AEOLIA.id) return AEOLIA
    if (spec.id === CIRCE_PALACE.id) return CIRCE_PALACE
    if (spec.id === 'struct-siren-reef') return {
      ...spec,
      descriptionZh: '花草与白骨布满北岸，黑船狭窄的木甲板从南侧擦过。到卷帆桅杆旁听歌，或以蜂蜡封耳驶过。',
      descriptionEn: 'Flowers and bones mark the north shore. Pass the singers on the Black Ship’s narrow deck; listen beside the furled mast or sail on with ears waxed shut.',
    }
    if (spec.id === 'struct-ithaca-shore') return {
      ...spec,
      descriptionZh: '循橄榄林走到欧迈俄斯的庄院：红瓦下生着炉火，葡萄架后是留宿的石屋。东侧石门直通王宫。',
      descriptionEn: 'Through the olive grove, Eumaeus keeps a hearth under red tiles and a guest bed beyond the vine arbour. The east gate leads to the palace.',
    }
    return spec
  }),
  ...ITHACA_DISTRICTS,
]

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

export const buildOdysseyAreas = (locale: Locale = 'zh-CN', edition: OdysseyEdition = 'expanded'): WorldScenarioArea[] => {
  const pavedFloor = edition === 'expanded' ? { waypointY: PLATE_H } : {}
  const mast = ODYSSEY_SIREN_MAST
  const zh = locale === 'zh-CN'
  return [
    { id: 'od-area-troy-beach', name: zh ? '特洛伊海滩' : 'Troy Beach', shape: { kind: 'box', minX: -56, maxX: -38, minZ: -40, maxZ: -26 } },
    { id: 'od-area-cyclops-cave', name: zh ? '独眼巨人洞内' : 'Inside Cyclops Cave', shape: { kind: 'box', minX: -15, maxX: -4, minZ: -39, maxZ: -25 } },
    ...(edition === 'expanded' ? [{
      id: 'od-area-cyclops-brace', name: zh ? '石门内侧' : 'Inside the stone door',
      waypointY: PLATE_H, shape: { kind: 'box' as const,
        minX: -13.7, maxX: -13.2, minZ: -33.8, maxZ: -30.2, minY: .35, maxY: .45 },
    }] : []),
    { id: 'od-area-cyclops-shore', name: zh ? '洞外海滩' : 'Cyclops Shore', shape: { kind: 'box', minX: -29, maxX: -18, minZ: -41, maxZ: -23 } },
    { id: 'od-area-aeolia-hall', name: zh ? '风神大厅' : 'Hall of Aeolia', shape: { kind: 'box', minX: 8, maxX: 18, minZ: -39, maxZ: -29 } },
    { id: 'od-area-ship-deck', name: zh ? '黑船甲板' : 'Ship Deck', shape: { kind: 'box', minX: -54, maxX: -36, minZ: -6, maxZ: 4 } },
    { id: 'od-area-aeaea-dock', ...pavedFloor, name: zh ? '喀耳刻岛码头' : 'Aeaea Dock', shape: { kind: 'box', minX: 32, maxX: 40, minZ: -41, maxZ: -35 } },
    { id: 'od-area-aeaea-woods', ...pavedFloor, name: zh ? '喀耳刻橡树林' : 'Aeaea Woods', shape: { kind: 'box', minX: 32, maxX: 42, minZ: -33, maxZ: -21 } },
    { id: 'od-area-aeaea-palace', ...pavedFloor, name: zh ? '喀耳刻宫殿' : 'Circe’s Palace', shape: { kind: 'box', minX: 44, maxX: 56, minZ: -41, maxZ: -29 } },
    { id: 'od-area-circe-sty', ...pavedFloor, name: zh ? '喀耳刻猪圈' : 'Circe’s Sty', shape: { kind: 'box', minX: 48, maxX: 56, minZ: -27, maxZ: -21 } },
    { id: 'od-area-underworld-pit', ...(edition === 'expanded' ? { waypointY: PLATE_H, waypointOffset: { x: -1, z: -1 } } : {}), name: zh ? '冥府祭坑' : 'Underworld Ritual Pit', shape: { kind: 'circle', x: -15, z: -1, radius: 4 } },
    { id: 'od-area-siren-dock', name: zh ? '塞壬码头' : 'Siren Reef Dock', shape: { kind: 'box', minX: 3, maxX: 6, minZ: 1, maxZ: 6 } },
    edition === 'expanded'
      ? { id: 'od-area-siren-song', name: zh ? '塞壬礁·黑船桅杆旁' : 'Siren Reef · Beside the mast',
        waypointY: mast.y, shape: { kind: 'box', minX: mast.x - 1, maxX: mast.x + 2, minZ: mast.z - 1.5, maxZ: mast.z + .5 } }
      : { id: 'od-area-siren-song', name: zh ? '塞壬歌声区' : 'Siren Song Waters', shape: { kind: 'circle', x: 15, z: -2, radius: 8 } },
    { id: 'od-area-strait-west', name: zh ? '海峡西口' : 'Strait West Entry', shape: { kind: 'box', minX: 33, maxX: 37, minZ: -11, maxZ: 5 } },
    { id: 'od-area-strait-scylla', ...(edition === 'expanded' ? { waypointY: PLATE_H, waypointOffset: { x: -3, z: 1 } } : {}), name: zh ? '斯库拉北航道' : 'Scylla North Channel', shape: { kind: 'box', minX: 40, maxX: 52, minZ: -11, maxZ: -5 } },
    { id: 'od-area-strait-charybdis', ...pavedFloor, name: zh ? '卡律布狄斯南航道' : 'Charybdis South Channel', shape: { kind: 'box', minX: 40, maxX: 52, minZ: -1, maxZ: 5 } },
    { id: 'od-area-thrinacia-dock', ...pavedFloor, name: zh ? '太阳神岛码头' : 'Thrinacia Dock', shape: { kind: 'box', minX: -57, maxX: -50, minZ: 15, maxZ: 21 } },
    { id: 'od-area-thrinacia-pasture', ...pavedFloor, name: zh ? '太阳神牧场' : 'Thrinacia Pasture', shape: { kind: 'box', minX: -50, maxX: -36, minZ: 22, maxZ: 34 } },
    { id: 'od-area-ogygia-shore', name: zh ? '卡吕普索浅滩' : 'Ogygia Shore', shape: { kind: 'box', minX: -25, maxX: -19, minZ: 17, maxZ: 23 } },
    // Keep the trigger on the level deck, not on the shore walkway,
    // the prow trim or the water beside the raft.
    { id: 'od-area-ogygia-raft', name: zh ? '归乡木筏甲板' : 'Ogygia Raft Deck', waypointY: PLATE_H, shape: {
      kind: 'box', minX: OGYGIA_RAFT_DECK.minX + 1, maxX: OGYGIA_RAFT_DECK.maxX - 1,
      minZ: OGYGIA_RAFT_DECK.minZ + 1, maxZ: OGYGIA_RAFT_DECK.maxZ - 1,
      minY: PLATE_H - .05, maxY: PLATE_H + .05,
    } },
    { id: 'od-area-ogygia-cave', name: zh ? '卡吕普索岩洞' : 'Calypso’s Cave',
      // Aim just inside the mouth, in line with the flush spring crossing at z=22.
      ...(edition === 'expanded' ? { waypointY: PLATE_H, waypointOffset: { x: -2, z: 1 } } : {}),
      shape: { kind: 'box', minX: -13, maxX: -7, minZ: 17, maxZ: 25 } },
    { id: 'od-area-ithaca-shore', ...pavedFloor, name: zh ? '伊萨卡登陆点' : 'Ithaca Landing', shape: { kind: 'box', minX: 1, maxX: 9, minZ: 14, maxZ: 21 } },
    { id: 'od-area-eumaeus-hut', ...pavedFloor, name: zh ? '欧迈俄斯庄院' : 'Eumaeus’s Stead', shape: { kind: 'box', minX: 8, maxX: 20, minZ: 32, maxZ: 41 } },
    { id: 'od-area-ithaca-hall', ...pavedFloor, name: zh ? '伊萨卡王宫正厅' : 'Ithaca Great Hall', shape: { kind: 'box', minX: 28, maxX: 50, minZ: 16, maxZ: 37 } },
    { id: 'od-area-bow-dais', ...(edition === 'expanded' ? { waypointY: 2 * PLATE_H } : {}), name: zh ? '开弓台' : 'Bow Contest Dais', shape: { kind: 'box', minX: 29, maxX: 33, minZ: 24, maxZ: 28 } },
    { id: 'od-area-penelope-chamber', ...pavedFloor, name: zh ? '佩涅罗珀寝宫' : 'Penelope’s Chamber', shape: { kind: 'box', minX: 51, maxX: 57, minZ: 34, maxZ: 42 } },
  ]
}

// ---------------------------------------------------------------------------
// Deterministic brick placement sink

type BrickSink = {
  bricks: PlacedBrick[]
  place: (brickId: string, color: BrickColor, x: number, y: number, z: number, rot?: number) => PlacedBrick
  wallX1: (x0: number, x1: number, z: number, y0: number, layers: number, color: BrickColor, altColor?: BrickColor) => void
  wallZ1: (x: number, z0: number, z1: number, y0: number, layers: number, color: BrickColor, altColor?: BrickColor) => void
  wallX2: (x0: number, x1: number, z: number, y0: number, layers: number, color: BrickColor, altColor?: BrickColor) => void
  wallZ2: (x: number, z0: number, z1: number, y0: number, layers: number, color: BrickColor, altColor?: BrickColor) => void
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

  /** 2-stud-thick wall along X using brick-2x4 / 2x2 (exact [x0, x1), [z, z+2)). */
  const wallX2: BrickSink['wallX2'] = (x0, x1, z, y0, layers, color, altColor) => {
    for (let layer = 0; layer < layers; layer += 1) {
      const y = normalizeYStud(y0 + layer * BRICK_H)
      let x = x0
      if (layer % 2 === 1 && x1 - x >= 4) {
        place('brick-2x2', altColor && layer === 0 ? altColor : color, x, y, z, 0)
        x += 2
      }
      while (x < x1) {
        const rem = x1 - x
        const c = altColor && layer === 0 ? altColor : color
        if (rem >= 4) { place('brick-2x4', c, x, y, z, 0); x += 4 }
        else if (rem >= 2) { place('brick-2x2', c, x, y, z, 0); x += 2 }
        else break
      }
    }
  }

  /** 2-stud-thick wall along Z using brick-2x4 / 2x2 (exact [x, x+2), [z0, z1)). */
  const wallZ2: BrickSink['wallZ2'] = (x, z0, z1, y0, layers, color, altColor) => {
    for (let layer = 0; layer < layers; layer += 1) {
      const y = normalizeYStud(y0 + layer * BRICK_H)
      let z = z0
      if (layer % 2 === 1 && z1 - z >= 4) {
        place('brick-2x2', altColor && layer === 0 ? altColor : color, x, y, z, 1)
        z += 2
      }
      while (z < z1) {
        const rem = z1 - z
        const c = altColor && layer === 0 ? altColor : color
        if (rem >= 4) { place('brick-2x4', c, x, y, z, 1); z += 4 }
        else if (rem >= 2) { place('brick-2x2', c, x, y, z, 1); z += 2 }
        else break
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

  /** Tiles a flat floor rectangle with plate-6x12 / plate-4x6 / plate-2x8 / plate-2x6 / plate-2x4 / plate-2x2. */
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
          else if (remX >= 2) { place('plate-2x2', color, x, y, z, 0); x += 2 }
          else break
        }
        z += 2
      } else {
        break
      }
    }
  }

  return { bricks, place, wallX1, wallZ1, wallX2, wallZ2, encloseBox1, plateRect }
}

/** Reusable full-bodied, 100% stud-supported LEGO tree (4x4 canopy, zero floating). */
const addOdysseyTree = (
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
// 12 grand, zero-floating isolated islands + 3 embedded mechanisms

/** ① 特洛伊海岸: X[-58,-36] Z[-42,-24] (22x18). Beach, 9.6H ruined Trojan battlements & brick-built beached black ship. */
const buildTroyShore = () => {
  const s = createBrickSink('troy')
  s.encloseBox1(-58, -36, -42, -24, 5, 'lego-28', 'tan')
  // Sandy beach floor inside X[-57,-37] Z[-41,-25] (keep crew spawns X[-46,-38] Z[-36,-30] clear)
  s.plateRect(-56, -38, -40, -26, 0, 'tan')
  // Ruined Trojan city wall bastion along NW rim (X[-57,-45] Z[-42,-40], full 2-stud-thick 8.4H base -> 9.6H!)
  s.wallX1(-57, -45, -42, 6.0, 2, 'tan')
  s.wallX1(-57, -45, -41, 0, 7, 'tan', 'gray')
  s.place('round-1x1-plate', 'trans-orange', -55, 8.4, -42, 0)
  s.place('round-1x1-plate', 'trans-orange', -49, 8.4, -42, 0)
  s.place('slope-2x2', 'tan', -57, 8.4, -42, 3)
  s.place('slope-2x2', 'tan', -47, 8.4, -42, 1)

  // Solid brick-built beached Trojan black ship along south shore X[-55,-41] Z[-28,-26] (away from Z <= -30 spawns)
  s.wallX2(-53, -43, -28, PLATE_H, 2, 'black', 'gray')
  s.place('slope-2x2', 'black', -55, PLATE_H, -28, 3)
  s.place('slope-2x2', 'black', -43, PLATE_H, -28, 1)
  // Solid brick mast & furled white sail (height 7.6H, 100% stud-supported)
  for (let layer = 0; layer < 4; layer += 1) {
    s.place('brick-1x1', 'brown', -48, normalizeYStud(2.8 + layer * BRICK_H), -27, 0)
  }
  s.place('plate-1x4', 'white', -50, 7.6, -27, 0)
  return s.bricks
}

/** ② 独眼巨人岛: X[-31,-2] Z[-43,-21] (29x22). West beach + 10.8H rock cavern bridged by twin 92950 arches. */
const buildCyclopsIsland = () => {
  const s = createBrickSink('cyclops')
  // West beach 1-stud perimeter (X[-31,-17], 5 courses = 6.0H)
  s.wallX1(-31, -15, -43, 0, 5, 'lego-28', 'lego-72')
  s.wallX1(-31, -15, -22, 0, 5, 'lego-28', 'lego-72')
  s.wallZ1(-31, -42, -22, 0, 5, 'lego-28', 'lego-72')

  // East cavern 2-stud-thick towering cliff walls (6 courses = 7.2H, supports full 4x2 crags 38317!)
  s.wallX2(-15, -3, -43, 0, 6, 'gray', 'tan')
  s.wallX2(-15, -3, -23, 0, 6, 'gray', 'tan')
  s.wallZ2(-4, -41, -23, 0, 6, 'gray', 'tan')
  s.wallZ1(-3, -43, -41, 0, 6, 'lego-28') // NE corner anchor at X[-3,-2] Z[-43,-41]
  s.wallZ1(-3, -23, -21, 0, 6, 'lego-28') // SE corner anchor at X[-3,-2] Z[-23,-21]

  // West beach floor X[-30,-18] Z[-42,-22] + East cave floor X[-14,-4] Z[-41,-23] (keeps (-8,-32) & (-7,-32) open)
  s.plateRect(-30, -18, -42, -22, 0, 'tan')
  s.plateRect(-14, -4, -41, -23, 0, 'gray')

  // Internal 2-stud-thick cave divider wall at X[-17,-15] (6 courses = 7.2H) leaving ONLY cave mouth Z[-34,-30]
  s.wallZ1(-17, -42, -34, 0, 6, 'lego-28')
  s.wallZ1(-16, -42, -34, 0, 6, 'lego-28')
  s.wallZ1(-17, -30, -22, 0, 6, 'lego-28')
  s.wallZ1(-16, -30, -22, 0, 6, 'lego-28')
  // Bridged twin 6-stud arches 92950 spanning Z[-35,-29] at y = 7.2 (both ends rest solidly on divider walls!)
  s.place('hogwarts-ldraw-92950', 'lego-70', -17, 7.2, -35, 1)
  s.place('hogwarts-ldraw-92950', 'lego-70', -16, 7.2, -35, 1)
  s.place('brick-2x4', 'gray', -17, 8.4, -34, 1)

  // Towering mountain crags 38317 seated 100% on the 2-stud-thick east cave cliffs (height 10.8H!)
  s.place('hogwarts-ldraw-38317', 'lego-72', -14, 7.2, -43, 0)
  s.place('hogwarts-ldraw-38317', 'lego-72', -8, 7.2, -43, 0)
  s.place('hogwarts-ldraw-38317', 'lego-72', -14, 7.2, -23, 0)
  s.place('hogwarts-ldraw-38317', 'lego-72', -8, 7.2, -23, 0)

  // Cave sheepfold logs (north alcove) & hearth fire (south corner)
  s.place('hogwarts-ldraw-30136', 'lego-70', -13, PLATE_H, -40, 0)
  s.place('hogwarts-ldraw-30136', 'lego-70', -11, PLATE_H, -40, 0)
  s.place('brick-2x2', 'gray', -13, PLATE_H, -26, 0)
  s.place('round-1x1-plate', 'trans-orange', -13, 1.6, -26, 0)
  return s.bricks
}

/** ②a 封洞巨石 (mechanism inside ②): X[-17,-15] Z[-34,-30] (2x4), 7.2H boulder blocking cave mouth until m2 hides it. */
const buildCyclopsBoulder = () => {
  const s = createBrickSink('boulder')
  for (let layer = 0; layer < 5; layer += 1) {
    const y = normalizeYStud(layer * BRICK_H)
    s.place('brick-2x2', 'lego-28', -17, y, -34, 0)
    s.place('brick-2x2', 'lego-28', -17, y, -32, 0)
  }
  s.place('slope-2x2', 'lego-72', -17, 6.0, -34, 0)
  s.place('slope-2x2', 'lego-72', -17, 6.0, -32, 2)
  return s.bricks
}

/** ③ 风神岛: X[4,22] Z[-42,-26] (18x16). Thick bronze wall + golden coping + pillared Greek banquet hall (9.6H). */
const buildAeolia = () => {
  const s = createBrickSink('aeolia')
  // Solid 2-stud-thick bronze walls (5 courses = 6.0H)
  s.wallX2(4, 22, -42, 0, 5, 'lego-28')
  s.wallX2(4, 22, -28, 0, 5, 'lego-28')
  s.wallZ2(4, -40, -28, 0, 5, 'lego-28')
  s.wallZ2(20, -40, -28, 0, 5, 'lego-28')
  // Golden bronze wall coping atop N/S walls + 4 corner wind towers (9.6H)
  for (let x = 6; x + 2 <= 20; x += 2) {
    s.place('tile-1x2', 'lego-297', x, 6.0, -42, 0)
    s.place('tile-1x2', 'lego-297', x, 6.0, -27, 0)
  }
  for (const [x, z] of [[4, -42], [20, -42], [4, -28], [20, -28]] as const) {
    s.place('brick-2x2', 'tan', x, 6.0, z, 0)
    s.place('cone-2x2', 'yellow', x, 7.2, z, 0)
  }
  // Studded banquet hall stone floor X[6,20] Z[-40,-28] (14x12, clear of (10,-36) & (13,-34))
  s.plateRect(6, 20, -40, -28, 0, 'gray')
  // Four Greek stone columns 2453b bridged in pairs by stone entablature beams (height 7.6H)
  for (const [x, z] of [[6, -40], [12, -40], [6, -29], [12, -29]] as const) {
    s.place('hogwarts-ldraw-2453b', 'lego-19', x, PLATE_H, z, 0)
  }
  s.place('plate-2x8', 'tan', 6, 6.4, -40, 0)
  s.place('plate-2x8', 'tan', 6, 6.4, -30, 0)
  s.place('hogwarts-ldraw-2343', 'lego-297', 17, PLATE_H, -35, 0)
  return s.bricks
}

/** ④ 喀耳刻岛: X[30,58] Z[-43,-19] (28x24). Dock, full-bodied oak woods, pillared stone palace (9.2H) & swine sty. */
const buildAeaea = () => {
  const s = createBrickSink('aeaea')
  s.encloseBox1(30, 58, -43, -19, 5, 'lego-28', 'tan')
  // Dock floor (NW), Woods (SW), Palace (NE), Sty (SE)
  s.plateRect(32, 42, -41, -35, 0, 'tan')
  s.plateRect(32, 44, -35, -21, 0, 'green')
  s.place('hogwarts-ldraw-41539', 'lego-71', 44, 0, -41, 0)
  s.place('plate-4x6', 'gray', 52, 0, -41, 1)
  s.place('plate-2x4', 'gray', 52, 0, -35, 0)
  s.place('hogwarts-ldraw-41539', 'lego-71', 48, 0, -33, 0)
  s.plateRect(48, 56, -25, -21, 0, 'tan')

  // Full-bodied 4x4 oak woods trees (clear of Hermes (37,-27))
  addOdysseyTree(s, 32, -33, PLATE_H, { trunkLayers: 3 })
  addOdysseyTree(s, 32, -25, PLATE_H, { trunkLayers: 3 })
  addOdysseyTree(s, 39, -25, PLATE_H, { trunkLayers: 3 })

  // Circe's Greek palace colonnade along north palace terrace + pediment roof (9.2H, clear of (50,-35) & (54,-31))
  for (const x of [45, 48, 51, 54]) {
    s.place('hogwarts-ldraw-2453b', 'lego-19', x, PLATE_H, -40, 0)
  }
  s.place('plate-2x6', 'tan', 45, 6.4, -41, 0)
  s.place('plate-2x6', 'tan', 51, 6.4, -41, 0)
  s.place('brick-2x4', 'tan', 47, 6.8, -41, 0)
  s.place('brick-2x4', 'tan', 51, 6.8, -41, 0)
  s.place('slope-2x2', 'brown', 47, 8.0, -41, 3)
  s.place('slope-2x2', 'brown', 53, 8.0, -41, 1)
  // Magic cauldron & golden goblet on integer studs
  s.place('dish-3x3', 'black', 45, PLATE_H, -38, 0)
  s.place('hogwarts-ldraw-2343', 'lego-297', 49, PLATE_H, -39, 0)

  // Swine sty wooden log rail along north edge of sty (clear of (52,-24))
  s.place('hogwarts-ldraw-30136', 'lego-70', 48, PLATE_H, -27, 0)
  s.place('hogwarts-ldraw-30136', 'lego-70', 54, PLATE_H, -27, 0)
  return s.bricks
}

/** ⑤ 黑船甲板: X[-56,-34] Z[-8,6] (22x14). Enclosed black ship stage with raised prow/stern & 10.4H brick mast. */
const buildBlackShip = () => {
  const s = createBrickSink('ship')
  // 4-course dark bluish gray hull perimeter (height 4.8)
  s.encloseBox1(-56, -34, -8, 6, 4, 'lego-72')
  // Raised prow (west) & stern deckhouse (east) up to 7.2H
  s.wallZ1(-56, -7, 5, 4.8, 2, 'black')
  s.wallZ1(-35, -7, 5, 4.8, 2, 'black')
  s.place('hogwarts-ldraw-3008', 'lego-70', -49, 4.8, -8, 0)
  s.place('hogwarts-ldraw-3008', 'lego-70', -49, 4.8, 5, 0)

  // Deck planks (clear of waypoint (-45,-1))
  s.plateRect(-54, -36, -6, 4, 0, 'tan')
  // Towering brick-built mainmast & yardarm north of center (10.4H, 100% stud-supported!)
  for (let layer = 0; layer < 6; layer += 1) {
    s.place('brick-2x2', 'brown', -46, normalizeYStud(PLATE_H + layer * BRICK_H), -6, 0)
  }
  s.place('plate-2x8', 'white', -49, 7.6, -6, 0)
  s.place('cone-2x2', 'red', -46, 8.0, -6, 0)
  // Leather bag of winds prop beside mast
  s.place('brick-2x2', 'brown', -42, PLATE_H, -5, 0)
  s.place('round-1x1-plate', 'pearl-gold', -41, 1.6, -5, 0)
  return s.bricks
}

/** ⑥ 冥府入口: X[-26,-4] Z[-10,8] (22x18). Black walls, twin obsidian obelisks (8.4H), dark poplars & ritual hearth. */
const buildUnderworldGate = () => {
  const s = createBrickSink('underworld')
  s.encloseBox1(-26, -4, -10, 8, 5, 'black', 'lego-72')
  // Dark tiled ritual floor around pit (-15,-1) — keep Tiresias (-15,-1), Anticleia (-10,3), Elpenor (-19,3) & (-22,-6) standable
  for (let x = -18; x < -12; x += 2) {
    for (let z = -4; z < 2; z += 2) {
      s.place('tile-2x2', 'black', x, 0, z, 0)
    }
  }
  // Solid obsidian sacrificial altar & twin flames north of pit (all integer studs, zero hole-floating!)
  s.place('brick-2x4', 'black', -17, 0, -9, 0)
  s.place('round-1x1-plate', 'trans-orange', -17, 1.2, -9, 0)
  s.place('round-1x1-plate', 'trans-orange', -14, 1.2, -9, 0)
  // Twin obsidian underworld obelisks flanking the altar (height 8.4H)
  for (const x of [-21, -11]) {
    for (let layer = 0; layer < 5; layer += 1) {
      s.place('brick-2x2', 'black', x, normalizeYStud(layer * BRICK_H), -9, 0)
    }
    s.place('cone-2x2', 'lego-72', x, 6.0, -9, 0)
  }
  // Full-bodied eerie dark poplars in SW & NE corners (strictly clear of (-10,3) & (-19,3))
  addOdysseyTree(s, -25, 3, 0, { trunkLayers: 3, trunkColor: 'black', leafColor: 'black' })
  addOdysseyTree(s, -9, -9, 0, { trunkLayers: 3, trunkColor: 'black', leafColor: 'black' })
  return s.bricks
}

/** ⑦ 塞壬礁: X[2,26] Z[-11,7] (24x18). Jagged 9.6H north reef crags, flower/bone meadow & southern channel Z[1,6]. */
const buildSirenReef = () => {
  const s = createBrickSink('siren')
  // 2-stud-thick jagged northern reef cliff X[2,26] Z[-11,-9] (5 courses = 6.0H) + 1-stud E/W/S enclosure
  s.wallX2(2, 26, -11, 0, 5, 'gray', 'tan')
  s.wallX1(2, 26, 6, 0, 4, 'lego-28', 'lego-72')
  s.wallZ1(2, -9, 6, 0, 4, 'lego-28', 'lego-72')
  s.wallZ1(25, -9, 6, 0, 4, 'lego-28', 'lego-72')
  // Jagged coastal crags 38317 seated 100% on the 2-stud north reef cliff (height 9.6H!)
  for (const x of [4, 12, 20]) {
    s.place('hogwarts-ldraw-38317', 'lego-72', x, 6.0, -11, 0)
  }

  // Northern meadow X[4,24] Z[-9,-2] (clear of Sirens at (13,-5) & (17,-5))
  s.plateRect(4, 24, -9, -1, 0, 'green')
  // Southern navigable channel Z[1,5] from dock X[3,6] to east end X[24]
  s.plateRect(3, 25, 1, 5, 0, 'blue')
  // Meadow flowers & scattered white bones along meadow edges
  for (const [x, z] of [[6, -8], [10, -8], [20, -8], [22, -4]] as const) {
    s.place('round-1x1-plate', 'pink', x, PLATE_H, z, 0)
    s.place('round-1x1-plate', 'white', x + 1, PLATE_H, z, 0)
  }
  return s.bricks
}

/** ⑧ 斯库拉与卡律布狄斯海峡: X[32,58] Z[-12,6] (26x18). 10.8H central sea-stack divider + serpent-crested Scylla cliff. */
const buildStrait = () => {
  const s = createBrickSink('strait')
  // 6-course (7.2H) north Scylla cliff wall + 5-course (6.0H) E/W/S perimeter
  s.wallX1(32, 58, -12, 0, 6, 'lego-72', 'lego-28')
  s.wallX1(32, 58, 5, 0, 5, 'lego-72', 'lego-28')
  s.wallZ1(32, -11, 5, 0, 5, 'lego-72', 'lego-28')
  s.wallZ1(57, -11, 5, 0, 5, 'lego-72', 'lego-28')

  // Six solid brick-built sea-serpent heads crowning Scylla's north cliff (strictly within Z[-12,-11], zero overhang!)
  for (const x of [41, 43, 45, 47, 49, 51]) {
    s.place('brick-1x1', 'black', x, 7.2, -12, 0)
    s.place('slope-cheese-1x1', 'green', x, 8.4, -12, 0)
  }

  // North & South channel water bases
  s.plateRect(33, 57, -11, -5, 0, 'blue')
  s.plateRect(33, 57, -1, 5, 0, 'blue')

  // Towering 2-stud-thick central strait divider wall X[38,54] Z[-4,-2] (6 courses = 7.2H) + crags (10.8H!)
  s.wallX2(38, 54, -4, 0, 6, 'gray', 'black')
  s.place('hogwarts-ldraw-38317', 'lego-72', 39, 7.2, -4, 0)
  s.place('hogwarts-ldraw-38317', 'lego-72', 45, 7.2, -4, 0)
  s.place('hogwarts-ldraw-38317', 'lego-72', 50, 7.2, -4, 0)

  // Charybdis whirlpool inverted dish along south edge of south channel (leaving Z[-1,2] navigable)
  s.place('dish-3x3', 'trans-blue', 44, PLATE_H, 2, 0)
  return s.bricks
}

/** ⑨ 太阳神岛: X[-58,-32] Z[14,36] (26x22). Sun sanctuary portico, full-bodied island trees, pasture & cattle corral. */
const buildThrinacia = (expanded: boolean) => {
  const s = createBrickSink('thrinacia')
  s.encloseBox1(-58, -32, 14, 36, 5, 'lego-28', 'tan')
  // Dock apron NW X[-56,-50] Z[15,21] + lush green pasture X[-52,-34] Z[22,34]
  s.plateRect(-56, -50, 15, 21, 0, 'tan')
  s.plateRect(-52, -34, 22, 34, 0, 'green')

  // At ground level five courses clear a standing hero under the lintel.
  const courses = expanded ? 5 : 4
  const lintelY = courses * BRICK_H
  for (const x of [-46, -40]) {
    for (let layer = 0; layer < courses; layer += 1) {
      s.place('brick-2x2', 'white', x, normalizeYStud(layer * BRICK_H), 16, 0)
    }
  }
  s.place('plate-2x8', 'yellow', -46, lintelY, 16)
  s.place('brick-2x4', 'tan', -44, lintelY + PLATE_H, 16)
  s.place('cone-2x2', 'yellow', -43, lintelY + PLATE_H + BRICK_H, 16)

  // Full-bodied olive trees in NE & SW corners (clear of all 4 cattle spawns)
  addOdysseyTree(s, -37, 15, 0, { trunkLayers: 3 })
  addOdysseyTree(s, -56, 31, 0, { trunkLayers: 3 })

  // Wooden cattle corral logs along east pasture edge
  s.place('hogwarts-ldraw-30136', 'lego-70', -35, PLATE_H, 24, 1)
  s.place('hogwarts-ldraw-30136', 'lego-70', -35, PLATE_H, 28, 1)
  s.place('hogwarts-ldraw-30136', 'lego-70', -35, PLATE_H, 32, 1)
  return s.bricks
}

/** ⑩ 卡吕普索岛: X[-26,-6] Z[16,34] (20x18). 10.8H east cave cliff, four springs, lush trees & SW raft shallows. */
const buildOgygia = () => {
  const s = createBrickSink('ogygia')
  // 2-stud-thick east cave cliff X[-8,-6] Z[16,34] (6 courses = 7.2H) + 1-stud N/S/W enclosure
  s.wallZ2(-8, 16, 34, 0, 6, 'gray', 'tan')
  s.wallX1(-26, -8, 16, 0, 4, 'lego-28', 'tan')
  s.wallX1(-26, -8, 33, 0, 4, 'lego-28', 'tan')
  s.wallZ1(-26, 17, 33, 0, 4, 'lego-28', 'tan')
  // Towering crags & mossy vine slopes atop east cave cliff (height 10.8H!)
  s.place('hogwarts-ldraw-38317', 'lego-72', -8, 7.2, 18, 1)
  s.place('hogwarts-ldraw-38317', 'lego-72', -8, 7.2, 26, 1)
  s.place('slope-2x2', 'green', -8, 7.2, 22, 3)

  // Shore & meadow floor (leaving raft pad X[-24,-20] Z[29,33] empty for ⑩a)
  s.plateRect(-25, -19, 17, 25, 0, 'tan')
  s.plateRect(-19, -9, 17, 29, 0, 'green')
  // Four clear springs (plate-1x1 trans-blue)
  for (const z of [18, 20, 22, 24]) {
    s.place('plate-1x1', 'trans-blue', -15, PLATE_H, z, 0)
  }
  // Full-bodied verdant trees along south meadow (clear of raft pad X[-24,-20] & Calypso (-10,22))
  addOdysseyTree(s, -19, 29, 0, { trunkLayers: 3 })
  addOdysseyTree(s, -13, 29, 0, { trunkLayers: 3 })
  return s.bricks
}

/** ⑩a 归乡木筏 (mechanism inside ⑩, initially hidden): X[-24,-20] Z[29,33] (4x4), solid brick mast & sail (zero floating). */
const buildOgygiaRaft = () => {
  const s = createBrickSink('raft')
  // Flat 4x4 raft deck (y = 0..0.4) + corner mast (keeps (-22,31) center standable!)
  s.place('plate-2x4', 'tan', OGYGIA_RAFT_DECK.minX, 0, OGYGIA_RAFT_DECK.minZ, 0)
  s.place('plate-2x4', 'tan', OGYGIA_RAFT_DECK.minX, 0, OGYGIA_RAFT_DECK.maxZ - 2, 0)
  s.place('hogwarts-ldraw-30136', 'lego-70', -24, PLATE_H, 29, 0)
  s.place('hogwarts-ldraw-30136', 'lego-70', -22, PLATE_H, 29, 0)
  for (let layer = 0; layer < 4; layer += 1) {
    s.place('brick-1x1', 'brown', -24, normalizeYStud(1.6 + layer * BRICK_H), 29, 0)
  }
  s.place('plate-1x2', 'white', -24, 6.4, 29, 0)
  return s.bricks
}

/** ⑪ 伊萨卡海岸: X[0,25] Z[13,43] (25x30). Harbor, Eumaeus's pitched-roof stone cottage, olive grove & east gate. */
const buildIthacaShore = (expanded: boolean) => {
  const s = createBrickSink('ithacashore')
  // Airtight 5-course (6.0H) N/S/W walls + East wall leaving 4-stud gate at X[24,25] Z[26,30]
  s.wallX1(0, 25, 13, 0, 5, 'lego-28', 'tan')
  if (expanded) {
    s.wallX1(0, 14, 42, 0, 5, 'lego-28', 'tan')
    s.wallX1(18, 25, 42, 0, 5, 'lego-28', 'tan')
    s.place('hogwarts-ldraw-92950', 'lego-19', 13, 6, 42)
    s.place('plate-1x4', 'white', 14, 0, 42)
  } else {
    s.wallX1(0, 25, 42, 0, 5, 'lego-28', 'tan')
  }
  s.wallZ1(0, 14, 42, 0, 5, 'lego-28', 'tan')
  s.wallZ1(24, 14, 26, 0, 5, 'lego-28', 'tan')
  s.wallZ1(24, 30, 42, 0, 5, 'lego-28', 'tan')

  // Harbor beach, road to palace gate, and Eumaeus's stead yard
  if (expanded) {
    // The old rectangular strips left exposed ground at the olive grove.
    // Pave up to the odd-width shore edges and around the existing cottage.
    const ground = new ArchitectureBuilder('od-landing')
    ground.plateFloor(1, 18, 14, 22, 0, 'tan')
    ground.plateFloor(18, 24, 14, 26, 0, 'green')
    ground.plateFloor(1, 10, 22, 26, 0, 'green')
    ground.plateFloor(10, 18, 22, 26, 0, 'white')
    ground.plateFloor(1, 9, 26, 30, 0, 'green')
    ground.plateFloor(9, 24, 26, 30, 0, 'tan')
    ground.plateFloor(1, 8, 30, 34, 0, 'green')
    ground.plateFloor(8, 24, 30, 42, 0, (x, z) => x === 8 && z === 36 ? 'tan' : 'green')
    ground.plateFloor(1, 2, 34, 40, 0, 'green')
    ground.plateFloor(3, 8, 35, 39, 0, 'tan')
    ground.plateFloor(1, 8, 40, 42, 0, 'green')
    s.bricks.push(...ground.bricks)
  } else {
    s.plateRect(1, 11, 14, 22, 0, 'tan')
    s.plateRect(9, 24, 26, 30, 0, 'tan')
    s.plateRect(8, 20, 32, 42, 0, 'green')
  }

  // The east entrance opens onto the paved yard. Five courses leave 5.6
  // studs above the expanded cottage's floor without moving any story marks.
  const courses = expanded ? 5 : 3
  const roofY = courses * BRICK_H
  const pitchY = roofY + PLATE_H
  s.wallX1(2, 8, 34, 0, courses, 'tan', 'gray')
  s.wallX1(2, 8, 39, 0, courses, 'tan', 'gray')
  s.wallZ1(2, 35, 39, 0, courses, 'tan', 'gray')
  const roofStart = s.bricks.length
  s.place('plate-4x6', 'brown', 2, roofY, 34)
  s.place('plate-2x6', 'brown', 2, roofY, 38)
  for (const x of [2, 4, 6]) {
    s.place('slope-2x2', 'brown', x, pitchY, 34)
    s.place('slope-2x2', 'brown', x, pitchY, 38, 2)
  }
  s.place('brick-2x4', 'brown', 3, pitchY, 36)
  s.place('slope-2x2', 'brown', 4, pitchY + BRICK_H, 36)
  const roofBrickIds = s.bricks.slice(roofStart).map(brick => brick.id)

  // Olive grove trees & swine pen log rail
  addOdysseyTree(s, 18, 15, expanded ? PLATE_H : 0, { trunkLayers: 3 })
  addOdysseyTree(s, 2, 24, expanded ? PLATE_H : 0, { trunkLayers: 3 })
  s.place('hogwarts-ldraw-30136', 'lego-70', 18, PLATE_H, 33, 0)
  if (!expanded) return s.bricks
  const wings = buildEumaeusWings()
  return { bricks: [...s.bricks, ...wings.bricks], roofBrickIds: [...roofBrickIds, ...wings.roofBrickIds] }
}

/** The west-facing megaron has a low terracotta gable, not a pagoda-style roof.
 * Each course recedes two studs. The solid 2×8 courses double as bearing
 * surfaces for the next pair of slopes and as the exposed triangular pediments. */
const buildIthacaHallRoof = (b: ArchitectureBuilder, beamY: number) => {
  const roof = { tag: 'roof' } as const
  for (const z of [15, 35]) {
    for (const x of [28, 36, 44]) b.place('brick-2x8', 'blue', x, beamY, z, 0, roof)
  }
  const deckY = beamY + BRICK_H
  b.spanningDeck(28, 52, 14, 38, deckY, 'white', roof)
  const eaveY = deckY + 2 * PLATE_H
  const tiers = 6
  for (let tier = 0; tier < tiers; tier += 1) {
    const y = eaveY + tier * BRICK_H
    const north = 14 + 2 * tier
    const south = 36 - 2 * tier
    for (let x = 28; x < 52; x += 4) {
      b.place('slope-2x4', 'red', x, y, north, slopeFacingRotation['-z'], roof)
      b.place('slope-2x4', 'red', x, y, south, slopeFacingRotation['+z'], roof)
    }
    for (let z = north + 2; z < south; z += 2) {
      // Symmetric blue-and-gold lozenge in the white gable at each end.
      const distance = Math.abs(z + 1 - 26) + 2 * Math.abs(tier - 2)
      const color = distance === 1 ? 'yellow' : distance === 3 ? 'blue' : 'white'
      for (const x of [28, 36, 44]) b.place('brick-2x8', color, x, y, z, 0, roof)
    }
  }
  // A single ridge ties both pitches together at their inward-facing studs.
  const ridgeY = eaveY + tiers * BRICK_H
  for (const x of [28, 36, 44]) b.place('plate-2x8', 'red', x, ridgeY, 25, 0, roof)
  for (let x = 28; x < 52; x += 2) {
    for (const z of [25, 26]) {
      b.place('tile-1x2', x === 28 || x === 50 ? 'lego-297' : 'lego-320', x, ridgeY + PLATE_H, z, 0, roof)
    }
  }
}

/** The chamber's four-stud arch opens directly onto Eurycleia's aisle.
 * The olive trunk is part of the bed frame, the telltale detail in chapter 14. */
const buildIthacaChamber = (b: ArchitectureBuilder) => {
  const wall = { thickness: 1, y0: PLATE_H, courses: 4, color: 'tan' } as const
  b.wallSegment({ ...wall, axis: 'x', fixed: 34, from: 51, to: 57 })
  b.wallSegment({
    ...wall, axis: 'z', fixed: 51, from: 35, to: 42,
    openings: [{ from: 36, to: 40, yStart: 0, yEnd: PLATE_H + wall.courses * BRICK_H }],
  })
  b.place('hogwarts-ldraw-92950', 'lego-19', 51, 5.2, 35, 1, { tag: 'wall' })
  b.place('plate-1x6', 'blue', 51, 6.4, 35, 1, { tag: 'wall' })

  const interior = { tag: 'interior' } as const
  for (const z of [40, 41]) {
    b.place('hogwarts-ldraw-30136', 'lego-70', 53, PLATE_H, z, 0, interior)
    b.place('hogwarts-ldraw-30136', 'lego-70', 55, PLATE_H, z, 0, interior)
    b.place('tile-1x2', 'lego-320', 53, 1.6, z, 0, interior)
  }
  b.place('tile-1x2', 'white', 55, 1.6, 40, 1, interior)
  for (const y of [1.6, 2.8]) b.place('brick-1x2', 'brown', 56, y, 40, 1, interior)
  b.place('plate-2x2', 'lego-28', 55, 4, 40, 0, interior)
  b.place('plate-1x2', 'lego-330', 56, 4.4, 39, 1, interior)
  b.place('plate-1x2', 'lego-330', 54, 4.4, 41, 0, interior)
}

/** Daylit gallery facing the fountain and the temple. Only the two existing
 * gate slots reach ground level; the paired windows sit above a solid dado. */
const buildIthacaGallery = (b: ArchitectureBuilder) => {
  const gallery = {
    thickness: 1, y0: 0, courses: 6,
    color: (_pos: number, layer: number): BrickColor =>
      layer === 0 ? 'gray' : layer === 4 ? 'blue' : layer === 5 ? 'white' : 'tan',
  } as const
  const windows = (positions: number[]) => positions.map(from => ({
    from, to: from + 2, yStart: 2 * BRICK_H, yEnd: 4 * BRICK_H, glazeColor: 'trans-cyan' as const,
  }))
  b.wallSegment({
    ...gallery, axis: 'x', fixed: 42, from: 26, to: 58,
    openings: [...windows([28, 33, 45, 50, 54]), { from: 38, to: 42, yStart: 0, yEnd: 6 * BRICK_H }],
  })
  b.wallSegment({
    ...gallery, axis: 'z', fixed: 57, from: 14, to: 42,
    openings: [...windows([16, 21, 31, 36]), { from: 25, to: 29, yStart: 0, yEnd: 6 * BRICK_H }],
  })
  for (const x of [28, 33, 45, 50, 54]) b.place('tile-1x2', 'lego-297', x, 7.2, 42)
  for (const z of [16, 21, 31, 36]) b.place('tile-1x2', 'lego-297', 57, 7.2, z, 1)
}

/** ⑫ 伊萨卡王宫: X[26,58] Z[13,43]. The original island wall and gate still seal the shore. */
const buildIthacaPalace = (expanded: boolean) => {
  const s = createBrickSink('palace')
  const b = new ArchitectureBuilder('od-megaron')
  // Airtight 6-course (7.2H) N/S/E walls + West wall leaving 4-stud palace gate at X[26,28] Z[26,30]
  s.wallX1(26, 58, 13, 0, 6, 'tan', 'lego-72')
  if (expanded) {
    // Four-stud public passages tie the new court and shrine to the old hall.
    buildIthacaGallery(b)
    s.place('hogwarts-ldraw-92950', 'lego-19', 37, 7.2, 42)
    s.place('hogwarts-ldraw-92950', 'lego-19', 57, 7.2, 24, 1)
    s.place('plate-1x4', 'white', 38, 0, 42)
    s.place('plate-1x4', 'white', 57, 0, 25, 1)
  } else {
    s.wallX1(26, 58, 42, 0, 6, 'tan', 'lego-72')
    s.wallZ1(57, 14, 42, 0, 6, 'tan', 'lego-72')
  }
  s.wallZ1(26, 14, 26, 0, 6, 'tan', 'lego-72')
  s.wallZ1(26, 30, 42, 0, 6, 'tan', 'lego-72')
  // Reinforced inner gatehouse jambs at X[27,28] supporting twin 6-stud bridged arches 92950 + twin 12.0H towers
  s.wallZ1(27, 22, 26, 0, 6, 'tan', 'lego-72')
  s.wallZ1(27, 30, 34, 0, 6, 'tan', 'lego-72')
  s.place('hogwarts-ldraw-92950', 'lego-19', 26, 7.2, 25, 1)
  s.place('hogwarts-ldraw-92950', 'lego-19', 27, 7.2, 25, 1)
  s.place('plate-2x6', 'tan', 26, 8.4, 25, 1)
  s.place('brick-2x4', 'tan', 26, 8.8, 26, 1)
  s.place('cone-2x2', 'yellow', 26, 10.0, 27, 0)
  for (const z of [23, 31]) {
    s.place('brick-2x2', 'tan', 26, 7.2, z, 0)
    s.place('brick-2x2', 'tan', 26, 8.4, z, 0)
    s.place('cone-2x2', 'red', 26, 9.6, z, 0)
  }

  // A continuous stone floor, including under the separately toggled contest
  // mechanism. The borders point from the gate to the western dais (0.8H).
  b.plateFloor(28, 57, 14, 24, 0, 'tan')
  b.plateFloor(28, 57, 24, 25, 0, 'blue')
  b.plateFloor(28, 57, 25, 29, 0, 'white')
  b.plateFloor(28, 57, 29, 30, 0, 'blue')
  b.plateFloor(28, 57, 30, 42, 0, 'tan')
  for (const x of [29, 31]) {
    for (const z of [24, 26]) {
      b.place('hogwarts-ldraw-3068b', 'lego-320', x, PLATE_H, z, 0, { tag: 'interior' })
    }
  }

  // The two colonnades frame the original suitors, leaving the nurse's passage
  // between x=44 and x=48 and Melanthius's position at (36,18) unobstructed.
  const courses = 7
  const capitalY = PLATE_H + courses * BRICK_H
  for (const z of [15, 35]) {
    for (const x of [30, 36, 42, 48]) {
      b.pillar({ x, z, y0: PLATE_H, courses, round: true, color: 'tan', baseColor: 'white', capitalColor: 'white' })
      b.place('plate-2x4', 'white', x - 1, capitalY, z, 0, { tag: 'pillar' })
    }
  }
  buildIthacaChamber(b)
  buildIthacaHallRoof(b, capitalY + PLATE_H)
  return { bricks: [...s.bricks, ...b.bricks], roofBrickIds: b.getRoofBrickIds() }
}

/** ⑫a 十二把斧射道 (mechanism inside ⑫, initially hidden): X[34,48] Z[26,28] (14x2), 100% integer-stud aligned! */
const buildAxeLine = () => {
  const s = createBrickSink('axes')
  // Full 14x2 timber mounting beam seated directly on Great Hall floor y = 0.4
  s.place('plate-2x8', 'brown', 34, PLATE_H, 26, 0)
  s.place('plate-2x6', 'brown', 42, PLATE_H, 26, 0)
  // 12 crisp integer-stud war axes aligned along X = 35..46, Z = 26
  for (let i = 0; i < 12; i += 1) {
    const x = 35 + i
    s.place('brick-1x1', 'brown', x, 0.8, 26, 0)
    s.place('slope-cheese-1x1', 'lego-71', x, 2.0, 26, 0)
  }
  return s.bricks
}

/** Harbor water markers and the 2-pillar airtight gate jambs linking Ithaca Shore (X=25) & Palace (X=26). */
const buildOdysseySeaMarkersAndGateJambs = (expanded: boolean, expandedTroy: boolean) => {
  const s = createBrickSink('sea')
  // Seal the 1-stud gap X[25,26] on north & south flanks of the Ithaca palace gate Z[26,30]
  for (let layer = 0; layer < 4; layer += 1) {
    const y = normalizeYStud(layer * BRICK_H)
    s.place('brick-1x1', 'tan', 25, y, 25, 0)
    s.place('brick-1x1', 'tan', 25, y, 30, 0)
  }
  // Sparse harbor water tiles outside island walls (strictly zero overlap with all 12 islands)
  const dockWaters: Array<[number, number]> = [
    [-58, expandedTroy ? -12 : -22], [-31, expanded ? -14 : -20], [4, -25], [30, -45], [-56, 7], [-26, 9],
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

export const buildOdysseyMapPlan = (
  locale: Locale = 'zh-CN', edition: OdysseyEdition = 'expanded', troy: OdysseyEdition = edition,
): BuildPlan => {
  const expanded = edition === 'expanded'
  const expandedTroy = troy === 'expanded'
  const zh = locale === 'zh-CN'

  const builders: Record<OdysseyStructureId, () => PlacedBrick[] | { bricks: PlacedBrick[]; roofBrickIds: string[] }> = {
    'struct-troy-shore': expandedTroy ? buildTroySlipway : buildTroyShore,
    'struct-cyclops-island': expanded ? buildCyclopsCove : buildCyclopsIsland,
    'struct-cyclops-boulder': buildCyclopsBoulder,
    'struct-aeolia': expanded ? buildAeoliaWindHall : buildAeolia,
    'struct-aeaea': expanded ? buildCircePalace : buildAeaea,
    'struct-black-ship': expanded ? () => rigOdysseyBlackShip(buildBlackShip()) : buildBlackShip,
    'struct-underworld-gate': expanded ? () => shapeOdysseyUnderworld(buildUnderworldGate()) : buildUnderworldGate,
    'struct-siren-reef': expanded ? () => erodeSirenReef(buildSirenReef()) : buildSirenReef,
    'struct-strait': expanded ? () => sculptOdysseyStrait(buildStrait()) : buildStrait,
    'struct-thrinacia': expanded ? () => frameHeliosPasture(buildThrinacia(true)) : () => buildThrinacia(false),
    'struct-ogygia': expanded ? () => carveOgygia(buildOgygia()) : buildOgygia,
    'struct-ogygia-raft': expanded ? () => launchOgygiaRaft(buildOgygiaRaft()) : buildOgygiaRaft,
    'struct-ithaca-shore': () => buildIthacaShore(expanded),
    'struct-ithaca-palace': () => buildIthacaPalace(expanded),
    ...ithacaDistrictBuilders,
    'struct-axe-line': buildAxeLine,
  }

  const allBricks: PlacedBrick[] = []
  const structures: BrickStructure[] = []
  const steps: BuildStep[] = []

  const troySpec = expandedTroy ? TROY_SLIPWAY : ODYSSEY_CLASSIC_STRUCTURE_SPECS.find(s => s.id === TROY_SLIPWAY.id)!
  for (const base of expanded ? ODYSSEY_STRUCTURE_SPECS : ODYSSEY_CLASSIC_STRUCTURE_SPECS) {
    const spec = base.id === TROY_SLIPWAY.id ? troySpec : base
    const built = builders[spec.id]()
    const pieceList = Array.isArray(built) ? built : built.bricks
    const brickIds = pieceList.map((brick) => brick.id)
    allBricks.push(...pieceList)
    structures.push({
      id: spec.id,
      name: zh ? spec.nameZh : spec.nameEn,
      description: zh ? spec.descriptionZh : spec.descriptionEn,
      brickIds,
      ...(!Array.isArray(built) && { roofBrickIds: built.roofBrickIds }),
    })
    steps.push({
      id: `step-${spec.id}`,
      title: zh ? `搭建${spec.nameZh}` : `Build ${spec.nameEn}`,
      description: zh ? spec.descriptionZh : spec.descriptionEn,
      brickIds,
    })
  }

  const seaBricks = buildOdysseySeaMarkersAndGateJambs(expanded, expandedTroy)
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
    prompt: (zh ? '奥德赛：归乡之路十二座群岛与伊萨卡王宫' : 'The Odyssey archipelago world map with 12 islands and the Palace of Ithaca')
      + (troy === edition ? '' : zh ? `。特洛伊海岸：${troySpec.descriptionZh}` : `. Shore of Troy: ${troySpec.descriptionEn}`),
    source: 'template-local',
    bricks: allBricks,
    steps,
    structures,
  }
}

// ---------------------------------------------------------------------------
// Stage 3: Cast (37 characters), initial state, and 5 node-graph storylines
// ---------------------------------------------------------------------------

export const ODYSSEY_CAMPAIGN_ID = 'od-odyssey'

export const ODYSSEY_ENTITY_IDS = {
  odysseus: 'od-odysseus',
  eurylochus: 'od-eurylochus',
  polites: 'od-polites',
  perimedes: 'od-perimedes',
  elpenor: 'od-elpenor',
  sailor1: 'od-sailor-1',
  sailor2: 'od-sailor-2',
  sailor3: 'od-sailor-3',
  sailor4: 'od-sailor-4',
  polyphemus: 'od-polyphemus',
  aeolus: 'od-aeolus',
  circe: 'od-circe',
  hermes: 'od-hermes',
  tiresias: 'od-tiresias',
  anticleia: 'od-anticleia',
  elpenorShade: 'od-elpenor-shade',
  siren1: 'od-siren-1',
  siren2: 'od-siren-2',
  scylla: 'od-scylla',
  cattle1: 'od-cattle-1',
  cattle2: 'od-cattle-2',
  cattle3: 'od-cattle-3',
  cattle4: 'od-cattle-4',
  calypso: 'od-calypso',
  athena: 'od-athena',
  eumaeus: 'od-eumaeus',
  philoetius: 'od-philoetius',
  telemachus: 'od-telemachus',
  eurycleia: 'od-eurycleia',
  penelope: 'od-penelope',
  antinous: 'od-antinous',
  eurymachus: 'od-eurymachus',
  amphinomus: 'od-amphinomus',
  ctesippus: 'od-ctesippus',
  agelaus: 'od-agelaus',
  leodes: 'od-leodes',
  melanthius: 'od-melanthius',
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
  if (!definition) throw new Error(`Unknown Odyssey entity definition: ${definitionId}`)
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

const buildOdysseyCast = (locale: Locale, meetsAtLandfall: boolean, edition: OdysseyEdition): WorldEntity[] => {
  const zh = locale === 'zh-CN'
  const E = ODYSSEY_ENTITY_IDS
  return [
    createCastEntity('wanderer-hero', {
      id: E.odysseus,
      name: zh ? '奥德修斯' : 'Odysseus',
      description: zh ? '足智多谋的伊萨卡之王，率领黑船历经十年海上险阻，只为重返故乡与妻儿团聚。' : 'Resourceful king of Ithaca sailing across perilous seas to reclaim his home and family.',
      factionId: 'blue',
      controller: 'player',
      x: -46, z: -32,
      essential: true,
      spark: {
        motive: zh ? '凭智谋与坚忍穿越诸岛险境，带船员回家并清算侵占王宫的求婚者' : 'Outwit monsters and storms to bring his crew home and reclaim Ithaca.',
        temperament: zh ? '机警多谋、忍辱负重，偶尔难抑胜者的骄傲' : 'Cunning, enduring, and occasionally tempted by pride.',
        voice: zh ? '沉着机敏、字句藏锋' : 'Measured, sharp-witted, and resolute.',
        initiative: 0.82,
      },
    }),
    createCastEntity('knight', {
      id: E.eurylochus,
      name: zh ? '欧律洛科斯' : 'Eurylochus',
      description: zh ? '船队副手与全体水手心声的代表，忠于同袍却常在危局中质疑统帅的冒险决定。' : 'Second-in-command and voice of the crew—loyal to his mates yet quick to question reckless risks.',
      factionId: 'blue',
      x: -44, z: -30,
      essential: true,
      spark: {
        motive: zh ? '让尽可能多的水手活着回到伊萨卡' : 'Bring as many sailors home alive as possible.',
        temperament: zh ? '谨慎务实、直率易动摇' : 'Cautious, outspoken, and burdened by the crew’s fear.',
        voice: zh ? '粗豪直白' : 'Blunt and weathered.',
        initiative: 0.68,
      },
    }),
    createCastEntity('pikeman', {
      id: E.polites,
      name: zh ? '波利忒斯' : 'Polites',
      description: zh ? '奥德修斯最信任的温厚挚友，在喀耳刻岛与斯库拉海峡间历经生死考验。' : 'Odysseus’s warmest friend among the crew, steady and trusting even on strange shores.',
      factionId: 'blue',
      x: -44, z: -34,
      spark: { motive: zh ? '鼓舞同伴熬过漫长归途' : 'Keep the crew’s spirits alive.', temperament: zh ? '温厚乐观' : 'Kind and hopeful.', voice: zh ? '温和诚挚' : 'Warm and earnest.', initiative: 0.58 },
    }),
    createCastEntity('archer', {
      id: E.perimedes,
      name: zh ? '佩里墨得斯' : 'Perimedes',
      description: zh ? '精于绳索与祭礼的老练水手，在冥府献祭与塞壬礁绑绳时寸步不离。' : 'Seasoned sailor who tends the Underworld offering and lashes Odysseus to the mast.',
      factionId: 'blue',
      x: -42, z: -32,
      spark: { motive: zh ? '严守船令助船队平安过险' : 'Follow orders faithfully through every strait.', temperament: zh ? '冷静可靠' : 'Steady and dependable.', voice: zh ? '简短有力' : 'Crisp and steady.', initiative: 0.55 },
    }),
    createCastEntity('pikeman', {
      id: E.elpenor,
      name: zh ? '埃尔佩诺尔' : 'Elpenor',
      description: edition === 'expanded'
        ? (zh ? '船队中最年轻的水手，贪杯嗜睡，抵达喀耳刻岛后常在宫殿东廊打盹。' : 'The youngest sailor of the fleet, prone to dozing after wine in Circe’s east gallery.')
        : (zh ? '船队中最年轻的水手，贪杯嗜睡，容易在喀耳刻宫殿屋顶误事。' : 'Youngest sailor of the fleet—eager yet prone to falling asleep on high roofs after wine.'),
      factionId: 'blue',
      x: -40, z: -30,
      spark: { motive: zh ? '平安跟着大伙回家' : 'Make it home with the rest of the crew.', temperament: zh ? '莽撞单纯' : 'Impulsive and naive.', voice: zh ? '青涩急促' : 'Youthful and hurried.', initiative: 0.45 },
    }),
    createCastEntity('pikeman', {
      id: E.sailor1,
      name: zh ? '伊萨卡水手·甲' : 'Ithacan Sailor I',
      description: zh ? '随奥德修斯转战特洛伊十年的伊萨卡长枪水手。' : 'Veteran Ithacan spearman bound for home after ten years at Troy.',
      factionId: 'blue',
      x: -40, z: -34,
      spark: { motive: zh ? '早日见到故乡海岸' : 'See Ithaca’s shores again.', temperament: zh ? '朴实坚韧' : 'Stalwart.', voice: zh ? '低沉' : 'Gruff.', initiative: 0.45 },
    }),
    createCastEntity('pikeman', {
      id: E.sailor2,
      name: zh ? '伊萨卡水手·乙' : 'Ithacan Sailor II',
      description: zh ? '划桨奋战的伊萨卡水手，忠心追随黑船出航。' : 'Loyal Ithacan oarsman aboard the black ship.',
      factionId: 'blue',
      x: -38, z: -32,
      spark: { motive: zh ? '紧跟首领返乡' : 'Follow the king home.', temperament: zh ? '忠厚' : 'Loyal.', voice: zh ? '朴素' : 'Plain.', initiative: 0.45 },
    }),
    createCastEntity('archer', {
      id: E.sailor3,
      name: zh ? '伊萨卡水手·丙' : 'Ithacan Sailor III',
      description: zh ? '负责甲板瞭望的伊萨卡弓手水手，对风神皮袋充满好奇。' : 'Lookout archer aboard the black ship, tempted by the mysterious bag of winds.',
      factionId: 'blue',
      x: -42, z: -36,
      spark: { motive: zh ? '望见伊萨卡炊烟' : 'Spot Ithaca on the horizon.', temperament: zh ? '急切好奇' : 'Eager and curious.', voice: zh ? '轻快' : 'Brisk.', initiative: 0.5 },
    }),
    createCastEntity('knight', {
      id: E.sailor4,
      name: zh ? '伊萨卡水手·丁' : 'Ithacan Sailor IV',
      description: zh ? '身披铜甲的伊萨卡盾手，勇于充当探岛先遣。' : 'Armored Ithacan deckhand who scouts strange islands.',
      factionId: 'blue',
      x: -38, z: -36,
      spark: { motive: zh ? '替同袍探明前路' : 'Scout ahead for his shipmates.', temperament: zh ? '勇毅' : 'Brave.', voice: zh ? '爽朗' : 'Hearty.', initiative: 0.52 },
    }),
    createCastEntity('cyclops', {
      id: E.polyphemus,
      name: zh ? '波吕斐摩斯' : 'Polyphemus',
      description: zh ? '海神波塞冬之子，盘踞东洞的独眼牧羊巨人，嗜食闯入洞穴的航海者。' : 'One-eyed son of Poseidon who herds sheep inside the boulder-sealed cavern.',
      factionId: 'neutral',
      x: -7, z: -32,
      spark: { motive: zh ? '看守羊群并严惩擅闯洞穴的渺小异客' : 'Guard his flock and crush trespassers.', temperament: zh ? '残暴傲慢、易中巧计' : 'Brutal, boastful, and gullible.', voice: zh ? '震耳轰鸣' : 'Thunderous roar.', initiative: 0.65 },
    }),
    createCastEntity('mage', {
      id: E.aeolus,
      name: zh ? '埃俄罗斯' : 'Aeolus',
      description: zh ? '掌管诸风的漂浮岛之王，慷慨款待奥德修斯并将逆风尽数封入牛皮风袋。' : 'Keeper of the winds who seals every adverse gale inside a leather bag for Odysseus.',
      factionId: 'neutral',
      // The six surviving sailors form a ring around the king on landing.
      // Greet him at the audience court before they can block his approach.
      ...(meetsAtLandfall ? { x: 10, z: -34.4 } : { x: 13, z: -34 }),
      essential: true,
      spark: { motive: zh ? '以顺风相助受神眷顾的英雄归乡' : 'Grant fair winds to a worthy voyager.', temperament: zh ? '豪爽威严' : 'Generous yet stern.', voice: zh ? '朗声如风' : 'Breezy and regal.', initiative: 0.55 },
    }),
    createCastEntity('mage', {
      id: E.circe,
      name: zh ? '喀耳刻' : 'Circe',
      description: zh ? '艾艾亚岛的魔药女巫，能将贪食客化作猪豚；若折服于魔草之力，便会倾囊指点前路。' : 'Enchantress of Aeaea who turns intruders into swine, yet becomes a wise guide once matched.',
      factionId: 'neutral',
      x: 50, z: -35,
      essential: true,
      spark: { motive: zh ? '试探来客心志，为真正配得上指引者指明冥府与塞壬之途' : 'Test newcomers and guide the worthy past Hades and the Sirens.', temperament: zh ? '神秘妩媚、敬重智勇' : 'Mysterious, sharp, and respectful of wit.', voice: zh ? '清越带笑' : 'Melodic and knowing.', initiative: 0.6 },
    }),
    createCastEntity('mage', {
      id: E.hermes,
      name: zh ? '赫耳墨斯' : 'Hermes',
      description: zh ? '众神使者，在橡树林赠予抵御魔药的草药 moly，后又奉宙斯旨意赴卡吕普索岛传谕。' : 'Messenger of Olympus who gifts the herb moly in Aeaea’s woods and bears Zeus’s decree to Ogygia.',
      factionId: 'neutral',
      x: 37, z: -27,
      essential: true,
      spark: { motive: zh ? '在关键节点传达天意并助机智的凡人脱困' : 'Deliver Olympus’s word and aid the quick-witted.', temperament: zh ? '轻盈诙谐' : 'Swift and playful.', voice: zh ? '明快狡黠' : 'Light and sly.', initiative: 0.62 },
    }),
    createCastEntity('shade', {
      id: E.tiresias,
      name: zh ? '提瑞西阿斯之魂' : 'Shade of Tiresias',
      description: zh ? '底比斯盲眼先知之魂，唯有他能预言太阳神岛与归乡之路的生死禁忌。' : 'Shade of the blind prophet of Thebes who warns against harming Helios’s cattle.',
      factionId: 'neutral',
      x: -15, z: -1,
      essential: true,
      spark: { motive: zh ? '将不可触犯太阳神牛群的预言如实告知来者' : 'Deliver the prophecy of Helios’s cattle and the road home.', temperament: zh ? '幽远肃穆' : 'Solemn and distant.', voice: zh ? '苍老回响' : 'Ancient whisper.', initiative: 0.4 },
    }),
    createCastEntity('shade', {
      id: E.anticleia,
      name: zh ? '安提克勒亚之魂' : 'Shade of Anticleia',
      description: zh ? '奥德修斯已故母亲的亡魂，思念远行之子，道出佩涅罗珀苦守伊萨卡的近况。' : 'Shade of Odysseus’s mother who reveals Penelope’s faithful wait on Ithaca.',
      factionId: 'neutral',
      x: -10, z: 3,
      spark: { motive: zh ? '向儿子诉说家中境况与母亲的牵挂' : 'Tell her son of Ithaca and her longing.', temperament: zh ? '温柔哀伤' : 'Tender and sorrowful.', voice: zh ? '轻柔叹息' : 'Soft sigh.', initiative: 0.35 },
    }),
    createCastEntity('shade', {
      id: E.elpenorShade,
      name: zh ? '埃尔佩诺尔之魂' : 'Shade of Elpenor',
      description: edition === 'expanded'
        ? (zh ? '在喀耳刻宫东廊附近跌落台阶的年轻水手之魂，恳请归返埋葬。' : 'Shade of young Elpenor who fell on the steps by Circe’s east gallery, pleading for burial.')
        : (zh ? '失足坠亡于喀耳刻宫顶的年轻水手之魂，恳请归返埋葬。' : 'Shade of young Elpenor who fell from Circe’s roof, pleading for burial.'),
      factionId: 'neutral',
      x: -19, z: 3,
      spark: { motive: zh ? '恳请同伴记得自己的亡故并立桨为碑' : 'Ask his shipmates not to leave him unburied.', temperament: zh ? '懊悔凄切' : 'Regretful and plaintive.', voice: zh ? '颤抖低语' : 'Trembling whisper.', initiative: 0.35 },
    }),
    createCastEntity('priest', {
      id: E.siren1,
      name: zh ? '塞壬歌者·甲' : 'Siren Singer I',
      description: zh ? '坐于花草白骨之间的神秘歌者，歌声许诺世间一切隐秘知识。' : 'Mysterious singer upon the flower-and-bone meadow whose song promises all knowledge.',
      factionId: 'neutral',
      x: 13, z: -5,
      spark: { motive: zh ? '以知晓万物的歌声留住驶过礁石的航船' : 'Lure passing ships with songs of hidden wisdom.', temperament: zh ? '空灵魅惑' : 'Haunting and serene.', voice: zh ? '婉转清吟' : 'Melodic chant.', initiative: 0.45 },
    }),
    createCastEntity('priest', {
      id: E.siren2,
      name: zh ? '塞壬歌者·乙' : 'Siren Singer II',
      description: zh ? '与同伴齐声清吟的塞壬歌者，令不塞蜂蜡的航海者忘却归乡。' : 'Second Siren harmonizing across the narrow reef channel.',
      factionId: 'neutral',
      x: 17, z: -5,
      spark: { motive: zh ? '和声咏唱特洛伊往事引诱船员靠岸' : 'Sing of Troy to draw sailors ashore.', temperament: zh ? '空灵魅惑' : 'Ethereal and alluring.', voice: zh ? '清越合鸣' : 'Harmonic voice.', initiative: 0.45 },
    }),
    createCastEntity('six-headed-monster', {
      id: E.scylla,
      name: zh ? '斯库拉' : 'Scylla',
      description: zh ? '蛰伏北峡岩洞的六首海妖，过境船只难逃减员之厄。' : 'Six-headed cliff horror haunting the northern channel of the strait.',
      factionId: 'neutral',
      x: 46, z: -8,
      spark: { motive: zh ? '自高崖探首掠夺北航道船员' : 'Snatch sailors passing beneath the northern cliff.', temperament: zh ? '凶戾贪噬' : 'Ravenous.', voice: zh ? '六首嘶鸣' : 'Sixfold hiss.', initiative: 0.5 },
    }),
    createCastEntity('sacred-cattle', {
      id: E.cattle1,
      name: zh ? '赫利俄斯神牛·一' : 'Sacred Cattle I',
      description: zh ? '太阳神赫利俄斯放牧的宽额弯角白牛，伤之必招宙斯雷霆。' : 'White broad-horned ox of Helios; harming it calls down Zeus’s thunderbolt.',
      factionId: 'neutral',
      x: -47, z: 26,
      spark: { motive: zh ? '在太阳神岛绿草间悠然吃草' : 'Graze peacefully in Thrinacia’s pasture.', temperament: zh ? '温顺' : 'Docile.', voice: zh ? '低哞' : 'Low moo.', initiative: 0.2 },
    }),
    createCastEntity('sacred-cattle', {
      id: E.cattle2,
      name: zh ? '赫利俄斯神牛·二' : 'Sacred Cattle II',
      description: zh ? '漫步于太阳神牧场中央的神圣白牛。' : 'Sacred white ox grazing in the heart of Thrinacia.',
      factionId: 'neutral',
      x: -44, z: 29,
      spark: { motive: zh ? '在牧场悠闲漫步' : 'Graze calmly.', temperament: zh ? '温顺' : 'Docile.', voice: zh ? '低哞' : 'Low moo.', initiative: 0.2 },
    }),
    createCastEntity('sacred-cattle', {
      id: E.cattle3,
      name: zh ? '赫利俄斯神牛·三' : 'Sacred Cattle III',
      description: zh ? '太阳神牧场东侧的弯角白牛。' : 'Sacred white ox near the eastern corral.',
      factionId: 'neutral',
      x: -41, z: 25,
      spark: { motive: zh ? '在阳光下休憩' : 'Rest in the sun.', temperament: zh ? '温顺' : 'Docile.', voice: zh ? '低哞' : 'Low moo.', initiative: 0.2 },
    }),
    createCastEntity('sacred-cattle', {
      id: E.cattle4,
      name: zh ? '赫利俄斯神牛·四' : 'Sacred Cattle IV',
      description: zh ? '太阳神牧场南侧的神圣白牛。' : 'Sacred white ox on the southern pasture.',
      factionId: 'neutral',
      x: -45, z: 32,
      spark: { motive: zh ? '静静食草' : 'Graze quietly.', temperament: zh ? '温顺' : 'Docile.', voice: zh ? '低哞' : 'Low moo.', initiative: 0.2 },
    }),
    createCastEntity('mage', {
      id: E.calypso,
      name: zh ? '卡吕普索' : 'Calypso',
      description: zh ? '居于奥吉吉亚仙洞的女神，愿赐奥德修斯不死与永恒青春，只求他长留岛中。' : 'Nymph of Ogygia who offers Odysseus immortality if he stays in her island cavern.',
      factionId: 'neutral',
      x: -10, z: 22,
      essential: true,
      spark: { motive: zh ? '以永生与安宁挽留漂泊疲惫的英雄' : 'Persuade Odysseus to stay with the gift of immortality.', temperament: zh ? '深情执着、幽怨温柔' : 'Devoted, wistful, and persistent.', voice: zh ? '柔婉绵长' : 'Gentle and lingering.', initiative: 0.52 },
    }),
    createCastEntity('mage', {
      id: E.athena,
      name: zh ? '雅典娜' : 'Athena',
      description: zh ? '庇护奥德修斯的智慧女神，助其乔装潜回伊萨卡，并在血战失控时降临止戈。' : 'Goddess of wisdom who disguises Odysseus on Ithaca and descends to enforce peace if needed.',
      factionId: 'blue',
      x: 7, z: 15,
      maxHealth: 400,
      essential: true,
      spark: { motive: zh ? '护持智勇双全的奥德修斯重掌伊萨卡并平息血仇' : 'Guide Odysseus to reclaim Ithaca and restore lasting peace.', temperament: zh ? '明澈威严、果断公正' : 'Clear-eyed, commanding, and just.', voice: zh ? '清朗庄严' : 'Crisp and commanding.', initiative: 0.7 },
    }),
    createCastEntity('pikeman', {
      id: E.eumaeus,
      name: zh ? '欧迈俄斯' : 'Eumaeus',
      description: zh ? '忠心耿耿的伊萨卡牧猪人，热情款待落魄乞丐，后随国王并肩冲入王宫清算求婚者。' : 'Faithful swineherd who welcomes the disguised beggar and fights beside his king.',
      factionId: 'neutral',
      x: 14, z: 37,
      essential: true,
      spark: { motive: zh ? '礼待远客、守望失踪多年的主人归来' : 'Honor guest-right and await his master’s return.', temperament: zh ? '忠厚热忱' : 'Hospitable and fiercely loyal.', voice: zh ? '朴实恳切' : 'Warm and rustic.', initiative: 0.55 },
    }),
    createCastEntity('knight', {
      id: E.philoetius,
      name: zh ? '菲洛提俄斯' : 'Philoetius',
      description: zh ? '忠于王室的牧牛人，开弓之日执兵随奥德修斯堵死王宫大门。' : 'Loyal cowherd who stands shoulder to shoulder with Odysseus in the Great Hall.',
      factionId: 'neutral',
      x: 17, z: 39,
      spark: { motive: zh ? '追随老王驱逐盘踞王宫的恶客' : 'Drive the insolent suitors from the palace.', temperament: zh ? '刚毅忠直' : 'Steadfast and brave.', voice: zh ? '厚重坦诚' : 'Solid and earnest.', initiative: 0.52 },
    }),
    createCastEntity('knight', {
      id: E.telemachus,
      name: zh ? '忒勒马科斯' : 'Telemachus',
      description: zh ? '奥德修斯已长成人的儿子，自寻父归来后在牧猪人庄院与生父相认，共谋清算。' : 'Odysseus’s grown son who reunites with his father at Eumaeus’s stead and leads the assault.',
      factionId: 'neutral',
      x: 12, z: 35,
      essential: true,
      spark: { motive: zh ? '协助父亲夺回王宫、护住母亲佩涅罗珀' : 'Stand beside his father to reclaim the hall and protect Penelope.', temperament: zh ? '锐意果敢、敬爱父母' : 'Determined, dutiful, and bold.', voice: zh ? '清亮坚决' : 'Clear and resolute.', initiative: 0.68 },
    }),
    createCastEntity('priest', {
      id: E.eurycleia,
      name: zh ? '欧律克勒亚' : 'Eurycleia',
      description: zh ? '抚养奥德修斯长大的忠心老奶妈，凭腿上猎野猪留下的旧疤一眼认出归来的国王。' : 'Devoted old nurse who recognizes Odysseus by his boar-hunt scar and keeps his secret.',
      factionId: 'neutral',
      x: 46, z: 36,
      essential: true,
      spark: { motive: zh ? '替归来的主人严守身份秘密、照料王后' : 'Keep the returned king’s secret and watch over the household.', temperament: zh ? '敏锐慈爱、守口如瓶' : 'Sharp-eyed, loving, and discreet.', voice: zh ? '慈祥低声' : 'Gentle and hushed.', initiative: 0.45 },
    }),
    createCastEntity('priest', {
      id: E.penelope,
      name: zh ? '佩涅罗珀' : 'Penelope',
      description: zh ? '贞慧沉静的伊萨卡王后，借十二把斧的开弓比赛拖延求婚者，并以橄榄树婚床验明夫君真身。' : 'Wise queen of Ithaca who devises the bow contest and tests her husband with the olive-tree bed.',
      factionId: 'neutral',
      x: 54, z: 38,
      essential: true,
      spark: { motive: zh ? '守住伊萨卡王室尊严，确认眼前人确是真正的奥德修斯' : 'Protect Ithaca’s honor and verify her husband beyond all doubt.', temperament: zh ? '沉静睿智、不轻信人言' : 'Composed, shrewd, and steadfast.', voice: zh ? '温润端庄' : 'Graceful and measured.', initiative: 0.55 },
    }),
    createCastEntity('knight', {
      id: E.antinous,
      name: zh ? '安提诺俄斯' : 'Antinous',
      description: zh ? '盘踞伊萨卡王宫的求婚者首领，骄横傲慢，欺辱乔装而来的老乞丐。' : 'Arrogant ringleader of the suitors occupying Ithaca’s Great Hall.',
      factionId: 'neutral',
      x: 38, z: 21,
      spark: { motive: zh ? '逼迫佩涅罗珀改嫁并夺取伊萨卡王位' : 'Force Penelope to wed and seize Ithaca’s throne.', temperament: zh ? '傲慢嚣张' : 'Insolent and ruthless.', voice: zh ? '尖刻嘲弄' : 'Sneering.', initiative: 0.65 },
    }),
    createCastEntity('knight', {
      id: E.eurymachus,
      name: zh ? '欧律马科斯' : 'Eurymachus',
      description: zh ? '花言巧语的求婚者二号人物，野心与安提诺俄斯不相上下。' : 'Smooth-talking second leader among the suitors.',
      factionId: 'neutral',
      x: 42, z: 21,
      spark: { motive: zh ? '借联姻攫取财富与权势' : 'Claim Penelope’s hand and the kingdom.', temperament: zh ? '油滑贪婪' : 'Slick and greedy.', voice: zh ? '虚伪客套' : 'Oily.', initiative: 0.6 },
    }),
    createCastEntity('pikeman', {
      id: E.amphinomus,
      name: zh ? '安菲诺摩斯' : 'Amphinomus',
      description: zh ? '求婚者中尚存几分礼数却终究未能抽身离去的长枪贵族。' : 'More courteous suitor who nevertheless fails to leave the doomed hall.',
      factionId: 'neutral',
      x: 46, z: 21,
      spark: { motive: zh ? '留在王宫等待弓赛结果' : 'Stay for the bow contest.', temperament: zh ? '犹豫' : 'Hesitant.', voice: zh ? '温和' : 'Polite.', initiative: 0.5 },
    }),
    createCastEntity('pikeman', {
      id: E.ctesippus,
      name: zh ? '克特西波斯' : 'Ctesippus',
      description: zh ? '挥霍无度、好勇斗狠的求婚者。' : 'Boisterous suitor who mocks the disguised beggar.',
      factionId: 'neutral',
      x: 38, z: 31,
      spark: { motive: zh ? '在正厅大吃大喝并压服旁人' : 'Feast freely in the Great Hall.', temperament: zh ? '粗暴' : 'Rowdy.', voice: zh ? '大嗓门' : 'Loud.', initiative: 0.55 },
    }),
    createCastEntity('archer', {
      id: E.agelaus,
      name: zh ? '阿革拉俄斯' : 'Agelaus',
      description: zh ? '在正厅后排组织求婚者反扑的弓箭手。' : 'Suitor who rallies the others from the back of the hall.',
      factionId: 'neutral',
      x: 42, z: 31,
      spark: { motive: zh ? '率众反击突袭正厅的复仇者' : 'Rally the suitors in battle.', temperament: zh ? '狡猾好战' : 'Combative.', voice: zh ? '急喝' : 'Sharp.', initiative: 0.58 },
    }),
    createCastEntity('mage', {
      id: E.leodes,
      name: zh ? '勒伊俄得斯' : 'Leodes',
      description: zh ? '替求婚者占卜献祭的祭司，隐约预感到大祸临头。' : 'Diviner among the suitors who senses impending doom.',
      factionId: 'neutral',
      x: 46, z: 31,
      spark: { motive: zh ? '在乱局中自保求生' : 'Survive the coming reckoning.', temperament: zh ? '焦虑多疑' : 'Anxious.', voice: zh ? '颤声' : 'Nervous.', initiative: 0.48 },
    }),
    createCastEntity('archer', {
      id: E.melanthius,
      name: zh ? '墨兰提俄斯' : 'Melanthius',
      description: zh ? '背叛王室、暗中为求婚者盗送兵器的牧羊人。' : 'Treacherous goatherd who smuggles weapons to the suitors.',
      factionId: 'neutral',
      x: 36, z: 18,
      spark: { motive: zh ? '巴结求婚者并替他们送去刀枪' : 'Curry favor with the suitors and arm them.', temperament: zh ? '卑劣势利' : 'Spiteful and craven.', voice: zh ? '尖酸' : 'Snide.', initiative: 0.55 },
    }),
  ]
}

const odysseyCrew = (E: typeof ODYSSEY_ENTITY_IDS) => [
  E.eurylochus, E.polites, E.perimedes, E.elpenor,
  E.sailor1, E.sailor2, E.sailor3, E.sailor4,
] as const

const buildOdysseyStorylines = (locale: Locale, edition: OdysseyEdition, railIds: string[]): WorldScenarioRuntime[] => {
  const zh = locale === 'zh-CN'
  const E = ODYSSEY_ENTITY_IDS
  const partyName = zh ? '伊萨卡船队' : 'Ithaca Fleet'
  // The expanded palace has two real floors. Elpenor waits at (54, -31)
  // below the terrace; sending the player upstairs wastes the rescue window.
  const eastGallery = edition === 'expanded'
  const sleepSpot = eastGallery ? '东廊' : '屋顶'
  const sirenDeck = edition === 'expanded'

  const allCrewIds = odysseyCrew(E)
  const potentialSurvivorIds = [E.eurylochus, E.perimedes, E.elpenor, E.sailor4, E.polites] as const
  const cattleIds = [E.cattle1, E.cattle2, E.cattle3, E.cattle4]
  const suitorAndTraitorIds = [E.antinous, E.eurymachus, E.amphinomus, E.ctesippus, E.agelaus, E.leodes, E.melanthius]

  const grantOdClue = (
    id: string,
    textZh: string,
    textEn: string,
    tags: string[],
    kind: 'fact' | 'secret' = 'fact',
  ): WorldScenarioAction => ({
    type: 'grant-clue',
    entityId: E.odysseus,
    clue: { id, text: zh ? textZh : textEn, kind, confidence: 1, tags },
  })
  const revokeOdClue = (clueId: string): WorldScenarioAction => ({
    type: 'revoke-clue',
    entityId: E.odysseus,
    clueId,
  })
  const trustDelta = (delta: number, reasonZh: string, reasonEn: string): WorldScenarioAction => ({
    type: 'adjust-relationship',
    fromId: E.eurylochus,
    toId: E.odysseus,
    trustDelta: delta,
    reason: zh ? reasonZh : reasonEn,
  })
  // These cuts compress hours of sailing or a magical change of state. Never
  // interpolate a character through unrelated islands. Troy's voyage uses the
  // actual ship instead. Keep formation adjustments unanimated and unfocused.
  const cut = (
    durationSeconds: number,
    departureEffects: WorldTeleportAnimation['departureEffects'],
    arrivalEffects: WorldTeleportAnimation['arrivalEffects'],
  ): WorldTeleportAnimation => ({
    path: 'instant', easing: 'ease-in-out', durationSeconds, departureEffects, travelEffects: [], arrivalEffects,
  })
  const ogygiaLandfall = cut(2.4, ['lightning', 'fade'], ['mist', 'fade'])
  const hermesDescent = cut(1.2, ['fade'], ['spark', 'mist', 'fade'])
  const teleportPoint = (
    entityId: string,
    x: number,
    z: number,
    options: { delaySeconds?: number; includeParty?: boolean; suppressAreaEvents?: boolean; focusCamera?: boolean; animation?: WorldTeleportAnimation } = {},
  ): WorldScenarioAction => ({
    type: 'teleport',
    entityId,
    target: { kind: 'waypoint', id: `point:${x},0,${z}` },
    ...options,
  })
  // The player chose to progress the chapter; frame its new destination once.
  // Other teleports are staging only and must not take over the camera.
  const arriveAt = (
    x: number, z: number,
    options: { includeParty?: boolean; suppressAreaEvents?: boolean; animation?: WorldTeleportAnimation } = {},
  ) =>
    teleportPoint(E.odysseus, x, z, {
      animation: cut(1.6, ['fade'], ['mist', 'fade']),
      ...options,
      ...(edition === 'expanded' ? { focusCamera: true } : {}),
    })
  const teleportEntity = (
    entityId: string,
    targetId: string,
    options: { delaySeconds?: number; suppressAreaEvents?: boolean; animation?: WorldTeleportAnimation } = {},
  ): WorldScenarioAction => ({
    type: 'teleport',
    entityId,
    target: { kind: 'entity', id: targetId },
    ...options,
  })

  // -------------------------------------------------------------------------
  // 1. Main storyline: od-main-nostos (14 milestones: od-m1 .. od-m14, 5 endings)
  // -------------------------------------------------------------------------
  const buildMainGraph = () => {
    const g = scenarioGraph()

    const m1 = g.wait('od-m1', {
      depart: { label: zh ? '特洛伊整军出航' : 'Embark from Troy', value: talkTo(E.odysseus, E.eurylochus) },
    }, {
      title: zh ? '特洛伊海岸·整军出航' : 'Troy Shore · Set Sail',
      description: zh ? '与副手欧律洛科斯交谈，集结八名水手登船出航。' : 'Speak with Eurylochus to muster all eight crewmen and set sail.',
    })

    // Chapter-cut staging only. Preserve the stock landing for absent,
    // offstage or incapacitated characters. Order the markers deterministically
    // because each placement sees the occupied spaces left by the previous one.
    const lineUpLandingCrew = (
      landing: string, prefix: string, crew: ReadonlyArray<readonly [string, number, number, WorldScenarioCondition?]>, next: string,
    ) => {
      let tail = next
      if (edition === 'expanded') {
        for (let index = crew.length - 1; index >= 0; index--) {
          const [entityId, x, z, extra] = crew[index]
          const checks: WorldScenarioCondition[] = [
            { type: 'party-member', leaderId: E.odysseus, entityId, status: 'active' },
            { type: 'entity-alive', entityId, alive: true },
            { type: 'visibility', target: { kind: 'entity', id: entityId }, visible: true },
            { type: 'entity-downed', entityId, downed: false },
          ]
          if (extra) checks.push(extra)
          const check = g.check(`${prefix}-check-${index + 1}`, { ready: checks })
          g.chain(g.port(check, 'ready'), g.act(`${prefix}-${index + 1}`, teleportPoint(entityId, x, z, { suppressAreaEvents: true })), tail)
          g.link(g.port(check, 'else'), tail)
          tail = check
        }
      }
      g.link(landing, tail)
    }

    const m2 = g.wait('od-m2', {
      fallenLow: {
        label: zh ? '洞中濒死' : 'Fallen in the cave',
        value: healthBelow(E.odysseus, 0.25, { alternatives: [downed(E.odysseus)] }),
      },
      killedCyclops: {
        label: zh ? '力杀独眼巨人' : 'Slay Polyphemus',
        value: defeated(E.polyphemus),
      },
      blind: {
        label: zh ? '献酒行「无人」之计' : 'Offer wine & “Nobody” ruse',
        value: talkTo(E.odysseus, E.polyphemus, {
          conditions: { mode: 'all', conditions: [hasClue(E.odysseus, 'od-clue-maron-wine')] },
        }),
      },
    }, {
      title: zh ? '「无人」之计' : 'The “Nobody” Stratagem',
      description: zh ? '向独眼巨人波吕斐摩斯献上马戎烈酒施展「无人」之计，切忌将其杀害或力竭倒地。' : 'Offer Maron’s wine to Polyphemus and blind him without killing him—if he dies, none can roll the boulder.',
    })

    const m3 = g.wait('od-m3', {
      windbag: { label: zh ? '拜见风神埃俄罗斯' : 'Meet Aeolus', value: talkTo(E.odysseus, E.aeolus) },
    }, {
      title: zh ? '风神的皮袋' : 'Bag of the Winds',
      description: zh ? '在风神大厅拜见埃俄罗斯，接过封住逆风的牛皮风袋。' : 'Speak with Aeolus in his bronze-walled hall to receive the bag of winds.',
    })

    const m4 = g.wait('od-m4', {
      opened: {
        label: zh ? '船员偷开风袋' : 'Crew opens the bag',
        value: {
          eventType: 'stage-timer',
          delaySeconds: 40,
          conditions: { mode: 'all', negate: true, conditions: [hasClue(E.odysseus, 'od-clue-bag-watch')] },
        },
      },
      kept: {
        label: zh ? '守住风袋顺风启航' : 'Guard the bag & sail on',
        value: {
          eventType: 'stage-timer',
          delaySeconds: 40,
          alternatives: [talkTo(E.odysseus, E.eurylochus, {
            conditions: { mode: 'all', conditions: [hasClue(E.odysseus, 'od-clue-bag-watch')] },
          })],
        },
      },
    }, {
      title: zh ? '望见故乡' : 'Smoke of Ithaca',
      description: zh ? '在黑船甲板上尽快与欧律洛科斯安排轮班看守风袋，否则四十秒后水手将偷开皮袋。' : 'Arrange a watch over the wind-bag with Eurylochus on deck before curiosity undoes the crew.',
    })

    const m5 = g.wait('od-m5', {
      circe: {
        label: zh ? '携魔草进见喀耳刻' : 'Confront Circe with moly',
        value: talkTo(E.odysseus, E.circe, {
          conditions: { mode: 'all', conditions: [hasClue(E.odysseus, 'od-clue-moly')] },
        }),
      },
    }, {
      title: zh ? '喀耳刻的宫殿' : 'Palace of Circe',
      description: zh ? '先步入橡树林向赫耳墨斯求得魔草 moly，再前往宫殿降服女巫喀耳刻解救船员。' : 'Enter the oak woods to receive moly from Hermes, then confront Circe in her palace.',
    })

    const m6 = g.wait('od-m6', {
      elpenorDead: {
        label: zh ? '冥府祭坑问卜' : 'Consult Tiresias at the pit',
        value: enters(E.odysseus, 'od-area-underworld-pit', {
          conditions: { mode: 'all', negate: true, conditions: [hasClue(E.odysseus, 'od-clue-elpenor-safe')] },
        }),
      },
      default: {
        label: zh ? '冥府祭坑问卜' : 'Consult Tiresias at the pit',
        value: enters(E.odysseus, 'od-area-underworld-pit'),
      },
    }, {
      title: zh ? '冥府问卜' : 'Oracle of the Underworld',
      description: zh ? '走入中央祭坑，向盲眼先知提瑞西阿斯之魂请教归乡预言。' : 'Step into the ritual pit to hear the prophecy of Tiresias.',
    })

    const m7 = g.wait('od-m7', {
      bound: {
        label: zh ? '绑缚桅杆聆听塞壬' : 'Hear the Sirens bound',
        value: enters(E.odysseus, 'od-area-siren-song', {
          conditions: { mode: 'all', conditions: [hasClue(E.odysseus, 'od-clue-bound-mast'), hasClue(E.odysseus, 'od-clue-beeswax')] },
        }),
      },
      wax: {
        label: zh ? '全员塞蜡驶过塞壬礁' : 'Sail past with beeswax',
        value: enters(E.odysseus, 'od-area-siren-song', {
          conditions: { mode: 'all', conditions: [hasClue(E.odysseus, 'od-clue-beeswax')] },
        }),
      },
      default: {
        label: zh ? '强闯塞壬海域' : 'Brave the Siren waters',
        value: enters(E.odysseus, 'od-area-siren-song'),
      },
    }, {
      title: zh ? '塞壬之歌' : 'Song of the Sirens',
      description: sirenDeck
        ? (zh ? '从码头登上黑船，沿木甲板走到卷帆桅杆旁。想亲耳听歌的话，先在码头告诉欧律洛科斯到桅杆后再绑。' : 'Board the Black Ship and walk the planks to the furled mast. To hear the song, arrange with Eurylochus at the dock to bind you once you reach it.')
        : (zh ? '可在码头让欧律洛科斯将你绑在桅杆上，再沿南侧航道驶入塞壬歌声范围。' : 'Optionally have Eurylochus lash you to the mast at the dock before entering the Siren song.'),
    })

    const m8 = g.wait('od-m8', {
      charybdis: {
        label: zh ? '南航道·卡律布狄斯漩涡' : 'South channel · Charybdis',
        value: enters(E.odysseus, 'od-area-strait-charybdis'),
      },
      scyllaWrath: {
        label: zh ? '北航道·斯库拉绝壁' : 'North channel · Scylla',
        value: enters(E.odysseus, 'od-area-strait-scylla', {
          conditions: { mode: 'all', conditions: [hasClue(E.odysseus, 'od-clue-poseidon-wrath')] },
        }),
      },
      default: {
        label: zh ? '北航道·斯库拉绝壁' : 'North channel · Scylla',
        value: enters(E.odysseus, 'od-area-strait-scylla'),
      },
    }, {
      title: zh ? '斯库拉与卡律布狄斯' : 'Scylla & Charybdis',
      description: zh ? '在海峡西口抉择航线：贴北航道承受斯库拉掠夺，或冒险南航道面对卡律布狄斯漩涡。' : 'Choose the northern cliff beneath Scylla or the southern whirlpool of Charybdis.',
    })

    const m9 = g.wait('od-m9', {
      slaughter: {
        label: zh ? '神牛遇害·天怒沉船' : 'Sacred cattle slain',
        value: {
          eventType: 'defeated',
          conditions: { mode: 'all', conditions: [{ type: 'alive-count', entityIds: cattleIds, comparison: 'lte', value: 3 }] },
        },
      },
      starve: {
        label: zh ? '饥饿违誓·船员宰牛' : 'Starving crew breaks oath',
        value: {
          eventType: 'stage-timer',
          delaySeconds: 150,
          conditions: { mode: 'all', negate: true, conditions: [hasClue(E.odysseus, 'od-clue-cattle-oath')] },
        },
      },
      oathSail: {
        label: zh ? '守誓回船直航伊萨卡' : 'Keep the oath & sail for Ithaca',
        value: enters(E.odysseus, 'od-area-thrinacia-dock', {
          conditions: { mode: 'all', conditions: [hasClue(E.odysseus, 'od-clue-cattle-oath')] },
        }),
      },
    }, {
      title: zh ? '太阳神的牛群' : 'Cattle of Helios',
      description: zh ? '前往牧场劝服欧律洛科斯立誓不碰神牛后返回码头启航；若神牛遇害或久困违誓，船队将遭宙斯雷击沉没。' : 'Persuade Eurylochus in the pasture to swear off the sacred cattle and return to the dock, lest Zeus wreck the ship.',
    })

    const m10 = g.wait('od-m10', {
      stay: {
        label: zh ? '走入岩洞·长留仙岛' : 'Stay in Calypso’s cave',
        value: enters(E.odysseus, 'od-area-ogygia-cave', {
          conditions: { mode: 'all', conditions: [hasClue(E.odysseus, 'od-clue-calypso-offer')] },
        }),
      },
      raft: {
        label: zh ? '走上木筏中央启程归乡' : 'Step onto the raft deck to sail home',
        value: enters(E.odysseus, 'od-area-ogygia-raft', {
          conditions: {
            mode: 'all',
            conditions: [
              hasClue(E.odysseus, 'od-clue-hermes-decree'),
              { type: 'visibility', target: { kind: 'structure', id: 'struct-ogygia-raft' }, visible: true },
            ],
          },
        }),
      },
    }, {
      title: zh ? '卡吕普索的岛' : 'Island of Calypso',
      description: zh ? '听闻赫耳墨斯传旨后，可走到西南浅滩的木筏中央启程归乡，或步入岩洞接受不死许诺长留此地。' : 'After Hermes delivers Zeus’s decree, step onto the raft deck in the southwest shallows to sail home—or enter the cave to accept immortality.',
    })

    const m11 = g.wait('od-m11', {
      arrive: { label: zh ? '踏上伊萨卡故土' : 'Land on Ithaca', value: enters(E.odysseus, 'od-area-ithaca-shore') },
    }, {
      title: zh ? '乔装归乡' : 'Return in Disguise',
      description: zh ? '抵达伊萨卡福耳库斯港，雅典娜将降临助你乔装成老乞丐潜入故国。' : 'Arrive on Ithaca’s shore where Athena disguises you as an old beggar.',
    })

    const m12 = g.wait('od-m12', {
      bow: {
        label: zh ? '登台拉弓穿十二斧' : 'String the bow & shoot through twelve axes',
        value: enters(E.odysseus, 'od-area-bow-dais', {
          conditions: {
            mode: 'all',
            conditions: [
              hasClue(E.odysseus, 'od-clue-bow-contest'),
              { type: 'definition', entityId: E.odysseus, definitionId: 'wanderer-beggar' },
            ],
          },
        }),
      },
    }, {
      title: zh ? '开弓比赛' : 'Contest of the Bow',
      description: zh ? '在牧猪人庄院与儿子相认并觐见佩涅罗珀开启弓赛后，以乞丐之身走上正厅弓台亮出真身。' : 'After reuniting with Telemachus and hearing Penelope announce the bow contest, step onto the bow dais as the beggar.',
    })

    const m13 = g.wait('od-m13', {
      athenaPeace: {
        label: zh ? '危急时刻·雅典娜止戈' : 'Athena enforces peace',
        value: healthBelow(E.odysseus, 0.3, {
          alternatives: [
            downed(E.odysseus),
            {
              eventType: 'damage',
              targetId: E.odysseus,
              conditions: { mode: 'all', conditions: [{ type: 'health-ratio', entityId: E.odysseus, comparison: 'lte', value: 0.3 }] },
            },
          ],
        }),
      },
      crewRevenge: {
        label: zh ? '率船员全歼求婚者' : 'Reclaim the hall with crew',
        value: {
          eventType: 'defeated',
          conditions: {
            mode: 'all',
            conditions: [
              { type: 'alive-count', entityIds: suitorAndTraitorIds, comparison: 'lte', value: 0 },
              hasClue(E.odysseus, 'od-clue-crew-home'),
            ],
          },
        },
      },
      aloneRevenge: {
        label: zh ? '全歼盘踞正厅的求婚者' : 'Defeat all suitors in the hall',
        value: {
          eventType: 'defeated',
          conditions: {
            mode: 'all',
            conditions: [{ type: 'alive-count', entityIds: suitorAndTraitorIds, comparison: 'lte', value: 0 }],
          },
        },
      },
    }, {
      title: zh ? '清算求婚者' : 'Reckoning in the Great Hall',
      description: zh ? '在正厅击败全部六名求婚者与叛徒墨兰提俄斯；若血量跌破 30%，雅典娜将降临止戈。' : 'Defeat all six suitors and Melanthius in the Great Hall; if you fall below 30% health, Athena intervenes.',
    })

    const m14 = g.wait('od-m14', {
      reunite: { label: zh ? '与佩涅罗珀婚床相认' : 'Reunite with Penelope', value: talkTo(E.odysseus, E.penelope) },
    }, {
      title: zh ? '婚床相认' : 'Test of the Olive-Tree Bed',
      description: zh ? '前往寝宫与佩涅罗珀交谈，道出活橄榄树婚床的秘密完成归乡。' : 'Speak with Penelope in her chamber and reveal the secret of the living olive-tree bed.',
    })

    // The wider cave lets the giant wander out of reach before landfall.
    // Stage him first so party placement respects his body. A dialogue lock
    // clears NPC orders; resume guard until the real wine interaction.
    const guardHearth = (): WorldScenarioAction => ({
      type: 'issue-command',
      entityId: E.polyphemus,
      command: { type: 'guard', target: { kind: 'waypoint', id: 'point:-7,0.4,-32' } },
    })

    // Wake immediately, but release only when the simulation reports a
    // physical berth. The second gate also waits for the last sailor to
    // cross the threshold: the moving boulder must never bisect the party.
    const sailFromTroy = () => {
      if (!railIds.length) return [
        g.delay('od-m1-sail-d', 6),
        ...(edition === 'expanded' ? [g.act('od-m1-hearth', teleportPoint(E.polyphemus, -7, -32, { suppressAreaEvents: true }))] : []),
        g.act('od-m1-tp', arriveAt(-8, -32, { includeParty: true })),
      ]
      const docked = { type: 'voyage-docked', entityId: E.odysseus } as const
      const rails = (visible: boolean) => railIds.map((id, index) => g.act(
        `od-m1-${visible ? 'close' : 'open'}-rail-${index + 1}`,
        { type: 'set-visibility', visible, target: { kind: 'brick', id } },
        { title: visible ? (zh ? '合上栈桥护栏' : 'Close quay rail') : (zh ? '移开栈桥护栏' : 'Open quay rail') },
      ))
      return [
        g.act('od-m1-board', { type: 'start-voyage', entityId: E.odysseus }, { title: zh ? '整队登船' : 'All aboard' }),
        g.wait('od-m1-dock', {
          out: { ...afterSeconds(0), readyWhen: { mode: 'all', conditions: [docked] } },
        }, {
          title: zh ? '乘黑船前往独眼巨人岛' : 'Sail for the Cyclops’s island',
          description: zh ? '等八名水手和奥德修斯登船，一起驶向南崖栈桥。' : 'Odysseus and all eight sailors must board before the galley leaves for the south quay.',
        }),
        g.act('od-m1-hearth', teleportPoint(E.polyphemus, -7, -32, { suppressAreaEvents: true })),
        // Hold the hearth while the sailors disembark. Otherwise a social
        // visit can take the giant outside before the gate closes behind them.
        g.act('od-m1-keep-hearth', guardHearth()),
        ...rails(false),
        g.act('od-m1-unseal', hide({ kind: 'structure', id: 'struct-cyclops-boulder' })),
        g.act('od-m1-land', { type: 'start-voyage', entityId: E.odysseus, landing: true }, { title: zh ? '全员下船' : 'Go ashore' }),
        g.wait('od-m1-ashore', {
          out: {
            ...afterSeconds(0),
            readyWhen: { mode: 'all', conditions: [
              docked,
              ...[E.odysseus, ...allCrewIds].map(entityId => ({ type: 'in-area' as const, entityId, areaId: 'od-area-cyclops-cave' })),
            ] },
          },
        }, {
          title: zh ? '沿石阶进洞' : 'Enter the cavern',
          description: zh ? '从南崖下到海滩，跟随船队进入洞窟。' : 'Follow the crew down the steps and across the beach into the cavern.',
        }),
        g.act('od-m1-seal', show({ kind: 'structure', id: 'struct-cyclops-boulder' })),
        ...rails(true),
      ]
    }

    // --- Wiring m1 ---
    g.chain(g.start('od-main-start'), m1)
    g.chain(
      g.port(m1, 'depart'),
      g.acts('od-m1-embark', [
        ...allCrewIds.map((crewId): WorldScenarioAction => ({ type: 'join-party', entityId: crewId, leaderId: E.odysseus, partyName, status: 'active' })),
        trustDelta(20, '特洛伊整军出航', 'Mustered the fleet at Troy'),
        grantOdClue('od-clue-maron-wine', '马戎所赠的烈性葡萄酒，只需几杯便能灌醉巨人。', 'Maron’s potent wine, strong enough to fell a giant.', ['马戎酒']),
        grantOdClue('od-clue-olive-bed', '伊萨卡寝宫的婚床以活橄榄树干为床柱，唯有夫妻知晓。', 'The bridal bed in Ithaca is carved from a living olive tree—known only to Odysseus and Penelope.', ['婚床', '秘密'], 'secret'),
        story(zh ? '扬帆离特洛伊' : 'Sails Raised from Troy', zh ? '十年攻城终落幕，奥德修斯率八名伊萨卡水手扬帆启程，首站遇风暴靠泊独眼巨人之岛。' : 'Ten years of war end as Odysseus and eight sailors embark, blown ashore on the Cyclops’s island.'),
      ]),
      g.say('od-m1-depart-say', [
        [E.odysseus, zh ? '弟兄们，特洛伊已成往事！带上马戎的烈酒，随我扬帆回伊萨卡！' : 'Comrades, Troy lies behind us! Bring Maron’s wine and hoist sail for Ithaca!'],
        [E.eurylochus, zh ? '风帆已满，全船听候国王号令！' : 'Sails are set—the crew follows your helm, my king!'],
      ]),
      ...sailFromTroy(),
      ...(edition === 'expanded' ? [g.act('od-m1-guard', guardHearth())] : []),
      g.delay('od-m1-cave-d', 4),
      g.say('od-m1-cyclops-say', [
        [E.polyphemus, zh ? '哪来的渺小异客竟敢擅闯我的洞窟？巨石已堵死洞口，谁也别想活着出去！' : 'Tiny strangers daring my cavern? My boulder seals the mouth—none of you shall leave!'],
      ]),
      ...(edition === 'expanded' ? [g.act('od-m1-hold', guardHearth())] : []),
      g.delay('od-m1-eat1-d', 6),
      g.acts('od-m1-eat1', [
        { type: 'leave-party', entityId: E.sailor1 },
        hide({ kind: 'entity', id: E.sailor1 }),
      ]),
      g.delay('od-m1-eat2-d', 2),
      g.acts('od-m1-eat2', [
        { type: 'leave-party', entityId: E.sailor2 },
        hide({ kind: 'entity', id: E.sailor2 }),
        story(zh ? '巨石封洞' : 'Trapped in the Cavern', zh ? '两名水手已遭波吕斐摩斯吞噬，唯有用烈酒灌醉并刺瞎独眼，令他自己推开封洞巨石！' : 'Two sailors have fallen to Polyphemus—only tricking and blinding him will make him roll aside the boulder!'),
      ]),
      m2,
    )

    // --- Wiring m2 (3 branches: fallenLow, killedCyclops, blind) ---
    g.chain(
      g.port(m2, 'fallenLow'),
      g.act('od-m2-fall-story', story(zh ? '结局 · 葬身巨人洞' : 'Ending · Lost in the Cyclops’s Cave', zh ? '奥德修斯在狭暗岩洞中重伤倒地，黑船船队再也没能驶出独眼巨人之岛。' : 'Struck down inside the sealed cavern, Odysseus and his crew never see the sea again.')),
      g.outcome('od-m2-fall-end', 'od-ending-fallen', {
        title: zh ? '结局 · 葬身巨人洞' : 'Ending · Lost in the Cyclops’s Cave',
        lock: true,
        haltCampaign: true,
      }),
    )
    g.chain(
      g.port(m2, 'killedCyclops'),
      g.act('od-m2-kill-story', story(zh ? '结局 · 巨石无人能推' : 'Ending · Sealed Behind the Boulder', zh ? '独眼巨人倒下后，堵住洞口的万钧巨石再无凡人能够撼动，船队被永远困死在石洞之中。' : 'With Polyphemus dead, no mortal strength can budge the boulder—the cave becomes their tomb.')),
      g.outcome('od-m2-kill-end', 'od-ending-fallen', {
        title: zh ? '结局 · 巨石无人能推' : 'Ending · Sealed Behind the Boulder',
        lock: true,
        haltCampaign: true,
      }),
    )
    const m2SailWait = g.wait('od-m2-sail-wait', {
      sail: { label: zh ? '启航前往风神岛' : 'Sail to Aeolia', value: afterSeconds(25) },
    }, { title: zh ? '启航倒计时' : 'Sailing to Aeolia', description: zh ? '二十五秒后黑船离岸驶往风神岛；若趁此刻向巨人夸口，将招来海神之怒。' : 'The ship departs for Aeolia in 25 seconds; boasting to the Cyclops now invites Poseidon’s wrath.' })
    const ruse = g.say('od-m2-ruse-say', [
      [E.odysseus, zh ? '巨人，尝尝这壶烈酒——若问我的名字，我叫「无人」！' : 'Taste this wine, Cyclops—and if you ask my name, I am called “Nobody”!'],
      [E.polyphemus, zh ? '啊！我的眼睛！是「无人」刺瞎了我！快滚出我的洞穴！' : 'Agh—my eye! “Nobody” has blinded me! Out of my cave!'],
    ])
    const sailingWindow = story(zh ? '启航倒计时 25 息' : 'Sailing in 25 Seconds', zh ? '封洞巨石已推开，二十五秒后船队将驶往风神岛。此刻克制不语便可悄然远遁。' : 'The boulder rolls aside—your ship leaves for Aeolia in 25 seconds. Hold your tongue to slip away safely.')
    if (edition !== 'expanded') {
      g.chain(
        g.port(m2, 'blind'),
        ruse,
        g.acts('od-m2-blind-act', [
          grantOdClue('od-clue-nobody', '对波吕斐摩斯自称「无人」，趁其痛怒推石时逃出洞口。', 'Told Polyphemus your name is “Nobody” and escaped as he rolled the stone.', ['无人之计']),
          healthRatio(E.polyphemus, 0.5),
          { type: 'issue-command', entityId: E.polyphemus, command: { type: 'move', target: { kind: 'waypoint', id: 'point:-22,0,-32' } } },
        ]),
        g.delay('od-m2-boulder-d', 3),
        g.acts('od-m2-open', [
          hide({ kind: 'structure', id: 'struct-cyclops-boulder' }),
          trustDelta(10, '巧计逃出独眼巨人洞', 'Escaped the Cyclops’s cave alive'),
          sailingWindow,
        ]),
        m2SailWait,
      )
    } else {
      const pressPost = { kind: 'waypoint', id: 'point:-13.5,0.4,-32' } as const
      const feelForStone: WorldScenarioAction = { type: 'issue-command', entityId: E.polyphemus,
        command: { type: 'guard', target: pressPost } }
      const walkToBeach: WorldScenarioAction = { type: 'issue-command', entityId: E.polyphemus,
        command: { type: 'move', target: { kind: 'waypoint', id: 'point:-22,0,-32' } } }
      const opening = grantOdClue('od-clue-nobody',
        '我自称「无人」，巨人已推开封洞的石头。现在可以从西面的洞口出去。',
        'I called myself Nobody. The giant has shifted the stone; the western passage is open.', ['无人之计'])
      const approach = g.chain(
        g.port(m2, 'blind'),
        ruse,
        g.acts('od-m2-blind-act', [
          healthRatio(E.polyphemus, 0.5),
          feelForStone,
        ]),
        g.delay('od-m2-boulder-d', 3),
      )
      const unblock = g.acts('od-m2-open', [
        hide({ kind: 'structure', id: 'struct-cyclops-boulder' }),
        walkToBeach, opening,
        trustDelta(10, '巧计打开独眼巨人洞门', 'Tricked the Cyclops into opening the cave'),
        sailingWindow,
      ])
      // Walk onto the inside face first. A skipped timer, traffic, or an
      // interrupted order must not open the stone from the far side.
      const checkNow = (conditions: WorldScenarioCondition[], mode: 'all' | 'any' = 'all') => ({
        ...afterSeconds(0), conditions: { mode, conditions },
      })
      const awake: WorldScenarioCondition = { type: 'entity-downed', entityId: E.polyphemus, downed: false }
      const touching: WorldScenarioCondition = { type: 'in-area', entityId: E.polyphemus, areaId: 'od-area-cyclops-brace' }
      const heroCannotContinue: WorldScenarioCondition[] = [
        { type: 'health-ratio', entityId: E.odysseus, comparison: 'lte', value: .25 },
        { type: 'entity-downed', entityId: E.odysseus, downed: true },
      ]
      const contact = {
        weak: healthBelow(E.odysseus, .25, { alternatives: [
          downed(E.odysseus), checkNow(heroCannotContinue, 'any'),
        ] }),
        fallen: defeated(E.polyphemus, { alternatives: [checkNow([{ type: 'entity-alive', entityId: E.polyphemus, alive: false }])] }),
        press: enters(E.polyphemus, 'od-area-cyclops-brace', {
          conditions: { mode: 'all', conditions: [touching, awake] },
          alternatives: [checkNow([touching, awake])],
        }),
      }
      const caption = { title: zh ? '巨人摸向石门' : 'The Cyclops feels for the stone',
        description: zh ? '给门道让出路，等巨人从洞内抵住石门。' : 'Give him room to reach the inner face of the stone.' }
      const press = g.wait('od-m2-shoulder', contact, { ...caption, timeoutSeconds: 6 })
      const retry = g.wait('od-m2-clear-passage', {
        ...contact,
        call: { label: zh ? '让开门道，再招呼巨人' : 'Clear the passage and call to the giant',
          value: talkTo(E.odysseus, E.polyphemus) },
      }, caption)
      g.link(approach, press)
      const guide = g.act('od-m2-guide', feelForStone)
      g.chain(g.port(press, 'timeout'), guide, retry)
      g.link(g.port(retry, 'call'), guide)
      const heave = g.delay('od-m2-heave', .7, { title: zh ? '抵肩推石' : 'Heave against the stone' })
      const release = g.check('od-m2-release', {
        weak: { mode: 'any', conditions: heroCannotContinue },
        fallen: [{ type: 'entity-alive', entityId: E.polyphemus, alive: false }],
        touching: [touching, awake],
      })
      for (const node of [press, retry, release]) {
        g.link(g.port(node, 'weak'), 'od-m2-fall-story')
        g.link(g.port(node, 'fallen'), 'od-m2-kill-story')
      }
      g.link(g.port(press, 'press'), heave)
      g.link(g.port(retry, 'press'), heave)
      g.link(heave, release)
      g.link(g.port(release, 'touching'), unblock[0])
      g.link(g.port(release, 'else'), guide)
      g.link(unblock[unblock.length - 1], m2SailWait)
    }
    g.chain(
      g.port(m2SailWait, 'sail'),
      g.act('od-m2-tp-aeolia', arriveAt(10, -36, { includeParty: true })),
      m3,
    )

    // --- Wiring m3 ---
    g.chain(
      g.port(m3, 'windbag'),
      g.say('od-m3-say', [
        [E.aeolus, zh ? '远行的王者，我已把一切逆风系入这只牛皮风袋，唯留温和西风送你直返伊萨卡。切记不可解绳！' : 'Wayfarer, every contrary wind is bound inside this leather bag, leaving only the west wind to carry you home. Never untie it!'],
      ]),
      g.acts('od-m3-act', [
        grantOdClue('od-clue-wind-bag', '风神埃俄罗斯封住逆风的牛皮风袋，唯有西风推送黑船东归。', 'Aeolus’s leather bag sealing every adverse wind.', ['风袋']),
        story(zh ? '风神赐袋' : 'Gift of the Wind-Bag', zh ? '黑船借顺风破浪航行，船员对鼓胀的皮袋议论纷纷。' : 'Fair winds carry the black ship across open sea while sailors whisper about the sealed bag.'),
      ]),
      g.delay('od-m3-d', 4),
      g.act('od-m3-tp', arriveAt(-45, -1, { includeParty: true })),
      m4,
    )

    // --- Wiring m4 (2 branches -> shared sail to Aeaea) ---
    const m4Sail = g.chain(
      g.act('od-m4-smoke-story', story(zh ? '望见故乡炊烟' : 'Smoke of Ithaca', zh ? '远方地平线隐约浮现故乡轮廓，黑船继续破浪驶向下一座岛屿。' : 'The distant coastline shimmers before the black ship carries on to Aeaea.')),
      g.delay('od-m4-sail-d', 4),
      g.act('od-m4-tp-aeaea', arriveAt(36, -38, { includeParty: true })),
      // Open the south side of either party formation. Two scouts step off
      // the pier first; Hermes waits beside (not on) the grove walk target.
      ...(edition === 'expanded' ? [g.acts('od-m4-landfall', [
        teleportPoint(E.polites, 34, -34, { suppressAreaEvents: true }),
        teleportPoint(E.perimedes, 38, -34, { suppressAreaEvents: true }),
        teleportPoint(E.hermes, 39, -27, { suppressAreaEvents: true }),
        { type: 'issue-command', entityId: E.hermes, command: { type: 'guard', target: { kind: 'waypoint', id: 'point:39,0.4,-27' } } },
        teleportPoint(E.circe, 50, -35, { suppressAreaEvents: true }),
        { type: 'issue-command', entityId: E.circe, command: { type: 'guard', target: { kind: 'waypoint', id: 'point:50,0.4,-35' } } },
      ])] : []),
      m5,
    )
    void m4Sail
    const m4SailEntry = 'od-m4-smoke-story'
    g.chain(
      g.port(m4, 'opened'),
      g.acts('od-m4-opened-act', [
        revokeOdClue('od-clue-wind-bag'),
        grantOdClue('od-clue-bag-opened', '船员趁奥德修斯熟睡偷开风袋，逆风倒卷且遭莱斯特律戈涅斯人袭击。', 'Sailors untied the wind-bag while Odysseus slept, blowing the ship back into ambush.', ['风袋失守']),
        { type: 'leave-party', entityId: E.sailor3 },
        hide({ kind: 'entity', id: E.sailor3 }),
        trustDelta(-5, '偷开风袋功亏一篑', 'Crew opened the wind-bag'),
        story(zh ? '逆风倒卷' : 'Storm Unleashed', zh ? '水手偷解风袋，狂风倒吹黑船并引来巨人伏击，一名弓手水手丧命，船队漂流至喀耳刻岛。' : 'Untying the bag unleashes a hurricane and ambush, costing a sailor before washing ashore on Aeaea.'),
      ]),
      m4SailEntry,
    )
    g.chain(
      g.port(m4, 'kept'),
      g.act('od-m4-kept-story', story(zh ? '守住风袋' : 'Wind-Bag Kept Safe', zh ? '轮班值守令风袋完好无损，船队乘顺风安然靠泊喀耳刻岛码头。' : 'Watched day and night, the wind-bag holds fast and brings the crew safely to Aeaea.')),
      m4SailEntry,
    )

    // --- Wiring m5 ---
    const m5SailWait = g.wait('od-m5-sail-wait', {
      sail: { label: zh ? '启航前往冥府入口' : 'Sail to the Underworld', value: afterSeconds(30) },
    }, {
      title: zh ? '启航倒计时' : 'Sailing to the Underworld',
      description: eastGallery
        ? (zh ? '三十秒后启航。到露台下的东廊唤醒埃尔佩诺尔，不用上楼。' : 'We sail in 30 seconds. Wake Elpenor in the east gallery below the terrace. Stay downstairs.')
        : (zh ? '三十秒后驶往冥府河岸；请先趁隙去宫殿屋顶唤醒醉卧的埃尔佩诺尔！' : 'Departure for the Underworld in 30 seconds—wake sleeping Elpenor on Circe’s roof before leaving!'),
    })
    g.chain(
      g.port(m5, 'circe'),
      g.say('od-m5-say', [
        [E.circe, zh ? '你竟能凭赫耳墨斯的魔草抵御我的药杯！罢了，我这就还原你的水手，并赐你蜂蜡，好抵挡前路塞壬的歌声。' : 'Protected by Hermes’s moly! Very well—I restore your companions and give you beeswax against the Sirens.'],
        [E.circe, zh ? '动身前须先往大洋河岸的冥府入口，向盲眼先知提瑞西阿斯问卜归途。' : 'Before heading home, sail to the Underworld’s shore and seek counsel from Tiresias.'],
      ]),
      g.acts('od-m5-act', [
        { type: 'set-definition', entityId: E.polites, definitionId: 'pikeman', healthMode: 'keep-ratio' },
        { type: 'set-definition', entityId: E.sailor4, definitionId: 'knight', healthMode: 'keep-ratio' },
        // One cue for both sailors, mirrored by the curse in od-h1-swine.
        teleportEntity(E.polites, E.odysseus, { suppressAreaEvents: true }),
        teleportEntity(E.sailor4, E.odysseus, { suppressAreaEvents: true, animation: cut(1.6, ['mist', 'fade'], ['spark', 'fade']) }),
        { type: 'join-party', entityId: E.polites, leaderId: E.odysseus, partyName, status: 'active' },
        { type: 'join-party', entityId: E.sailor4, leaderId: E.odysseus, partyName, status: 'active' },
        grantOdClue('od-clue-beeswax', '喀耳刻赠予的蜂蜡，塞住双耳即可免受塞壬歌声迷惑。', 'Circe’s beeswax to stop the sailors’ ears against the Sirens.', ['蜂蜡']),
        { type: 'adjust-relationship', fromId: E.circe, toId: E.odysseus, affinityDelta: 40, reason: zh ? '折服喀耳刻' : 'Matched Circe’s magic' },
        trustDelta(15, '解救变猪船员', 'Freed the enchanted sailors'),
        { type: 'leave-party', entityId: E.elpenor },
        teleportPoint(E.elpenor, 54, -31, { suppressAreaEvents: true }),
        { type: 'issue-command', entityId: E.elpenor, command: { type: 'stop' } },
        eastGallery
          ? story(zh ? '埃尔佩诺尔醉卧东廊' : 'Elpenor Sleeps in the East Gallery', zh ? '船员们已恢复人形。埃尔佩诺尔醉倒在露台下的东廊，快去叫醒他！三十秒后启航前往冥府。' : 'Your sailors are restored. Wake Elpenor in the east gallery below the terrace before sailing in 30 seconds.')
          : story(zh ? '埃尔佩诺尔醉卧屋顶' : 'Elpenor Sleeps on the Roof', zh ? '变猪的船员已恢复人形，但年轻的埃尔佩诺尔醉倒在宫顶！三十秒后启航前往冥府，快去唤醒他。' : 'Your sailors are restored, yet Elpenor lies asleep on the palace roof! Wake him before sailing in 30 seconds.'),
      ]),
      m5SailWait,
    )
    const underworldLandfall = g.chain(
      g.port(m5SailWait, 'sail'),
      g.act('od-m5-tp-underworld', arriveAt(-22, -6, { includeParty: true, animation: cut(2.2, ['mist', 'fade'], ['mist', 'fade']) })),
    )
    // Keep the ritual approach open; the crew stand to one side of it.
    lineUpLandingCrew(underworldLandfall, 'od-m5-underworld-line', [
      [E.eurylochus, -23, -8], [E.polites, -24, -6], [E.perimedes, -24, -3],
      [E.sailor3, -24, 3], [E.sailor4, -23, 5], [E.elpenor, -24, 0, hasClue(E.odysseus, 'od-clue-elpenor-safe')],
    ], m6)

    // --- Wiring m6 ---
    const m6SailWait = g.wait('od-m6-sail-wait', {
      sail: { label: zh ? '启航前往塞壬礁' : 'Sail to Siren Reef', value: afterSeconds(30) },
    }, { title: zh ? '启航前往塞壬礁' : 'Sailing to Siren Reef', description: zh ? '三十秒后驶往塞壬礁码头。' : 'Sailing to Siren Reef in 30 seconds.' })
    const m6Prophecy = g.chain(
      g.say('od-m6-prophecy-say', [
        [E.tiresias, zh ? '奥德修斯，归途最致命的戒律只有一个：无论多么饥饿，绝不可伤害太阳神岛上赫利俄斯的白牛！' : 'Odysseus, heed one supreme law: however hunger gnaws, never harm Helios’s sacred cattle on Thrinacia!', { listenerId: E.odysseus }],
        [E.anticleia, zh ? '儿啊，佩涅罗珀仍在伊萨卡苦苦等你，莫要再滞留异乡了……' : 'My son, Penelope still waits faithfully on Ithaca—linger no longer in strange lands…', { listenerId: E.odysseus }],
      ]),
      g.act('od-m6-clue', grantOdClue('od-clue-tiresias', '提瑞西阿斯预言：太阳神岛上的白牛绝不可伤害，否则船毁人亡。', 'Tiresias’s prophecy: harming Helios’s cattle brings shipwreck and ruin.', ['先知预言'])),
      m6SailWait,
    )
    void m6Prophecy
    g.chain(
      g.port(m6, 'elpenorDead'),
      g.acts('od-m6-elp-act', [
        hide({ kind: 'entity', id: E.elpenor }),
        show({ kind: 'entity', id: E.elpenorShade }),
        trustDelta(-10,
          eastGallery ? '埃尔佩诺尔跌落东廊台阶，尚未安葬' : '埃尔佩诺尔坠亡未葬',
          eastGallery ? 'Elpenor fell on the east gallery steps' : 'Elpenor perished on Circe’s roof'),
      ]),
      g.say('od-m6-elp-say', [
        [E.elpenorShade, eastGallery
          ? (zh ? '国王啊，我在东廊醒来，听见船要开了，赶下台阶时失了脚……求您替我立桨为碑，莫让我做无主孤魂。' : 'My king, I woke in the east gallery, heard the ship was leaving, and fell rushing down the steps… plant an oar upon my grave so I am not forgotten.')
          : (zh ? '国王啊，我醉倒宫顶失足坠亡……求您日后替我立桨为碑，莫让我做无主孤魂！' : 'My king, I fell from Circe’s roof in my sleep… plant an oar upon my grave so I am not forgotten!'), { listenerId: E.odysseus }],
      ]),
      'od-m6-prophecy-say',
    )
    g.chain(g.port(m6, 'default'), 'od-m6-prophecy-say')
    const sirenLandfall = g.chain(
      g.port(m6SailWait, 'sail'),
      g.act('od-m6-tp-siren', arriveAt(4, 4, { includeParty: true })),
    )
    // Take orders at the dock and leave the eastbound planks unobstructed.
    lineUpLandingCrew(sirenLandfall, 'od-m6-siren-quay', [
      [E.eurylochus, 4, 2], [E.polites, 7, -3], [E.perimedes, 7, -6],
      [E.sailor3, 8, -1], [E.sailor4, 5, -6],
    ], m7)

    // --- Wiring m7 (CRITICAL v1.2 parallel branch: 12s controller restore || 15s sail to Strait!) ---
    const m7SailWait = g.wait('od-m7-sail-wait', {
      sail: { label: zh ? '驶入斯库拉海峡' : 'Enter the Strait', value: afterSeconds(15) },
    }, { title: zh ? '驶离塞壬礁' : 'Clearing Siren Reef', description: zh ? '十五秒后黑船穿过塞壬礁驶入斯库拉与卡律布狄斯海峡。' : 'Clearing Siren Reef for the Strait in 15 seconds.' })
    const m7ReturnCtrlWait = g.wait('od-m7-return-ctrl-wait', {
      restore: { label: zh ? '解开桅杆绳索' : 'Unbind Odysseus', value: afterSeconds(12) },
    }, { title: zh ? '解缚计时' : 'Unbinding Timer' })

    // Preserve the existing song line IDs even with the new opening cue.
    const boundLine = (n: number, speakerId: string, text: string): WorldScenarioDialogueLine => ({
      id: `od-m7-bound-say-l${n}`, speakerId, text, durationSeconds: zh ? 5.5 : 10,
    })
    const m7BoundNode = g.chain(
      g.port(m7, 'bound'),
      g.say('od-m7-bound-say', [
        ...(sirenDeck ? [{
          id: 'od-m7-bound-say-tie', speakerId: E.eurylochus, listenerId: E.odysseus,
          text: zh ? '桅杆到了。粗绳已经绕好，您背靠桅杆，我把绳结收紧。' : 'Here is the mast. The rope is looped; put your back to the timber and I’ll draw the knot tight.',
          durationSeconds: 5,
        }] : []),
        boundLine(1, E.siren1, zh ? '停桨吧，足智多谋的奥德修斯！我们知晓特洛伊与大地上发生的一切隐秘！' : 'Turn ashore, clever Odysseus! We know every secret of Troy and the wide earth!'),
        boundLine(2, E.odysseus, zh ? '松绑！快放开我——不，欧律洛科斯，勒紧绳索，由你替我掌舵冲出去！' : 'Unbind me! No—Eurylochus, pull the knots tighter and take the helm!'),
      ]),
      g.acts('od-m7-bound-act', [
        { type: 'set-controller', entityId: E.odysseus, controller: 'rule' },
        { type: 'issue-command', entityId: E.odysseus, command: { type: 'stop' } },
        { type: 'set-controller', entityId: E.eurylochus, controller: 'player', focusCamera: true },
        grantOdClue('od-clue-siren-lore', '绑在桅杆上亲耳听尽塞壬之歌，记下了世间隐秘的诗篇。', 'Heard the Sirens’ song while bound to the mast and remembered their lore.', ['塞壬之歌']),
      ]),
    )
    // Parallel edges from m7BoundNode: 12s restore controller AND 15s sail to Strait!
    g.link(m7BoundNode, m7ReturnCtrlWait, m7SailWait)
    g.chain(
      g.port(m7ReturnCtrlWait, 'restore'),
      g.act('od-m7-restore-ctrl', { type: 'set-controller', entityId: E.odysseus, controller: 'player', focusCamera: true }),
    )

    g.chain(
      g.port(m7, 'wax'),
      g.say('od-m7-wax-say', [
        [E.siren2, zh ? '歌声随风飘过，可塞满蜂蜡的船员只管埋头划桨，无人回首。' : 'Our song drifts across the waves, yet their wax-stopped ears never waver.'],
      ]),
      g.act('od-m7-wax-story', story(zh ? '安然越过塞壬礁' : 'Past the Sirens Safely', zh ? '全员塞紧蜂蜡埋头划桨，黑船平安驶离塞壬海域。' : 'With ears sealed by beeswax, the whole crew rows clear of the Sirens.')),
      m7SailWait,
    )
    g.chain(
      g.port(m7, 'default'),
      g.acts('od-m7-unprep-act', [
        { type: 'leave-party', entityId: E.sailor4 },
        hide({ kind: 'entity', id: E.sailor4 }),
        trustDelta(-10, '未防塞壬损兵折将', 'Lost a sailor to the Sirens'),
      ]),
      m7SailWait,
    )
    const straitLandfall = g.chain(
      g.port(m7SailWait, 'sail'),
      g.act('od-m7-tp-strait', arriveAt(edition === 'expanded' ? 36 : 35, -3, { includeParty: true })),
    )
    // Stand behind the bow, not in either of the two navigable mouths.
    lineUpLandingCrew(straitLandfall, 'od-m7-strait-line', [
      [E.eurylochus, 34, -9], [E.polites, 34, -7], [E.perimedes, 34, -5],
      [E.sailor3, 34, -1], [E.sailor4, 34, 1],
    ], m8)

    // --- Wiring m8 (3 strait outcomes -> 8s sail to Thrinacia with suppressAreaEvents: true!) ---
    const m8SailWait = g.wait('od-m8-sail-wait', {
      sail: { label: zh ? '靠泊太阳神岛' : 'Land on Thrinacia', value: afterSeconds(8) },
    }, { title: zh ? '驶出海峡' : 'Exiting the Strait', description: zh ? '八秒后黑船冲出海峡靠泊太阳神岛码头。' : 'Clearing the strait for Thrinacia in 8 seconds.' })
    g.chain(
      g.port(m8, 'charybdis'),
      g.acts('od-m8-char-act', [
        grantOdClue('od-clue-charybdis-loss', '冒险驶入卡律布狄斯漩涡，多名水手被巨浪吞没，军心彻底动摇。', 'Brave enough to enter Charybdis’s whirlpool—heavy losses shatter the crew’s morale.', ['漩涡惨败']),
        { type: 'leave-party', entityId: E.polites },
        hide({ kind: 'entity', id: E.polites }),
        { type: 'leave-party', entityId: E.perimedes },
        hide({ kind: 'entity', id: E.perimedes }),
        { type: 'leave-party', entityId: E.sailor4 },
        hide({ kind: 'entity', id: E.sailor4 }),
        trustDelta(-20, '误入卡律布狄斯漩涡惨重减员', 'Heavy crew losses in Charybdis’s whirlpool'),
        story(zh ? '漩涡吞舟' : 'Torn by Charybdis', zh ? '卡律布狄斯巨涡卷走三名水手，残存船员精疲力竭。' : 'Charybdis’s maelstrom claims three sailors as the battered ship breaks free.'),
      ]),
      m8SailWait,
    )
    g.chain(
      g.port(m8, 'scyllaWrath'),
      g.acts('od-m8-wrath-act', [
        { type: 'leave-party', entityId: E.polites },
        hide({ kind: 'entity', id: E.polites }),
        { type: 'leave-party', entityId: E.perimedes },
        hide({ kind: 'entity', id: E.perimedes }),
        trustDelta(-10, '海神之怒下斯库拉夺走两人', 'Poseidon’s wrath deepens Scylla’s toll'),
        story(zh ? '六首掠人·怒涛助凶' : 'Scylla Strikes Twice', zh ? '海神巨浪将黑船推近北崖，斯库拉夺走了波利忒斯与佩里墨得斯。' : 'Poseidon’s surge pushes the ship beneath the cliff; Scylla takes Polites and Perimedes.'),
      ]),
      m8SailWait,
    )
    g.chain(
      g.port(m8, 'default'),
      g.acts('od-m8-scylla-act', [
        { type: 'leave-party', entityId: E.polites },
        hide({ kind: 'entity', id: E.polites }),
        trustDelta(-5, '北航道忍痛牺牲波利忒斯', 'Lost Polites to Scylla'),
        story(zh ? '六首海妖之厄' : 'Toll of Scylla', zh ? '黑船疾驰过北航道，斯库拉自高崖探首掠走波利忒斯，保住了其余水手。' : 'Racing beneath Scylla’s cliff costs Polites, saving the rest of the crew.'),
      ]),
      m8SailWait,
    )
    const pastureLandfall = g.chain(
      g.port(m8SailWait, 'sail'),
      // Suppress the initial arrival, so it cannot count as returning to the dock after the oath.
      g.act('od-m8-tp-thrinacia', arriveAt(-54, 18, { includeParty: true, suppressAreaEvents: true })),
    )
    // Let the first mate go ahead to the pasture, rather than waiting in the apron.
    lineUpLandingCrew(pastureLandfall, 'od-m8-pasture-line', [
      [E.eurylochus, -46, 25], [E.perimedes, -49, 17],
    ], m9)

    // --- Wiring m9 (slaughter / starve -> shipwreck -> m10; oathSail -> direct to m11!) ---
    const m9WreckActs = g.acts('od-m9-wreck', [
      ...allCrewIds.flatMap((crewId): WorldScenarioAction[] => [
        { type: 'leave-party', entityId: crewId },
        hide({ kind: 'entity', id: crewId }),
      ]),
    ])
    g.chain(
      m9WreckActs[m9WreckActs.length - 1],
      g.delay('od-m9-wreck-d', 5),
      g.act('od-m9-tp-ogygia', arriveAt(-22, 20, { animation: ogygiaLandfall })),
      m10,
    )
    g.chain(
      g.port(m9, 'slaughter'),
      g.act('od-m9-slaughter-story', story(zh ? '宙斯雷霆沉船' : 'Thunderbolt of Zeus', zh ? '神牛遇害触怒太阳神赫利俄斯，宙斯降下雷霆劈碎黑船！唯有奥德修斯抱着残木漂上卡吕普索岛。' : 'Helios demands vengeance and Zeus shatters the black ship—only Odysseus washes ashore on Ogygia.')),
      m9WreckActs[0],
    )
    g.chain(
      g.port(m9, 'starve'),
      g.act('od-m9-starve-story', story(zh ? '饥饿违誓·船毁人亡' : 'Oath Broken in Hunger', zh ? '久困荒岛的船员趁奥德修斯入睡宰杀了神牛，宙斯雷霆劈沉黑船，唯留奥德修斯漂至卡吕普索岛。' : 'Starving sailors slaughter the cattle while Odysseus sleeps; Zeus wrecks the ship, casting Odysseus alone onto Ogygia.')),
      m9WreckActs[0],
    )
    g.chain(
      g.port(m9, 'oathSail'),
      g.act('od-m9-oath-story', story(zh ? '守誓离岛·直指伊萨卡' : 'Oath Kept · Homeward Bound', zh ? '全体水手忍住饥饿恪守誓言，未伤神牛分毫！顺风满帆，黑船载着幸存船员直抵故乡伊萨卡！' : 'Keeping their vow to spare Helios’s cattle, the surviving crew sails directly home to Ithaca!')),
      g.delay('od-m9-oath-d', 4),
      g.act('od-m9-tp-ithaca', arriveAt(5, 17, { includeParty: true })),
      m11,
    )

    // --- Wiring m10 (stay -> od-ending-ogygia; raft -> m11) ---
    g.chain(
      g.port(m10, 'stay'),
      g.act('od-m10-stay-rel', { type: 'adjust-relationship', fromId: E.odysseus, toId: E.calypso, affinityDelta: 30, mutual: true, reason: zh ? '长留奥吉吉亚仙洞' : 'Chose to stay with Calypso' }),
      g.say('od-m10-stay-say', [
        [E.calypso, zh ? '既然你愿放下尘世风浪，这座清泉葡萄环绕的仙岛与永恒青春，从此便属于你。' : 'Since you lay down mortal sorrow, this island of springs and ageless peace is yours forever.'],
      ]),
      g.act('od-m10-stay-story', story(zh ? '结局 · 不死的囚徒' : 'Ending · Immortal Captive of Ogygia', zh ? '奥德修斯步入卡吕普索的岩洞，接受了不死与永恒的宁静，再未回到伊萨卡。' : 'Odysseus enters Calypso’s cave, trading his mortal homecoming for ageless quiet.')),
      g.outcome('od-m10-stay-end', 'od-ending-ogygia', {
        title: zh ? '结局 · 不死的囚徒' : 'Ending · Immortal Captive of Ogygia',
        lock: true,
        haltCampaign: true,
      }),
    )
    const raftDeparture = g.wait('od-m10-raft-d', {
      ashore: {
        label: zh ? '离开木筏·取消启航' : 'Step off the raft to cancel',
        value: { eventType: 'area-exit', actorId: E.odysseus, targetId: 'od-area-ogygia-raft' },
      },
      sail: {
        label: zh ? '乘木筏驶向伊萨卡' : 'Sail for Ithaca by raft',
        value: {
          ...afterSeconds(4),
          conditions: { mode: 'all', conditions: [{ type: 'in-area', entityId: E.odysseus, areaId: 'od-area-ogygia-raft' }] },
        },
      },
    }, { title: zh ? '木筏即将启航' : 'Raft Preparing to Sail' })
    g.link(g.port(m10, 'raft'), raftDeparture)
    g.link(g.port(raftDeparture, 'ashore'), m10)
    g.chain(
      g.port(raftDeparture, 'sail'),
      g.act('od-m10-tp-ithaca', arriveAt(5, 17)),
      g.act('od-m10-raft-story', story(zh ? '孤筏漂流十八日' : 'Eighteen Days on the Raft', zh ? '奥德修斯谢绝永生，驾圆木小筏漂流十八日，终于踏上阔别二十年的伊萨卡海岸。' : 'Refusing immortality, Odysseus braves eighteen days on his timber raft and reaches Ithaca at last.')),
      m11,
    )

    // --- Wiring m11 (Athena disguise + conditional reserve stashing of ONLY surviving active crew!) ---
    const m11CrewCheck = g.check('od-m11-crew-check', {
      withCrew: {
        label: zh ? '带船员同归' : 'Returned with surviving crew',
        value: [{ type: 'party-size', leaderId: E.odysseus, comparison: 'gte', value: 4, aliveOnly: true }],
      },
    }, { title: zh ? '归乡船员规模判定' : 'Surviving Crew Check' })

    g.chain(
      g.port(m11, 'arrive'),
      g.acts('od-m11-athena', [
        teleportPoint(E.athena, 7, 15, { suppressAreaEvents: true }),
        show({ kind: 'entity', id: E.athena }),
      ]),
      g.say('od-m11-say', [
        [E.athena, zh
          ? `欢迎回家，奥德修斯。你的王宫已被狂妄的求婚者占据——我先将你化作老乞丐，去${edition === 'expanded' ? '南' : '北'}方欧迈俄斯的庄院与儿子会合吧。`
          : 'Welcome home, Odysseus. Insolent suitors occupy your hall—let me disguise you as a beggar so you may reunite with your son at Eumaeus’s stead.'],
      ]),
      g.act('od-m11-beggar', { type: 'set-definition', entityId: E.odysseus, definitionId: 'wanderer-beggar', healthMode: 'keep-ratio' }),
      m11CrewCheck,
    )

    // For withCrew: grant crew-home and stash ONLY surviving active crew members as reserve at Eumaeus's hut
    let stashTail = g.chain(
      g.port(m11CrewCheck, 'withCrew'),
      g.act('od-m11-crew-clue', grantOdClue('od-clue-crew-home', '至少三名幸存船员随奥德修斯一同回到伊萨卡，暂避牧猪人庄院待命。', 'Surviving crewmen reached Ithaca with Odysseus and wait in reserve at Eumaeus’s stead.', ['船员同归'])),
    )
    for (const crewId of potentialSurvivorIds) {
      const checkId = g.check(`od-m11-stash-chk-${crewId}`, {
        inParty: [{ type: 'party-member', entityId: crewId, status: 'active' }],
      })
      const nextStep = g.join(`od-m11-stash-join-${crewId}`, 'any')
      g.link(stashTail, checkId)
      g.chain(
        g.port(checkId, 'inParty'),
        g.acts(`od-m11-stash-${crewId}`, [
          { type: 'join-party', entityId: crewId, leaderId: E.odysseus, partyName, status: 'reserve' },
          teleportPoint(crewId, 14, 37, { suppressAreaEvents: true }),
        ]),
        nextStep,
      )
      g.link(g.port(checkId, 'else'), nextStep)
      stashTail = nextStep
    }
    g.link(stashTail, m12)
    g.link(g.port(m11CrewCheck, 'else'), m12)

    // --- Wiring m12 (String the bow -> reveal hero -> summon reserve crew -> suitors turn red -> m13) ---
    const m12CrewRecall = g.check('od-m12-crew-check', {
      recall: [hasClue(E.odysseus, 'od-clue-crew-home')],
    }, { title: zh ? '召入待命船员' : 'Summon Reserve Crew' })

    g.chain(
      g.port(m12, 'bow'),
      g.acts('od-m12-reveal', [
        story(zh ? '十二把斧·一箭贯穿' : 'One Arrow Through Twelve Axes', zh ? '老乞丐轻松拉开神弓，利箭笔直穿过十二把战斧孔眼！奥德修斯现出王者真身，正厅清算打响！' : 'The beggar strings the great bow and looses an arrow cleanly through all twelve axes—Odysseus reveals himself!'),
        { type: 'set-definition', entityId: E.odysseus, definitionId: 'wanderer-hero', healthMode: 'keep-ratio' },
      ]),
      g.say('od-m12-say', [
        [E.odysseus, zh ? '恶客们，你们以为伊萨卡之王再也不会回来？现在，看看这一箭指向谁！' : 'Dogs! You thought the king of Ithaca would never return—now see where the next arrow flies!'],
        [E.telemachus, zh ? '父亲，我与忠仆守住正门，绝不放跑一个求婚者！' : 'Father, I hold the hall beside you—none of them escapes!'],
      ]),
      g.acts('od-m12-combat', [
        ...suitorAndTraitorIds.map((id) => setFaction(id, 'red')),
        setFaction(E.telemachus, 'blue'),
        setFaction(E.eumaeus, 'blue'),
        setFaction(E.philoetius, 'blue'),
        { type: 'join-party', entityId: E.telemachus, leaderId: E.odysseus, partyName, status: 'active' },
        { type: 'join-party', entityId: E.eumaeus, leaderId: E.odysseus, partyName, status: 'active' },
        { type: 'join-party', entityId: E.philoetius, leaderId: E.odysseus, partyName, status: 'active' },
        { type: 'issue-command', entityId: E.telemachus, command: { type: 'attack', target: { kind: 'entity', id: E.antinous } } },
      ]),
      m12CrewRecall,
    )

    let recallTail: string = g.act('od-m12-recall-story', story(zh ? '水手冲入正厅助战' : 'The Crew Storms the Hall', zh ? '暂避牧猪人庄院的幸存船员冲入正厅，与老王并肩迎战求婚者！' : 'Your surviving sailors storm into the Great Hall to fight beside their king!'))
    g.link(g.port(m12CrewRecall, 'recall'), recallTail)
    for (const crewId of potentialSurvivorIds) {
      const checkId = g.check(`od-m12-recall-chk-${crewId}`, {
        inReserve: [{ type: 'party-member', entityId: crewId, status: 'reserve' }],
      })
      const nextStep = g.join(`od-m12-recall-join-${crewId}`, 'any')
      g.link(recallTail, checkId)
      g.chain(
        g.port(checkId, 'inReserve'),
        g.acts(`od-m12-recall-${crewId}`, [
          teleportPoint(crewId, 40, 25, { suppressAreaEvents: true }),
          { type: 'join-party', entityId: crewId, leaderId: E.odysseus, partyName, status: 'active' },
        ]),
        nextStep,
      )
      g.link(g.port(checkId, 'else'), nextStep)
      recallTail = nextStep
    }
    g.link(recallTail, m13)
    g.link(g.port(m12CrewRecall, 'else'), m13)

    // --- Wiring m13 (3 outcomes locked with endStoryline: false + haltCampaign: true -> m14!) ---
    g.chain(
      g.port(m13, 'athenaPeace'),
      g.acts('od-m13-peace-act', [
        teleportPoint(E.athena, 40, 25, { suppressAreaEvents: true, animation: cut(1.8, ['fade'], ['spark', 'mist', 'fade']) }),
        ...suitorAndTraitorIds.flatMap((id): WorldScenarioAction[] => [
          edition === 'expanded' ? { type: 'set-faction', entityId: id, factionId: 'neutral', ceasefire: true } : setFaction(id, 'neutral'),
          { type: 'issue-command', entityId: id, command: { type: 'stop' } },
        ]),
        { type: 'set-health', entityId: E.odysseus, mode: 'heal', value: 100 },
        story(zh ? '结局 · 雅典娜的和约' : 'Ending · Peace of Athena', zh ? '正厅血战陷入危局之际，雅典娜手持神盾降临喝止双方，立下和约令伊萨卡重归安宁。' : 'As the hall battle turns perilous, Athena descends to stay every blade and seal a binding peace over Ithaca.'),
      ]),
      g.say('od-m13-peace-say', [
        [E.athena, zh ? '住手！流血至此足矣——以奥林匹斯之名，伊萨卡立下和约，王位归于奥德修斯！' : 'Hold your arms! Enough blood has spilled—by Olympus’s decree, peace returns and Ithaca is Odysseus’s!'],
      ]),
      g.outcome('od-m13-peace-end', 'od-ending-athena-peace', {
        title: zh ? '结局 · 雅典娜的和约' : 'Ending · Peace of Athena',
        lock: true,
        haltCampaign: true,
        endStoryline: false,
      }),
      m14,
    )
    g.chain(
      g.port(m13, 'crewRevenge'),
      g.act('od-m13-crew-story', story(zh ? '结局 · 与船员同归' : 'Ending · Homecoming With the Crew', zh ? '所有求婚者伏诛！奥德修斯不仅夺回了伊萨卡王宫，更将守誓同行的水手们带回了故土。' : 'Every suitor falls! Odysseus reclaims Ithaca alongside the steadfast sailors who kept the oath.')),
      g.outcome('od-m13-crew-end', 'od-ending-crew-homecoming', {
        title: zh ? '结局 · 与船员同归' : 'Ending · Homecoming With the Crew',
        lock: true,
        haltCampaign: true,
        endStoryline: false,
      }),
      m14,
    )
    g.chain(
      g.port(m13, 'aloneRevenge'),
      g.act('od-m13-alone-story', story(zh ? '结局 · 孤身复仇' : 'Ending · Lone King’s Reckoning', zh ? '历经十年漂泊与独行归途，奥德修斯与爱子忠仆肃清王宫，伊萨卡重回正主之手。' : 'After ten years adrift, Odysseus clears his hall beside his son and loyal servants, reclaiming Ithaca at last.')),
      g.outcome('od-m13-alone-end', 'od-ending-alone-revenge', {
        title: zh ? '结局 · 孤身复仇' : 'Ending · Lone King’s Reckoning',
        lock: true,
        haltCampaign: true,
        endStoryline: false,
      }),
      m14,
    )

    // --- Wiring m14 (epilogue dialogue; outcome already locked in m13!) ---
    const m14SirenCheck = g.check('od-m14-siren-check', {
      hasLore: [hasClue(E.odysseus, 'od-clue-siren-lore')],
    }, { title: zh ? '塞壬歌声彩蛋' : 'Siren Lore Epilogue' })
    g.chain(
      g.port(m14, 'reunite'),
      g.say('od-m14-say', [
        [E.penelope, zh ? '欧律克勒亚，替这位远客把我们寝宫里那张婚床搬到门廊外面去吧。' : 'Eurycleia, carry our bridal bed out into the corridor for this stranger.'],
        [E.odysseus, zh ? '什么人竟有本事搬动那张床？它本是我亲手用一棵扎根大地的活橄榄树干雕成的床柱！' : 'Who on earth could move that bed? I carved its post from a living olive tree rooted in this very chamber!'],
        [E.penelope, zh ? '……除了你，世上再无第二个人知道活橄榄树婚床的秘密。欧律克勒亚认出的伤疤没有错，欢迎回家，奥德修斯。' : '…No soul alive knows that secret save you. Eurycleia’s eyes were true—welcome home, Odysseus.'],
      ]),
      m14SirenCheck,
    )
    g.chain(
      g.port(m14SirenCheck, 'hasLore'),
      g.say('od-m14-siren-say', [
        [E.odysseus, zh ? '长夜漫漫，我还要把绑在桅杆上听到的塞壬之歌，一字一句讲给你听。' : 'And through this long night, I will tell you every word of the Sirens’ song I heard lashed to the mast.'],
      ]),
      g.act('od-m14-end-lore', story(zh ? '归乡终章' : 'Home at Last', zh ? '二十年征战与漂泊画上句点，伊萨卡的灯火重新点亮。' : 'Twenty years of war and wandering close as Ithaca’s hearth burns bright again.')),
    )
    g.chain(
      g.port(m14SirenCheck, 'else'),
      g.act('od-m14-end-plain', story(zh ? '归乡终章' : 'Home at Last', zh ? '二十年征战与漂泊画上句点，夫妻重聚于活橄榄树婚床之畔。' : 'Twenty years of war and wandering close in reunion beside the olive-tree bed.')),
    )

    return g.build()
  }

  // -------------------------------------------------------------------------
  // 2. Side 1: od-side-crew (船员之心: c1 -> c2 -> c3 -> c4)
  // -------------------------------------------------------------------------
  const buildCrewGraph = () => {
    const g = scenarioGraph()

    const c1 = g.wait('od-c1', {
      missed: {
        label: zh ? '错过风袋值守' : 'Missed wind-bag watch',
        value: enters(E.odysseus, 'od-area-aeaea-dock', {
          conditions: { mode: 'all', conditions: [{ type: 'stage-status', scenarioId: 'od-main-nostos', stageId: 'od-m5', status: 'active' }] },
        }),
      },
      watch: {
        label: zh ? '安排轮班守住风袋' : 'Set watch on the wind-bag',
        value: talkTo(E.odysseus, E.eurylochus, {
          conditions: {
            mode: 'all',
            conditions: [
              { type: 'in-area', entityId: E.odysseus, areaId: 'od-area-ship-deck' },
              { type: 'stage-status', scenarioId: 'od-main-nostos', stageId: 'od-m4', status: 'active' },
            ],
          },
        }),
      },
    }, { title: zh ? '守住风袋' : 'Guard the Wind-Bag', description: zh ? '在黑船甲板上与欧律洛科斯商议轮班守住风神皮袋。' : 'Speak with Eurylochus on deck to set a watch over the wind-bag.' })

    const c2 = g.wait('od-c2', {
      missed: {
        label: zh ? '错过唤醒埃尔佩诺尔' : 'Left Elpenor behind',
        value: enters(E.odysseus, 'od-area-siren-dock', {
          conditions: { mode: 'all', conditions: [{ type: 'stage-status', scenarioId: 'od-main-nostos', stageId: 'od-m7', status: 'active' }] },
        }),
      },
      wake: {
        label: zh ? `唤醒醉卧${sleepSpot}的埃尔佩诺尔` : eastGallery ? 'Wake Elpenor in the east gallery' : 'Wake Elpenor on the roof',
        value: talkTo(E.odysseus, E.elpenor, {
          conditions: {
            mode: 'all',
            conditions: [
              { type: 'in-area', entityId: E.odysseus, areaId: 'od-area-aeaea-palace' },
              { type: 'stage-status', scenarioId: 'od-main-nostos', stageId: 'od-m5', status: 'completed' },
              { type: 'stage-status', scenarioId: 'od-main-nostos', stageId: 'od-m6', status: 'locked' },
            ],
          },
        }),
      },
    }, {
      title: zh ? '唤醒埃尔佩诺尔' : 'Wake Elpenor',
      description: eastGallery
        ? (zh ? '到喀耳刻宫殿一层的东廊唤醒埃尔佩诺尔。' : 'Wake Elpenor in the ground-floor east gallery of Circe’s palace.')
        : (zh ? '启航前往冥府前，去喀耳刻宫殿唤醒醉卧的埃尔佩诺尔。' : 'Wake Elpenor at Circe’s palace before sailing for the Underworld.'),
    })

    const c3 = g.wait('od-c3', {
      missed: {
        label: zh ? '前往太阳神牧场' : 'Head to Thrinacia Pasture',
        value: enters(E.odysseus, 'od-area-thrinacia-pasture', {
          conditions: { mode: 'all', conditions: [{ type: 'stage-status', scenarioId: 'od-main-nostos', stageId: 'od-m9', status: 'active' }] },
        }),
      },
      bind: {
        label: zh ? '令船员将自己绑上桅杆' : 'Have crew lash you to the mast',
        value: talkTo(E.odysseus, E.eurylochus, {
          conditions: {
            mode: 'all',
            conditions: [
              { type: 'in-area', entityId: E.odysseus, areaId: 'od-area-siren-dock' },
              { type: 'stage-status', scenarioId: 'od-main-nostos', stageId: 'od-m7', status: 'active' },
            ],
          },
        }),
      },
    }, {
      title: zh ? '绑上桅杆' : 'Bound to the Mast',
      description: sirenDeck
        ? (zh ? '在码头与欧律洛科斯约定：等走到黑船桅杆旁，再用粗绳绑住你。' : 'Agree with Eurylochus at the dock: he’ll tie the rope when you reach the Black Ship’s mast.')
        : (zh ? '在塞壬码头与欧律洛科斯交谈，下令将你绑在桅杆上以亲听塞壬歌声。' : 'At Siren Reef dock, instruct Eurylochus to bind you to the mast.'),
    })

    const c4 = g.wait('od-c4', {
      oath: {
        label: zh ? '劝服船员立誓不碰神牛' : 'Swear oath to spare the cattle',
        value: talkTo(E.odysseus, E.eurylochus, {
          conditions: {
            mode: 'all',
            conditions: [
              { type: 'in-area', entityId: E.odysseus, areaId: 'od-area-thrinacia-pasture' },
              { type: 'stage-status', scenarioId: 'od-main-nostos', stageId: 'od-m9', status: 'active' },
            ],
          },
        }),
      },
    }, { title: zh ? '饥饿的誓言' : 'Oath of Hunger', description: zh ? '在太阳神牧场与欧律洛科斯交谈，凭一路积累的威信劝服船员绝不伤害赫利俄斯的神牛。' : 'Speak with Eurylochus in Thrinacia’s pasture to persuade the crew to spare Helios’s cattle.' })

    // S12 deterministic oath check
    const c4Check = g.check('od-c4-check', {
      charybdisLoss: {
        label: zh ? '南航道惨败·军心崩溃' : 'Morale shattered by Charybdis',
        value: [hasClue(E.odysseus, 'od-clue-charybdis-loss')],
      },
      cleanOath: {
        label: zh ? '未失众心·守誓成功' : 'Unbroken trust · Oath kept',
        value: {
          mode: 'any',
          negate: true,
          conditions: [hasClue(E.odysseus, 'od-clue-poseidon-wrath'), hasClue(E.odysseus, 'od-clue-bag-opened')],
        },
      },
      redeemedOath: {
        label: zh ? '同舟补救·守誓成功' : 'Redeemed leadership · Oath kept',
        value: [hasClue(E.odysseus, 'od-clue-bag-watch'), hasClue(E.odysseus, 'od-clue-elpenor-safe')],
      },
    }, { title: zh ? '守誓判定（S12）' : 'Deterministic Oath Check' })

    g.chain(g.start('od-crew-start'), c1)
    g.link(g.port(c1, 'missed'), c2)
    g.chain(
      g.port(c1, 'watch'),
      g.say('od-c1-say', [
        [E.odysseus, zh ? '欧律洛科斯，袋里不是财宝，是风神封住的飓风！咱们两人轮班看紧它，谁也不许解绳。' : 'Eurylochus, there is no gold inside—only storm winds! Let us take turns watching it so no hand touches the cord.'],
        [E.eurylochus, edition === 'expanded'
          // The watch is a crew agreement. No one walks to the mast in this beat.
          ? (zh ? '明白了。轮班的事交给我，谁也不许碰绳结。' : 'Understood, my king. I’ll make sure no one unties it.')
          : (zh ? '原来如此！有国王坦诚相告，我这就守在桅杆旁。' : 'Then I will guard it myself beside the mast, my king!'), zh ? 3.5 : 9],
      ]),
      g.acts('od-c1-act', [
        grantOdClue('od-clue-bag-watch', '已与欧律洛科斯安排轮班看守风神皮袋。', 'Set a watch with Eurylochus over the bag of winds.', ['风袋值守']),
        trustDelta(10, '坦诚安排风袋值守', 'Set honest watch on the wind-bag'),
      ]),
      c2,
    )

    g.link(g.port(c2, 'missed'), c3)
    g.chain(
      g.port(c2, 'wake'),
      g.say('od-c2-say', [
        [E.odysseus, zh ? `埃尔佩诺尔，快醒醒！别在${sleepSpot}贪睡，船队马上就要扬帆了！` : eastGallery ? 'Elpenor, wake up! Come out of the east gallery. We sail at once!' : 'Elpenor, wake up! Step down from that roof—we sail at once!'],
        [E.elpenor, eastGallery
          ? (zh ? '哎呀！多谢国王叫醒我，差点睡过了启航时辰！' : 'Thank you, my king! I nearly slept through the call to set sail!')
          : (zh ? '哎呀！多谢国王叫醒我，差点一脚踩空摔下去！' : 'Ah! Thank you, my king—I nearly stepped right off the edge!')],
      ]),
      g.acts('od-c2-act', [
        grantOdClue('od-clue-elpenor-safe',
          eastGallery ? '启航前及时唤醒了醉卧东廊的埃尔佩诺尔。' : '启航前及时唤醒了醉卧喀耳刻宫顶的埃尔佩诺尔。',
          eastGallery ? 'Woke Elpenor in the east gallery before departure.' : 'Woke Elpenor safely on Circe’s palace roof before departure.', ['救埃尔佩诺尔']),
        { type: 'join-party', entityId: E.elpenor, leaderId: E.odysseus, partyName, status: 'active' },
        trustDelta(10, '及时救下年轻水手埃尔佩诺尔', eastGallery ? 'Saved young Elpenor in the east gallery' : 'Saved young Elpenor on Circe’s roof'),
      ]),
      c3,
    )

    g.link(g.port(c3, 'missed'), c4)
    g.chain(
      g.port(c3, 'bind'),
      g.say('od-c3-say', [
        [E.odysseus, sirenDeck
          ? (zh ? '先把蜂蜡和粗绳备好。等我走到桅杆旁，你们再塞紧耳朵，把我绑牢。我若喊松绑，就把绳扣勒得更紧！' : 'Have the wax and rope ready. Once I reach the mast, stop your ears and lash me tight. If I beg for release, bind me tighter!')
          : (zh ? '用蜂蜡塞紧你们的耳朵，再拿粗绳把我绑死在桅杆上——若我喊着松绑，就把绳扣勒得更紧！' : 'Stop your ears with beeswax and lash me tight to the mast—if I beg for release, bind me tighter!')],
      ]),
      g.act('od-c3-clue', grantOdClue('od-clue-bound-mast',
        sirenDeck ? '船员备好了粗绳，等你走到桅杆旁才绑。' : '已下令船员在塞壬礁前将自己牢牢绑在桅杆上。',
        sirenDeck ? 'The crew have the rope ready and will bind you when you reach the mast.' : 'Ordered the crew to bind you to the mast before Siren Reef.',
        ['绑上桅杆'])),
      c4,
    )

    g.chain(g.port(c4, 'oath'), c4Check)

    const oathSuccess = g.chain(
      g.say('od-c4-ok-say', [
        [E.eurylochus, zh ? '一路走来您从未辜负兄弟们。提瑞西阿斯的预言我们记下了——全船立誓，绝不碰太阳神的神牛！回码头启航！' : 'You have kept faith with us all the way. We remember Tiresias’s warning—we swear not to touch Helios’s cattle! Back to the dock!'],
      ]),
      g.act('od-c4-ok-clue', grantOdClue('od-clue-cattle-oath', '全体船员发誓绝不伤害赫利俄斯的神牛，随时可回码头启航。', 'The crew swore not to touch Helios’s sacred cattle.', ['守誓'])),
    )
    void oathSuccess
    g.link(g.port(c4Check, 'cleanOath'), 'od-c4-ok-say')
    g.link(g.port(c4Check, 'redeemedOath'), 'od-c4-ok-say')

    const oathRefuse = g.chain(
      g.say('od-c4-fail-say', [
        [E.eurylochus, zh ? '饿死在荒岛上和葬身大海有什么两样？弟兄们，先宰一头白牛填饱肚子再说！' : 'Starving on a barren shore is worse than drowning! Mates, take a cow before we waste away!'],
      ]),
      g.act('od-c4-fail-cmd', { type: 'issue-command', entityId: E.eurylochus, command: { type: 'attack', target: { kind: 'entity', id: E.cattle1 } } }),
    )
    void oathRefuse
    g.link(g.port(c4Check, 'charybdisLoss'), 'od-c4-fail-say')
    g.link(g.port(c4Check, 'else'), 'od-c4-fail-say')

    return g.build()
  }

  // -------------------------------------------------------------------------
  // 3. Side 2: od-side-gods (众神: h1-woods -> h1 -> h2)
  // -------------------------------------------------------------------------
  const buildGodsGraph = () => {
    const g = scenarioGraph()

    const h1Woods = g.wait('od-h1-woods', {
      enter: {
        label: zh ? '踏入喀耳刻橡树林' : 'Enter Aeaea’s oak woods',
        value: enters(E.odysseus, 'od-area-aeaea-woods', {
          conditions: { mode: 'all', conditions: [{ type: 'stage-status', scenarioId: 'od-main-nostos', stageId: 'od-m5', status: 'active' }] },
        }),
      },
    }, { title: zh ? '橡树林异变' : 'Enchantment in the Woods', description: zh ? '从喀耳刻岛码头南下步入橡树林寻找失踪的先遣水手。' : 'Walk south from the dock into Aeaea’s oak woods to search for the scouts.' })

    const h1 = g.wait('od-h1', {
      moly: {
        label: zh ? '向赫耳墨斯求取魔草' : 'Receive moly from Hermes',
        value: talkTo(E.odysseus, E.hermes, {
          conditions: { mode: 'all', conditions: [{ type: 'in-area', entityId: E.odysseus, areaId: 'od-area-aeaea-woods' }] },
        }),
      },
    }, { title: zh ? '赫耳墨斯的草药' : 'Hermes’s Herb Moly', description: zh ? '在橡树林中与神使赫耳墨斯交谈，取得能破喀耳刻魔药的草药 moly。' : 'Speak with Hermes in the woods to obtain the herb moly against Circe’s spell.' })

    const h2 = g.wait('od-h2', {
      decree: {
        label: zh ? '赫耳墨斯传达宙斯旨意' : 'Hermes brings Zeus’s decree',
        value: enters(E.odysseus, 'od-area-ogygia-shore', {
          conditions: { mode: 'all', conditions: [{ type: 'stage-status', scenarioId: 'od-main-nostos', stageId: 'od-m10', status: 'active' }] },
        }),
      },
    }, { title: zh ? '宙斯的旨意' : 'Decree of Zeus', description: zh ? '漂落卡吕普索岛后，赫耳墨斯将奉宙斯旨意降临浅滩。' : 'On Ogygia’s shore, Hermes arrives with Zeus’s command to release Odysseus.' })

    g.chain(g.start('od-gods-start'), h1Woods)
    g.chain(
      g.port(h1Woods, 'enter'),
      g.acts('od-h1-swine', [
        { type: 'set-definition', entityId: E.polites, definitionId: 'swine', healthMode: 'keep-ratio' },
        { type: 'set-definition', entityId: E.sailor4, definitionId: 'swine', healthMode: 'keep-ratio' },
        { type: 'leave-party', entityId: E.polites },
        { type: 'leave-party', entityId: E.sailor4 },
        teleportPoint(E.polites, 52, -24, { suppressAreaEvents: true }),
        teleportPoint(E.sailor4, 52, -24, { suppressAreaEvents: true, animation: cut(1.6, ['spark', 'fade'], ['mist', 'fade']) }),
        story(zh ? '先遣水手中咒变猪' : 'Scouts Turned to Swine', zh ? '橡树林深处传来惊呼——波利忒斯与水手丁误饮喀耳刻的魔药，被变成了猪关进东侧猪圈！' : 'Polites and a shipmate drank Circe’s draft and were turned into swine inside her eastern sty!'),
      ]),
      h1,
    )
    g.chain(
      g.port(h1, 'moly'),
      g.say('od-h1-say', [
        [E.hermes, zh ? '停步，奥德修斯！单枪匹马闯进喀耳刻的宫殿只会被她变成猪。拿好这株黑根白花的草药 moly，她便奈何你不得。' : 'Halt, Odysseus! Enter Circe’s palace empty-handed and you will share their sty. Take this herb moly—her draft will fail against you.'],
      ]),
      g.acts('od-h1-act', [
        grantOdClue('od-clue-moly', '赫耳墨斯所赠的黑根白花魔草 moly，可免疫喀耳刻的变猪魔药。', 'Hermes’s herb moly rendering you immune to Circe’s magic.', ['魔草']),
        story(zh ? '神使赠药' : 'Gift of Moly', zh ? '揣好草药 moly，现在可以放心前往东北宫殿面见喀耳刻了。' : 'With moly in hand, you can confront Circe safely in her palace.'),
      ]),
      g.delay('od-h1-hide-d', 4),
      g.act('od-h1-hide', hide({ kind: 'entity', id: E.hermes })),
      h2,
    )
    g.chain(
      g.port(h2, 'decree'),
      // Only one relocation cue is displayed at a time. Let the landfall finish
      // before revealing Hermes, and let his entrance finish before he speaks.
      g.delay('od-h2-shipwreck-arrival', ogygiaLandfall.durationSeconds),
      g.act('od-h2-show-2', show({ kind: 'entity', id: E.hermes })),
      g.act('od-h2-show-1', teleportPoint(E.hermes, -20, 21, { suppressAreaEvents: true, animation: hermesDescent })),
      g.delay('od-h2-hermes-arrival', hermesDescent.durationSeconds),
      g.say('od-h2-say', [
        [E.hermes, zh ? '卡吕普索，我奉宙斯之命前来：放奥德修斯回乡，他命中注定要再见亲人与故土。' : 'Calypso, Zeus commands you to release Odysseus; his fate lies in Ithaca, not here.', { listenerId: E.calypso }],
        [E.calypso, zh ? '神意难违……奥德修斯，我会把木筏备在西南浅滩；但若你愿步入岩洞留下，不死与永恒青春仍在等你。' : 'So be it… I’ll have a raft ready for you in the southwest shallows, Odysseus. Yet immortality remains yours if you enter my cave.', { listenerId: E.odysseus }],
      ]),
      g.acts('od-h2-clues', [
        grantOdClue('od-clue-hermes-decree', '宙斯命赫耳墨斯传旨：允许奥德修斯造筏离开卡吕普索岛。', 'Zeus’s decree allowing Odysseus to depart Ogygia by raft.', ['宙斯旨意']),
        grantOdClue('od-clue-calypso-offer', '卡吕普索许诺：若步入岩洞长留，可赐不死与永恒青春。', 'Calypso’s promise of immortality if Odysseus stays in her cave.', ['永生许诺']),
      ]),
      g.delay('od-h2-raft-d', 6),
      g.act('od-h2-raft', show({ kind: 'structure', id: 'struct-ogygia-raft' })),
    )

    return g.build()
  }

  // -------------------------------------------------------------------------
  // 4. Side 3: od-side-poseidon (海神之怒: p1 -> p2)
  // -------------------------------------------------------------------------
  const buildPoseidonGraph = () => {
    const g = scenarioGraph()

    const p1 = g.wait('od-p1', {
      missed: {
        label: zh ? '悄然离岛未夸口' : 'Sailed away silently',
        value: enters(E.odysseus, 'od-area-aeolia-hall', {
          conditions: { mode: 'all', conditions: [{ type: 'stage-status', scenarioId: 'od-main-nostos', stageId: 'od-m3', status: 'active' }] },
        }),
      },
      boast: {
        label: zh ? '向独眼巨人报出真名夸口' : 'Boast your true name to Polyphemus',
        value: talkTo(E.odysseus, E.polyphemus, {
          conditions: {
            mode: 'all',
            conditions: [
              { type: 'in-area', entityId: E.odysseus, areaId: 'od-area-cyclops-shore' },
              { type: 'stage-status', scenarioId: 'od-main-nostos', stageId: 'od-m2', status: 'completed' },
              hasClue(E.odysseus, 'od-clue-nobody'),
            ],
          },
        }),
      },
    }, { title: zh ? '洞外夸口' : 'Boast on the Shore', description: zh ? '逃出洞穴后若向海滩上的巨人报出真名，将招来海神波塞冬的震怒。' : 'Boasting your real name to Polyphemus on the beach calls down Poseidon’s curse.' })

    const p2 = g.wait('od-p2', {
      storm: {
        label: zh ? '海峡西口遭海神风暴' : 'Poseidon’s storm hits the strait',
        value: enters(E.odysseus, 'od-area-strait-west', {
          conditions: { mode: 'all', conditions: [hasClue(E.odysseus, 'od-clue-poseidon-wrath')] },
        }),
      },
    }, { title: zh ? '海神风暴' : 'Storm of Poseidon', description: zh ? '海神的诅咒在海峡西口化作狂涛重创奥德修斯。' : 'Poseidon’s wrath strikes at the western mouth of the strait.' })

    g.chain(g.start('od-pos-start'), p1)
    g.chain(
      g.port(p1, 'boast'),
      g.say('od-p1-say', [
        [E.odysseus, zh ? '独眼巨人听好了！若有人问是谁刺瞎了你，就说是伊萨卡的奥德修斯！' : 'Hear me, Cyclops! If anyone asks who blinded you, say it was Odysseus of Ithaca!'],
        [E.polyphemus, zh ? '父神波塞冬啊，听我祈祷！莫让这奥德修斯轻易归乡，教他失尽同伴、历尽苦难！' : 'Hear me, Father Poseidon! Curse Odysseus of Ithaca—let him lose his crew and suffer long at sea!'],
      ]),
      g.acts('od-p1-act', [
        grantOdClue('od-clue-poseidon-wrath', '向波吕斐摩斯报出真名，招来海神波塞冬的诅咒。', 'Revealed your true name to Polyphemus, drawing Poseidon’s wrath.', ['海神之怒']),
        trustDelta(-15, '鲁莽夸口招致海神诅咒', 'Reckless boast drew Poseidon’s wrath'),
        { type: 'set-health', entityId: E.odysseus, mode: 'damage', value: 30 },
      ]),
      p2,
    )
    // p1 'missed' has no outgoing edge -> ends od-side-poseidon cleanly
    g.chain(
      g.port(p2, 'storm'),
      g.acts('od-p2-act', [
        { type: 'set-health', entityId: E.odysseus, mode: 'damage', value: 40 },
        story(zh ? '海神风暴' : 'Tempest of Poseidon', zh ? '波塞冬掀起的狂涛猛击黑船，奥德修斯负伤，前路斯库拉北航道愈加凶险！' : 'Poseidon’s storm slams the ship, wounding Odysseus and making Scylla’s cliff doubly lethal!'),
      ]),
    )

    return g.build()
  }

  // -------------------------------------------------------------------------
  // 5. Side 4: od-side-ithaca (伊萨卡之家: t1 -> t2 -> t3 -> t4)
  // -------------------------------------------------------------------------
  const buildIthacaGraph = () => {
    const g = scenarioGraph()

    const t1 = g.wait('od-t1', {
      hut: {
        label: zh ? '造访牧猪人欧迈俄斯庄院' : 'Visit Eumaeus’s stead',
        value: enters(E.odysseus, 'od-area-eumaeus-hut', {
          conditions: { mode: 'all', conditions: [{ type: 'stage-status', scenarioId: 'od-main-nostos', stageId: 'od-m11', status: 'completed' }] },
        }),
      },
    }, { title: zh ? '牧猪人的茅屋' : 'Eumaeus’s Stead', description: zh ? '乔装乞丐后前往南方欧迈俄斯的庄院打听宫中消息并等候儿子归来。' : 'Visit Eumaeus’s stead in disguise to learn of the palace and meet Telemachus.' })

    const t2 = g.wait('od-t2', {
      reunite: { label: zh ? '与忒勒马科斯父子相认' : 'Reveal yourself to Telemachus', value: talkTo(E.odysseus, E.telemachus) },
    }, { title: zh ? '父子相认' : 'Father & Son Reunited', description: zh ? '在庄院与归来的忒勒马科斯交谈，父子相认共商夺宫大计。' : 'Speak with Telemachus at the stead to reveal your identity and plan the reckoning.' })

    const t3 = g.wait('od-t3', {
      scar: {
        label: zh ? '在正厅与老奶妈欧律克勒亚交谈' : 'Speak with Nurse Eurycleia',
        value: talkTo(E.odysseus, E.eurycleia, {
          conditions: { mode: 'all', conditions: [{ type: 'in-area', entityId: E.odysseus, areaId: 'od-area-ithaca-hall' }] },
        }),
      },
    }, { title: zh ? '老奶妈的认疤' : 'Eurycleia Recognizes the Scar', description: zh ? '潜入伊萨卡王宫正厅与忠心老奶妈欧律克勒亚交谈。' : 'Enter Ithaca’s Great Hall and speak with old nurse Eurycleia.' })

    const t4 = g.wait('od-t4', {
      contest: {
        label: zh ? '向佩涅罗珀请开弓赛' : 'Speak with Penelope in her chamber',
        value: talkTo(E.odysseus, E.penelope, {
          conditions: {
            mode: 'all',
            conditions: [
              { type: 'in-area', entityId: E.odysseus, areaId: 'od-area-penelope-chamber' },
              { type: 'definition', entityId: E.odysseus, definitionId: 'wanderer-beggar' },
            ],
          },
        }),
      },
    }, { title: zh ? '佩涅罗珀的弓赛' : 'Penelope’s Bow Contest', description: zh ? '以乞丐身份步入东南寝宫拜见佩涅罗珀，触发十二把斧开弓大赛。' : 'Visit Penelope in her chamber while disguised as a beggar to begin the bow contest.' })

    const t1ArriveWait = g.wait('od-t1-arrive-wait', {
      arrive: { label: zh ? '忒勒马科斯归来' : 'Telemachus arrives', value: afterSeconds(10) },
    }, { title: zh ? '等候忒勒马科斯' : 'Awaiting Telemachus' })

    g.chain(g.start('od-ithaca-start'), t1)
    g.chain(
      g.port(t1, 'hut'),
      g.say('od-t1-say', [
        [E.eumaeus, zh ? '远来的老丈请坐！寒舍虽陋，热酒与烤肉管够——只是可惜我的老主人奥德修斯至今未归啊。' : 'Sit and share my hearth, old wanderer! If only my true master Odysseus were alive to see his hall again.'],
      ]),
      g.act('od-t1-rel', { type: 'adjust-relationship', fromId: E.eumaeus, toId: E.odysseus, affinityDelta: 20, reason: zh ? '热情款待乔装的国王' : 'Welcomed the disguised king' }),
      t1ArriveWait,
    )
    g.chain(
      g.port(t1ArriveWait, 'arrive'),
      g.acts('od-t1-show-son', [
        show({ kind: 'entity', id: E.telemachus }),
        // The centre of the entire shore lies outside the farm. Wait for
        // recognition at the cottage before going to the gate.
        { type: 'issue-command', entityId: E.telemachus, command: edition === 'expanded'
          ? { type: 'guard', target: { kind: 'waypoint', id: 'point:12,0.4,35' } }
          : { type: 'move', target: { kind: 'structure', id: 'struct-ithaca-shore' } } },
      ]),
      t2,
    )

    const t2RevertWait = g.wait('od-t2-revert-wait', {
      revert: { label: zh ? '重披乞丐伪装' : 'Resume beggar guise', value: afterSeconds(8) },
    }, { title: zh ? '恢复伪装计时' : 'Disguise Restore Timer' })
    const t2End = g.chain(
      g.port(t2, 'reunite'),
      g.act('od-t2-hero', { type: 'set-definition', entityId: E.odysseus, definitionId: 'wanderer-hero', healthMode: 'keep-ratio' }),
      g.say('od-t2-say', [
        [E.odysseus, zh ? '忒勒马科斯，孩子，我就是你苦寻的父亲！先忍耐片刻，等我再披回乞丐衣衫潜入王宫，咱们里应外合！' : 'Telemachus, my son—I am your father! Hold steady; I shall resume the beggar’s rags and enter the palace!'],
        [E.telemachus, zh ? '父亲……您真的回来了！孩儿随时听候号令！' : 'Father… you are truly home! I stand ready at your word!'],
      ]),
      g.act('od-t2-clue', grantOdClue('od-clue-son-reunited', '在牧猪人庄院与儿子忒勒马科斯父子相认。', 'Reunited with your son Telemachus at Eumaeus’s stead.', ['父子相认'])),
      ...(edition === 'expanded' ? [g.act('od-t2-gate', {
        type: 'issue-command', entityId: E.telemachus, command: { type: 'guard', target: { kind: 'waypoint', id: 'point:22,0.4,27' } },
      })] : []),
    )
    // Parallel: advance to t3 immediately while restoring beggar guise after 8s!
    g.link(t2End, t2RevertWait, t3)
    g.chain(
      g.port(t2RevertWait, 'revert'),
      g.act('od-t2-beggar', { type: 'set-definition', entityId: E.odysseus, definitionId: 'wanderer-beggar', healthMode: 'keep-ratio' }),
    )

    g.chain(
      g.port(t3, 'scar'),
      g.say('od-t3-say', [
        [E.eurycleia, zh ? '这道猎野猪留下的旧疤……天啊，您是老主人！放心，老奴就算咬碎牙也绝不泄露半句！' : 'That old boar-hunt scar… Gods above, it is you, my master! My lips are sealed as stone!'],
      ]),
      g.act('od-t3-clue', grantOdClue('od-clue-scar', '忠心老奶妈欧律克勒亚认出旧疤并立誓保守秘密。', 'Nurse Eurycleia recognized the boar-hunt scar and vowed silence.', ['认疤'])),
      t4,
    )

    g.chain(
      g.port(t4, 'contest'),
      g.say('od-t4-say', [
        [E.penelope, zh ? '昨夜我梦见雄鹰啄散二十只家鹅……今日便宣布开弓大赛：谁能拉开奥德修斯的神弓一箭穿过十二把斧，我就嫁给谁！' : 'Last night I dreamed an eagle scattered twenty geese… Today I proclaim the contest: whoever strings Odysseus’s bow and shoots through twelve axes wins my hand!'],
      ]),
      g.acts('od-t4-act', [
        grantOdClue('od-clue-bow-contest', '佩涅罗珀宣布举办十二把斧开弓大赛，正厅靶道已摆好。', 'Penelope proclaimed the twelve-axe bow contest in the Great Hall.', ['开弓比赛']),
        show({ kind: 'structure', id: 'struct-axe-line' }),
      ]),
    )

    return g.build()
  }

  const allCast = Object.values(E)

  return [
    {
      id: 'od-main-nostos',
      assetId: 'scenario-odyssey-nostos',
      title: zh ? '归乡' : 'Nostos · The Road Home',
      description: zh
        ? '主线剧情：自特洛伊扬帆，历经独眼巨人、风神岛、喀耳刻、冥府、塞壬礁、双妖海峡与太阳神岛重返伊萨卡，含 5 个终局结局。'
        : 'Main quest: sail from Troy across twelve mythical islands back to Ithaca, culminating in 5 distinct endings.',
      enabled: true,
      priority: 100,
      campaignId: ODYSSEY_CAMPAIGN_ID,
      castEntityIds: allCast,
      areas: buildOdysseyAreas(locale, edition),
      processedEventIds: [],
      claimedEventIds: [],
      authoringVersion: 9,
      graph: buildMainGraph(),
    },
    {
      id: 'od-side-crew',
      assetId: 'scenario-odyssey-nostos',
      title: zh ? '船员之心' : 'Heart of the Crew',
      description: zh ? '看守风袋、唤醒埃尔佩诺尔、绑上桅杆与太阳神岛守誓，决定船员能否随你活着归乡。' : 'Guard the wind-bag, save Elpenor, brave the Sirens, and hold the crew’s oath on Thrinacia.',
      enabled: true,
      priority: 90,
      campaignId: ODYSSEY_CAMPAIGN_ID,
      castEntityIds: [E.odysseus, E.eurylochus, E.elpenor, E.cattle1],
      processedEventIds: [],
      claimedEventIds: [],
      authoringVersion: 9,
      graph: buildCrewGraph(),
    },
    {
      id: 'od-side-gods',
      assetId: 'scenario-odyssey-nostos',
      title: zh ? '众神的指引' : 'Guidance of the Gods',
      description: zh ? '赫耳墨斯在橡树林赠予魔草 moly，并于卡吕普索岛传达宙斯的放行旨意。' : 'Hermes grants moly in Aeaea’s woods and delivers Zeus’s decree on Ogygia.',
      enabled: true,
      priority: 85,
      campaignId: ODYSSEY_CAMPAIGN_ID,
      castEntityIds: [E.odysseus, E.hermes, E.calypso, E.polites, E.sailor4],
      processedEventIds: [],
      claimedEventIds: [],
      authoringVersion: 9,
      graph: buildGodsGraph(),
    },
    {
      id: 'od-side-poseidon',
      assetId: 'scenario-odyssey-nostos',
      title: zh ? '海神之怒' : 'Wrath of Poseidon',
      description: zh ? '若向独眼巨人报出真名夸口，波塞冬将在海峡西口掀起致命风暴。' : 'Boasting your real name to Polyphemus summons Poseidon’s tempest at the strait.',
      enabled: true,
      priority: 82,
      campaignId: ODYSSEY_CAMPAIGN_ID,
      castEntityIds: [E.odysseus, E.polyphemus, E.eurylochus],
      processedEventIds: [],
      claimedEventIds: [],
      authoringVersion: 9,
      graph: buildPoseidonGraph(),
    },
    {
      id: 'od-side-ithaca',
      assetId: 'scenario-odyssey-nostos',
      title: zh ? '伊萨卡之家' : 'House of Ithaca',
      description: zh ? '造访忠仆欧迈俄斯、父子相认、老奶妈认疤并促成佩涅罗珀的十二把斧开弓大赛。' : 'Reunite with Eumaeus, Telemachus, Eurycleia, and Penelope to set the bow contest in motion.',
      enabled: true,
      priority: 80,
      campaignId: ODYSSEY_CAMPAIGN_ID,
      castEntityIds: [E.odysseus, E.eumaeus, E.telemachus, E.eurycleia, E.penelope],
      processedEventIds: [],
      claimedEventIds: [],
      authoringVersion: 9,
      graph: buildIthacaGraph(),
    },
  ]
}

const groundOdysseyEntitiesOnFloorPlates = (entities: WorldEntity[], bricks: PlacedBrick[]): WorldEntity[] => {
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

export const createOdysseyScenario = (
  locale: Locale = 'zh-CN', edition: OdysseyEdition = 'expanded', troy: OdysseyEdition = edition,
  firstPassage: 'voyage' | 'static' = 'voyage',
): WorldScenarioAsset => {
  const zh = locale === 'zh-CN'
  const plan = buildOdysseyMapPlan(locale, edition, troy)
  const sailsFromTroy = firstPassage === 'voyage' && edition === 'expanded' && troy === 'expanded'
  const entities = groundOdysseyEntitiesOnFloorPlates(buildOdysseyCast(locale, sailsFromTroy, edition), plan.bricks)
  const E = ODYSSEY_ENTITY_IDS
  if (edition === 'expanded') {
    // Random social visits used to pull the nurse/queen outside their
    // required areas and leave suitors blocking the chamber arch.
    const posts = new Set<string>([
      E.eumaeus, E.philoetius, E.telemachus, E.eurycleia, E.penelope,
      E.antinous, E.eurymachus, E.amphinomus, E.ctesippus, E.agelaus, E.leodes, E.melanthius,
    ])
    if (sailsFromTroy) posts.add(E.aeolus)
    for (const entity of entities) {
      if (posts.has(entity.id)) entity.autonomy.holdPositionWhenIdle = true
      if (entity.id === E.odysseus) entity.autonomy.longPlayerRoutes = true
    }
  }
  const voyage = sailsFromTroy
    ? createTroyVoyage(plan, [E.odysseus, ...odysseyCrew(E)]) : undefined
  const rails = voyage ? plan.bricks.filter(brick => brick.id.startsWith(COVE_RAIL + '-')).map(brick => brick.id) : []
  const [mainScenario, ...additionalScenarios] = buildOdysseyStorylines(locale, edition, rails)

  const world: WorldState = {
    ...createEmptyWorldState(plan.id),
    paused: true,
    randomSeed: 7500,
    ...(voyage && { voyage }),
    entities,
    hiddenTargets: [
      { kind: 'structure', id: 'struct-ogygia-raft' },
      { kind: 'structure', id: 'struct-axe-line' },
      { kind: 'entity', id: E.elpenorShade },
      { kind: 'entity', id: E.athena },
      { kind: 'entity', id: E.telemachus },
    ],
    narrative: {
      processedEventIds: [],
      memoriesByEntityId: {},
      cluesByEntityId: {},
      directorTurns: [],
      relationshipsByEntityId: {
        [E.eurylochus]: { [E.odysseus]: makeRelationship(E.odysseus, { affinity: 20, trust: 20 }) },
        [E.polites]: { [E.odysseus]: makeRelationship(E.odysseus, { affinity: 55, trust: 60 }) },
        [E.penelope]: { [E.odysseus]: makeRelationship(E.odysseus, { affinity: 80, trust: 75 }) },
        [E.telemachus]: { [E.odysseus]: makeRelationship(E.odysseus, { affinity: 60, trust: 60 }) },
        [E.eumaeus]: { [E.odysseus]: makeRelationship(E.odysseus, { affinity: 50, trust: 65 }) },
        [E.antinous]: { [E.odysseus]: makeRelationship(E.odysseus, { affinity: -60, hostility: 70 }) },
      },
      stories: [{
        id: 'od-opening-chapter',
        title: zh ? '第 1 章 · 特洛伊海岸' : 'Chapter 1 · Shore of Troy',
        body: zh
          ? '十年木马攻城终告落幕，搁浅的黑船已修缮完毕。先与身旁的副手欧律洛科斯交谈，集结八名伊萨卡水手扬帆归乡。'
          : 'Ten years at Troy have ended and the black ship is ready. Speak with Eurylochus to muster all eight Ithacan sailors and embark for home.',
        createdAtSeconds: 0,
        eventIds: [],
        characterIds: [E.odysseus, E.eurylochus, E.polites],
        chapterNumber: 1,
        source: 'local',
      }],
    },
  }

  return {
    id: 'scenario-odyssey-nostos',
    title: zh ? '奥德赛：归乡之路' : 'The Odyssey: Road Home',
    category: zh ? '剧情场景' : 'Story Scene',
    description: zh
      ? '大型群岛航行剧情场景：12 座封闭乐高孤岛与 3 处机关、37 名具名角色、5 条战役联动节点图剧情线与 5 个结局，包含动态船员减员、乔装变身与确定性守誓路线。'
      : 'Epic archipelago story campaign featuring 12 enclosed LEGO islands, 3 mechanisms, 37 named characters, 5 linked node-graph storylines, crew attrition, transformations, and 5 endings.',
    plan,
    world,
    scenario: mainScenario,
    additionalScenarios,
  }
}
