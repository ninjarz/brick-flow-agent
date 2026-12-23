import { journeyWestBanishmentNarration } from './journeyWestBanishmentStory'
/**
 * Deterministic LEGO map builder for "Journey to the West: Three Strikes & Three Borrows"
 * (docs/scenarios/journey_to_the_west_flaming_mountain_design_zh.md, Chapters 2 & 3).
 *
 * Classic keeps the 13 original story landmarks. Expanded opens the temple's
 * east wall onto a second playable route, with its own orchard landing.
 */
import { normalizeHorizontalStud, normalizeQuarterTurns, normalizeYStud } from '../lib/brickUnits'
import {
  ARCH_BRICK_H,
  ARCH_PLATE_H,
  ArchitectureBuilder,
  buildChineseGableRoof,
  buildVaultedCaveRoof,
} from '../lib/brickArchitecture'
import type { Locale } from '../types/locale'
import { placeModule, type SceneArchitectureAddition } from '../lib/semanticArchitecture/placeInScene'
import { teleportAnimationPresets } from '../lib/teleportAnimation'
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
  type LineInput,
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
import { dressMoonwell, MOONWELL_FIRST_REFLECTIONS } from './journeyWestMoonwell'
import { buildCuiyunMouth, buildCuiyunRidge, mountCuiyunRainCourt } from './journeyWestBananaCave'
import { buildBaihuPass } from './journeyWestBaihuRidge'
import { buildEarthShrineRoof } from './journeyWestEarthShrine'
import { buildFirePassVerge, buildVolcanicRidge } from './journeyWestFirePass'
import { openHuaguoWaterCurtain, reshapeHuaguoRim } from './journeyWestHuaguo'
import { buildExpandedMeru, buildMeruFoothills } from './journeyWestMeru'
import { buildMoyunApproach, buildMoyunChamber, buildMoyunSpring } from './journeyWestMoyunCave'
import { worldEntityDefinitionById } from './worldEntityDefinitions'

export { JOURNEY_WEST_BAIHU_ROUTE } from './journeyWestBaihuRidge'
export { JOURNEY_WEST_FIRE_ROUTE } from './journeyWestFirePass'
export { JOURNEY_WEST_MOYUN_ROUTE } from './journeyWestMoyunCave'

const BRICK_H = 1.2
const PLATE_H = 0.4

type JourneyWestEdition = 'classic' | 'expanded'

export const JOURNEY_WEST_CLASSIC_MAP_BOUNDS = {
  minX: -64,
  maxX: 68,
  minZ: -52,
  maxZ: 50,
} as const

export const JOURNEY_WEST_MAP_BOUNDS = {
  ...JOURNEY_WEST_CLASSIC_MAP_BOUNDS,
  maxX: 132,
  minZ: -62,
} as const

export const JOURNEY_WEST_EXPANDED_ROUTE = [
  { id: 'temple-spawn', x: 42, z: -26, nameZh: '大殿集结', nameEn: 'Temple assembly' },
  { id: 'nave', x: 42, z: -35, nameZh: '佛前回廊', nameEn: 'Sanctuary aisle' },
  { id: 'east-portal', x: 63, z: -35, nameZh: '大殿东门', nameEn: 'East portal' },
  { id: 'lotus-bank', x: 70, z: -35, nameZh: '莲池西岸', nameEn: 'West bank' },
  { id: 'lotus-bridge', x: 84, z: -35, nameZh: '十字莲桥', nameEn: 'Lotus crossing' },
  { id: 'mountain-gate', x: 84, z: -15, nameZh: '三檐山门', nameEn: 'Mountain gate' },
  { id: 'peach-grove', x: 84, z: 0, nameZh: '桃林驿道', nameEn: 'Peach grove road' },
  // Give NPCs a dry approach before pathfinding onto the raised bridge.
  { id: 'brook-bank', x: 76, z: 0, nameZh: '溪东岸', nameEn: 'East brook bank' },
  { id: 'stream-bridge', x: 68, z: 0, nameZh: '渡溪桥', nameEn: 'Brook bridge' },
  { id: 'east-pass', x: 52, z: 0, nameZh: '白虎岭东口', nameEn: 'East pass' },
  { id: 'baihu-ridge', x: 40, z: 0, nameZh: '白虎岭山道', nameEn: 'White Bone Ridge' },
] as const

export const JOURNEY_WEST_MOONWELL_ROUTE = [
  { id: 'baihu-ridge', x: 40, z: 0, nameZh: '白虎岭山道', nameEn: 'White Bone Ridge' },
  { id: 'moon-hall', x: 40, z: 24, nameZh: '波月前厅', nameEn: 'Moon-Wave Hall' },
  { id: 'west-cell-turn', x: 38, z: 24, nameZh: '西廊口', nameEn: 'West aisle' },
  { id: 'west-arch', x: 38, z: 42, nameZh: '照月井西岸', nameEn: 'West edge of the well' },
  { id: 'east-arch', x: 48, z: 42, nameZh: '青灯东门', nameEn: 'Blue lantern gate' },
  { id: 'east-cell-turn', x: 48, z: 24, nameZh: '东廊口', nameEn: 'East aisle' },
  { id: 'moon-return', x: 40, z: 24, nameZh: '回到前厅', nameEn: 'Back to the hall' },
] as const

export type JourneyWestStructureId =
  | 'struct-ancient-temple'
  | 'struct-baihu-ridge'
  | 'struct-bowl-cave'
  | 'struct-huaguo-mountain'
  | 'struct-earth-god-temple'
  | 'struct-banana-cave'
  | 'struct-moyun-cave'
  | 'struct-flaming-mountain-north'
  | 'struct-flaming-mountain-south'
  | 'struct-fire-wall'
  | 'struct-xumi-mountain'
  | 'struct-west-road'
  | 'struct-banana-gate'
  | 'struct-xy-lotus-court'
  | 'struct-xy-sutra-hall'
  | 'struct-xy-tea-pavilion'
  | 'struct-xy-mountain-gate'
  | 'struct-xy-peach-trail'
  | 'struct-xy-moonwell'

export type JourneyWestStructureSpec = {
  id: JourneyWestStructureId
  nameZh: string
  nameEn: string
  descriptionZh: string
  descriptionEn: string
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
  mechanism?: boolean
  enclave?: boolean
}

const classicStructureSpecs: readonly JourneyWestStructureSpec[] = [
  {
    id: 'struct-ancient-temple',
    nameZh: '白虎岭下古寺',
    nameEn: 'Ancient Temple Below White Bone Ridge',
    descriptionZh: '36×34 超大尺度全封顶重檐歇山顶大雄宝殿，配飞檐翘角、红柱长廊、高窗采光、悬吊灯笼与步阶佛台。',
    descriptionEn: 'A grand 36×34 double-eaved Chinese Main Hall with upturned golden eaves, vermilion colonnades, clerestory windows, hanging lanterns, and stepped Buddha sanctuary.',
    bounds: { minX: 28, maxX: 64, minZ: -52, maxZ: -18 },
  },
  {
    id: 'struct-baihu-ridge',
    nameZh: '白虎岭山道',
    nameEn: 'White Bone Ridge Pass',
    descriptionZh: '四座高耸峭壁夹峙的宽阔三岔山道，北接古寺、西通黑松林、南岔波月洞。',
    descriptionEn: 'A deep rocky mountain pass framed by four towering peaks linking the temple, Black Pine Forest, and Bowl Cave.',
    bounds: { minX: 28, maxX: 52, minZ: -12, maxZ: 12 },
  },
  {
    id: 'struct-bowl-cave',
    nameZh: '碗子山波月洞',
    nameEn: 'Bowl Mountain Moon-Wave Cave',
    descriptionZh: '黄袍怪盘踞的高峻幽暗石窟，北口巨石拱门宽四格，洞底设有囚禁唐僧的石室。',
    descriptionEn: 'The towering cavern lair of the Yellow Robe Demon with a 4-stud arched mouth and inner prison cell.',
    bounds: { minX: 30, maxX: 52, minZ: 18, maxZ: 36 },
  },
  {
    id: 'struct-huaguo-mountain',
    nameZh: '花果山水帘洞',
    nameEn: 'Flower-Fruit Mountain Water-Curtain Cave',
    descriptionZh: '双峰耸立、四面绝壁合围的仙山飞地，内有高悬水晶瀑布、碧潭与桃林，唯有腾云可至。',
    descriptionEn: 'A twin-peaked enclosed mountain enclave with a tall crystal waterfall, pool, and peach grove.',
    bounds: { minX: 0, maxX: 22, minZ: -38, maxZ: -22 },
    enclave: true,
  },
  {
    id: 'struct-earth-god-temple',
    nameZh: '火焰山土地庙',
    nameEn: 'Flaming Mountain Earth-God Shrine',
    descriptionZh: '火焰山东麓的重檐歇山顶土地庙，供奉土地金像与黑铁香炉，东西双门贯通官道。',
    descriptionEn: 'A full-roofed wayside shrine east of Flaming Mountain with gilded Earth God statue and twin east-west arches.',
    bounds: { minX: 4, maxX: 18, minZ: -7, maxZ: 7 },
  },
  {
    id: 'struct-banana-cave',
    nameZh: '翠云山芭蕉洞',
    nameEn: 'Cuiyun Mountain Banana-Leaf Cave',
    descriptionZh: '28×30 超大尺度全封顶翠云山双峰穹顶石窟，洞顶钟乳倒悬、绿意山脊层叠、阶梯高台居南，北口由芭蕉洞门封锁。',
    descriptionEn: 'Princess Iron Fan’s 28×30 twin-peaked vaulted cavern with hanging stalactites, lush green mountain ridges, stone colonnades, and a stepped throne dais.',
    bounds: { minX: 0, maxX: 28, minZ: 19, maxZ: 49 },
  },
  {
    id: 'struct-moyun-cave',
    nameZh: '积雷山摩云洞',
    nameEn: 'Jilei Mountain Cloud-Touching Cave',
    descriptionZh: '高峻深灰岩窟配双柱原木大门廊，是牛魔王与玉面公主落脚之所，南口宽四格。',
    descriptionEn: 'A dark-stone cavern fronted by a tall timber gatehouse where the Bull Demon King resides.',
    bounds: { minX: 12, maxX: 26, minZ: -21, maxZ: -9 },
  },
  {
    id: 'struct-flaming-mountain-north',
    nameZh: '火焰山北段',
    nameEn: 'Flaming Mountain (North Ridge)',
    descriptionZh: '纵贯北境边界的阶梯巍峨赤岩火山脉，高逾十四格，无任何缝隙可绕行。',
    descriptionEn: 'A towering terraced burning mountain range running unbroken to the northern map boundary.',
    bounds: { minX: -14, maxX: -2, minZ: -52, maxZ: -6 },
  },
  {
    id: 'struct-flaming-mountain-south',
    nameZh: '火焰山南段',
    nameEn: 'Flaming Mountain (South Ridge)',
    descriptionZh: '纵贯南境边界的阶梯巍峨赤岩火山脉，与北段合夹火焰山中央山口。',
    descriptionEn: 'A towering terraced burning mountain range running unbroken to the southern map boundary.',
    bounds: { minX: -14, maxX: -2, minZ: 6, maxZ: 50 },
  },
  {
    id: 'struct-fire-wall',
    nameZh: '火焰墙',
    nameEn: 'Wall of Fire',
    descriptionZh: '封锁火焰山中央山口的熊熊烈焰高墙；唯有真芭蕉扇扇灭隐藏后方可西行。',
    descriptionEn: 'A tall blazing barrier sealing the sole pass through Flaming Mountain until extinguished by the true Banana Fan.',
    bounds: { minX: -10, maxX: -6, minZ: -6, maxZ: 6 },
    mechanism: true,
  },
  {
    id: 'struct-xumi-mountain',
    nameZh: '小须弥山',
    nameEn: 'Little Mount Meru',
    descriptionZh: '灵吉菩萨所居高山禅院飞地，四面高墙合围并建有双层重檐宝塔殿，唯借芭蕉扇或菩萨相送往返。',
    descriptionEn: 'Lingji Bodhisattva’s enclosed mountain hermitage crowned with a two-tier pagoda sanctuary.',
    bounds: { minX: -46, maxX: -22, minZ: -38, maxZ: -20 },
    enclave: true,
  },
  {
    id: 'struct-west-road',
    nameZh: '西去大道',
    nameEn: 'Great Road West',
    descriptionZh: '越过火焰山后的宽阔通途石道、界碑牌楼与双层重檐大凉亭，标志着取经队伍再踏西程。',
    descriptionEn: 'The grand stone highway, milestone archway, and double-eaved wayside pavilion beyond Flaming Mountain.',
    bounds: { minX: -48, maxX: -22, minZ: -8, maxZ: 18 },
  },
  {
    id: 'struct-banana-gate',
    nameZh: '芭蕉洞门',
    nameEn: 'Banana-Leaf Cave Gate',
    descriptionZh: '封住翠云山芭蕉洞北口的厚重原木高门，降伏牛魔王后开启隐藏。',
    descriptionEn: 'A tall heavy timber gate sealing Banana-Leaf Cave until the Bull Demon King is subdued.',
    bounds: { minX: 10, maxX: 14, minZ: 17, maxZ: 19 },
    mechanism: true,
  },
] as const

export const JOURNEY_WEST_STRUCTURE_SPECS: readonly JourneyWestStructureSpec[] = [
  ...classicStructureSpecs.map(spec => {
    if (spec.id === 'struct-baihu-ridge') {
      return {
        ...spec,
        descriptionZh: '过黑松林，循灯笼到灰瓦驿舍。穿过茶案旁的侧门便是古寺山道，对面石阶通往系着红绳的东崖石龛。循南边的红旗登上木台，沿挑担旁的石阶下到波月洞小径。',
        descriptionEn: 'From Black Pine follow the lanterns into the slate-roofed inn. Its side door opens onto the temple path, across from the red thread in the east cliff niche. Follow the red pennant south to the wooden landing, then take the steps beside the baskets down to the Moon-Wave Cave trail.',
      }
    }
    if (spec.id === 'struct-bowl-cave') {
      return {
        ...spec,
        descriptionZh: '北口的暖灯照亮巨石下的大厅，左侧岩舌挡住天光。循囚室两侧的青灯，可沿任一石径去照月井再折返。',
        descriptionEn: 'Warm lamps light the hall beneath the northern rock arch. The western shelf shelters one side, while blue markers on either side of the cell lead to the Moonwell and back.',
      }
    }
    if (spec.id === 'struct-earth-god-temple') {
      return {
        ...spec,
        descriptionZh: '低矮灰瓦下供着土地金像。东西门贯通官道，赭红门柱框出南面灰石路，直抵芭蕉洞。',
        descriptionEn: 'A low slate roof shelters the gilded shrine. The main road passes through the east and west arches; ochre jambs frame the grey path south to Banana-Leaf Cave.',
      }
    }
    if (spec.id === 'struct-banana-cave') {
      return {
        ...spec,
        descriptionZh: '双峰间的石沟直落北口，两盏红灯照着紧闭的木门。门后是六柱石厅，沿南阶登上罗刹女的高台。',
        descriptionEn: 'A cleft runs down from the twin peaks to the red lanterns at the north gate. Beyond the timber doors, six stone columns flank the stairs to the princess’s dais.',
      }
    }
    if (spec.id === 'struct-moyun-cave') {
      return {
        ...spec,
        descriptionZh: '从黑松林北行，循高低两盏铜灯穿过岩隙和双角洞口。火塘前是牛王会客的地方，绕过玉屏，西壁石隙通往玉泉酒台。',
        descriptionEn: 'Follow the staggered bronze lamps north from Black Pine Grove into the rock cleft. Beyond the horned entrance the Bull King receives guests by the hearth, opposite Jade’s screen. A passage behind it opens onto the spring and wine terrace.',
      }
    }
    if (spec.id === 'struct-xumi-mountain') {
      return {
        ...spec,
        descriptionZh: '风从双峰间吹过，崖松向西斜倚。灵吉在山脚石坪迎客；东侧石阶通朱柱禅院，过木栈便可登天风亭。',
        descriptionEn: 'A cliff pine leans west beneath twin snowy peaks. Lingji greets visitors on the lower stone terrace. Take the eastern steps past the red pillars and across the footbridge to reach Skywind Pavilion.',
      }
    }
    if (spec.id === 'struct-flaming-mountain-north') {
      // Keep the barrier sealed to the new north edge; no way around the quest gate.
      return {
        ...spec, bounds: { ...spec.bounds, minZ: JOURNEY_WEST_MAP_BOUNDS.minZ },
        descriptionZh: '土地庙西门外，循石阶登上望火台。北峰裂成两齿，赤红岩浆在峰间翻涌。',
        descriptionEn: 'Climb the steps outside the shrine’s west arch for a view into the glowing crater between the twin teeth of the north peak.',
      }
    }
    if (spec.id === 'struct-flaming-mountain-south') {
      return {
        ...spec,
        descriptionZh: '南麓的玄岩层层向山口倾斜。待火墙熄灭，穿过峡道，便能看见甘霖泉畔的青松。',
        descriptionEn: 'The southern basalt folds toward the pass. Once the flames die, follow the cutting to the lone pine at First Rain Spring.',
      }
    }
    if (spec.id === 'struct-ancient-temple') {
      return {
        ...spec,
        descriptionZh: '重檐大殿设两处出口。南门直抵白虎岭，东门经莲池、藏经阁和山门绕行桃林。',
        descriptionEn: 'The south door leads directly to White Bone Ridge. The east door opens onto the lotus court, Sutra Hall and a longer orchard trail.',
      }
    }
    return spec
  }),
  {
    id: 'struct-xy-lotus-court', nameZh: '放生池与十字莲桥', nameEn: 'Lotus Court & Cross Bridge',
    descriptionZh: '四池环抱十字莲桥，西通大殿，北接藏经阁，东临茶亭，向南可出山门。',
    descriptionEn: 'A raised crossing links the main hall, scripture library, tea pavilion and southern gate over four lotus pools.',
    bounds: { minX: 64, maxX: 104, minZ: -46, maxZ: -20 },
  },
  {
    id: 'struct-xy-sutra-hall', nameZh: '北院藏经阁', nameEn: 'Sutra Hall',
    descriptionZh: '隔水正对山门的重檐藏经阁，推门可见长案与高窗。',
    descriptionEn: 'A double-eaved library across the pools with a reading table and clerestory windows.',
    bounds: { minX: 74, maxX: 94, minZ: -62, maxZ: -46 },
  },
  {
    id: 'struct-xy-tea-pavilion', nameZh: '临水茶亭', nameEn: 'Waterside Tea Pavilion',
    descriptionZh: '从莲桥东岸沿石径穿过两片松坡，再到青瓦茶亭，回望莲池与古寺。',
    descriptionEn: 'From the east bank, follow the stone path past two pine slopes to the jade pavilion overlooking the pools and temple.',
    bounds: { minX: 120, maxX: 132, minZ: -43, maxZ: -27 },
  },
  {
    id: 'struct-xy-mountain-gate', nameZh: '三檐山门', nameEn: 'Mountain Gate',
    descriptionZh: '朱柱双翼门楼，六格宽的中门贯通莲桥与桃林驿道。',
    descriptionEn: 'A six-stud central passage between twin tiled wings connects the bridge to the orchard.',
    bounds: { minX: 70, maxX: 98, minZ: -20, maxZ: -10 },
  },
  {
    id: 'struct-xy-peach-trail', nameZh: '桃林双桥驿道', nameEn: 'Twin Bridges Orchard Trail',
    descriptionZh: '山门外两条步道环绕桃林，跨溪后向西汇入白虎岭。',
    descriptionEn: 'Two trails loop through the peach grove, crossing the brook toward White Bone Ridge.',
    bounds: { minX: 52, maxX: 116, minZ: -10, maxZ: 20 },
  },
  {
    id: 'struct-xy-moonwell', nameZh: '照月井', nameEn: 'Moonwell Gallery',
    descriptionZh: '青灯夹着两道石拱。低石圈围着井水，冷月和星点倒映在水中。东侧暗道绕开正门守卫，沿溪回到桃林。',
    descriptionEn: 'Blue lanterns mark the two arches. Stars reflect in the shallow, stone-lined pool. The eastern path skirts the guards and follows the brook to the orchard.',
    bounds: { minX: 30, maxX: 52, minZ: 36, maxZ: 50 },
  },
]

const classicPeachTree = { x: 44, y: 0, z: -14 } as const

export const JOURNEY_WEST_WAYPOINTS = {
  templeSpawn: { x: 42, y: 0, z: -26 },
  // The orchard east of the brook has real fruit trees and a plate to land on.
  peachGrove: { x: 98, y: PLATE_H, z: 1 },
  baihuOldMan: { x: 46, y: 0, z: 2 },
  blackPine: { x: 22, y: 0, z: 0 },
  bowlCaveFight: { x: 40, y: 0, z: 24 },
  bowlCaveCell: { x: 43, y: 0, z: 29 },
  huaguoCenter: { x: 8, y: 0, z: -28 },
  earthGodCenter: { x: 10, y: 0, z: 0 },
  bananaGateFront: { x: 12, y: 0, z: 13 },
  bananaCaveInner: { x: 12, y: 0, z: 26 },
  moyunCenter: { x: 20, y: 0, z: -14 },
  xumiCenter: { x: -34, y: 0, z: -28 },
  westRoadCenter: { x: -34, y: 0, z: 0 },
} as const

export const buildJourneyWestAreas = (locale: Locale = 'zh-CN', edition: JourneyWestEdition = 'expanded'): WorldScenarioArea[] => {
  const zh = locale === 'zh-CN'
  const peaches = edition === 'expanded' ? JOURNEY_WEST_WAYPOINTS.peachGrove : classicPeachTree
  const areas: WorldScenarioArea[] = [
    { id: 'xy-area-temple', name: zh ? '古寺' : 'Ancient Temple', shape: { kind: 'structure', structureId: 'struct-ancient-temple' } },
    { id: 'xy-area-baihu-ridge', name: zh ? '白虎岭' : 'White Bone Ridge', shape: { kind: 'structure', structureId: 'struct-baihu-ridge' } },
    { id: 'xy-area-peach-grove', name: edition === 'expanded' ? (zh ? '溪东崖畔桃林' : 'East Bank Peach Grove') : (zh ? '南山桃林' : 'South Peach Grove'),
      shape: { kind: 'circle', x: peaches.x, z: peaches.z, radius: 3 } },
    { id: 'xy-area-black-pine', name: zh ? '黑松林' : 'Black Pine Forest', shape: { kind: 'box', minX: 19, maxX: 26, minZ: -6, maxZ: 6 } },
    { id: 'xy-area-bowl-cave', name: zh ? '波月洞' : 'Moon-Wave Cave', shape: { kind: 'structure', structureId: 'struct-bowl-cave', padding: 2 } },
    { id: 'xy-area-bowl-cell', name: zh ? '波月洞囚室' : 'Moon-Wave Cave Cell', shape: { kind: 'box', minX: 40, maxX: 46, minZ: 26, maxZ: 32 } },
    { id: 'xy-area-huaguo', name: zh ? '花果山' : 'Flower-Fruit Mountain', shape: { kind: 'structure', structureId: 'struct-huaguo-mountain' } },
    { id: 'xy-area-earth-god-temple', name: zh ? '土地庙' : 'Earth-God Shrine', shape: { kind: 'structure', structureId: 'struct-earth-god-temple' } },
    { id: 'xy-area-fire-front', name: zh ? '火焰墙前' : 'Before the Wall of Fire', shape: { kind: 'box', minX: -6, maxX: 2, minZ: -6, maxZ: 6 } },
    { id: 'xy-area-banana-gate-front', name: zh ? '芭蕉洞门前' : 'Before Banana-Leaf Gate', shape: { kind: 'box', minX: 8, maxX: 16, minZ: 11, maxZ: 16 } },
    { id: 'xy-area-banana-inner', name: zh ? '芭蕉洞内厅' : 'Banana-Leaf Cave Hall', shape: { kind: 'box', minX: 7, maxX: 17, minZ: 22, maxZ: 31 } },
    { id: 'xy-area-moyun', name: zh ? '摩云洞' : 'Cloud-Touching Cave', shape: { kind: 'structure', structureId: 'struct-moyun-cave', padding: 2 } },
    { id: 'xy-area-xumi', name: zh ? '小须弥山' : 'Little Mount Meru', shape: { kind: 'structure', structureId: 'struct-xumi-mountain' } },
    { id: 'xy-area-west-road', name: zh ? '西去大道' : 'Great Road West', shape: { kind: 'structure', structureId: 'struct-west-road' } },
  ]
  if (edition === 'expanded') {
    // Every 2D destination center sits on a single road or floor plate.
    // A waypoint at y=0 asks the stair planner to walk underneath it.
    for (const area of areas) if (area.shape.kind !== 'structure') area.waypointY = 0.4
    areas.push({ id: 'xy-area-moonwell', name: zh ? '照月井' : 'Moonwell Gallery', shape: { kind: 'structure', structureId: 'struct-xy-moonwell' } })
  }
  return areas
}

// ---------------------------------------------------------------------------
// Deterministic brick placement helpers

type BrickSink = {
  bricks: PlacedBrick[]
  place: (brickId: string, color: BrickColor, x: number, y: number, z: number, rot?: number) => PlacedBrick
  wallX1: (x0: number, x1: number, z: number, y0: number, layers: number, pick: (x: number, layer: number, len: 1 | 2 | 4) => { id: string; color: BrickColor }) => void
  wallZ1: (x: number, z0: number, z1: number, y0: number, layers: number, pick: (z: number, layer: number, len: 1 | 2 | 4) => { id: string; color: BrickColor }) => void
  wallX2: (x0: number, x1: number, z: number, y0: number, layers: number, pick: (x: number, layer: number, len: 2 | 4) => { id: string; color: BrickColor }) => void
  wallZ2: (x: number, z0: number, z1: number, y0: number, layers: number, pick: (z: number, layer: number, len: 2 | 4) => { id: string; color: BrickColor }) => void
  tileFloor2x2: (x0: number, x1: number, z0: number, z1: number, y: number, brickId: string, color: BrickColor) => void
  plateStripX: (x0: number, x1: number, z0: number, z1: number, y: number, color: BrickColor) => void
  plateStripZ: (x0: number, x1: number, z0: number, z1: number, y: number, color: BrickColor) => void
  pillar: (brickId: string, color: BrickColor, x: number, z: number, y0: number, layers: number, rot?: number) => void
}

const createBrickSink = (key: string): BrickSink => {
  const bricks: PlacedBrick[] = []
  let seq = 1

  const place = (brickId: string, color: BrickColor, x: number, y: number, z: number, rot = 0): PlacedBrick => {
    const piece: PlacedBrick = {
      id: `xy-${key}-${seq++}`,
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

  /** 1-stud-thick running-bond wall along X ([x0, x1), [z, z+1)). */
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

  /** 1-stud-thick running-bond wall along Z ([x, x+1), [z0, z1)). */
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

  /** 2-stud-thick running-bond wall along X ([x0, x1), [z, z+2)), even span. */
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

  /** 2-stud-thick running-bond wall along Z ([x, x+2), [z0, z1)), even span. */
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

  const tileFloor2x2: BrickSink['tileFloor2x2'] = (x0, x1, z0, z1, y, brickId, color) => {
    for (let x = x0; x + 2 <= x1; x += 2) {
      for (let z = z0; z + 2 <= z1; z += 2) {
        place(brickId, color, x, y, z, 0)
      }
    }
  }

  /** Tiles a flat strip along X in 2-stud-deep rows using plate-2x8 / 2x6 / 2x4 / plate-2x2 (studded!). */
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

  /** Tiles a flat strip along Z in 2-stud-wide columns using rotated plate-2x8 / 2x6 / 2x4 / plate-2x2 (studded!). */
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

  const pillar: BrickSink['pillar'] = (brickId, color, x, z, y0, layers, rot = 0) => {
    for (let layer = 0; layer < layers; layer += 1) {
      place(brickId, color, x, normalizeYStud(y0 + layer * BRICK_H), z, rot)
    }
  }

  return { bricks, place, wallX1, wallZ1, wallX2, wallZ2, tileFloor2x2, plateStripX, plateStripZ, pillar }
}

const std1 = (color: BrickColor) => (_pos: number, _layer: number, len: 1 | 2 | 4) => ({
  id: len === 4 ? 'brick-1x4' : len === 2 ? 'brick-1x2' : 'brick-1x1',
  color,
})

const tan1 = (_pos: number, _layer: number, len: 1 | 2 | 4): { id: string; color: BrickColor } => (
  len === 4 ? { id: 'brick-1x4', color: 'gray' } : len === 2 ? { id: 'brick-1x2', color: 'tan' } : { id: 'brick-1x1', color: 'gray' }
)

const std2 = (color: BrickColor) => (_pos: number, _layer: number, len: 2 | 4) => ({
  id: len === 4 ? 'brick-2x4' : 'brick-2x2',
  color,
})

const flame2 = (pos: number, layer: number, len: 2 | 4): { id: string; color: BrickColor } => ({
  id: len === 4 ? 'brick-2x4' : 'brick-2x2',
  color: ((Math.abs(pos) + layer) % 2 === 0 ? 'red' : 'orange'),
})

/** Reusable full-bodied, 100% stud-supported LEGO tree (4x4 canopy, zero floating). */
const addFullTree = (
  s: BrickSink,
  x: number,
  z: number,
  y0: number,
  options: { trunkLayers?: number; leafColor?: BrickColor; peachFruits?: boolean } = {},
) => {
  const layers = options.trunkLayers ?? 3
  const leaf = options.leafColor ?? 'green'
  // 2x2 sturdy brown trunk at [x+1, x+3) x [z+1, z+3)
  s.pillar('brick-2x2', 'brown', x + 1, z + 1, y0, layers)
  const canopyY = normalizeYStud(y0 + layers * BRICK_H)
  // 4x4 plate canopy firmly locked onto the 2x2 trunk studs
  s.place('plate-2x4', leaf, x, canopyY, z, 0)
  s.place('plate-2x4', leaf, x, canopyY, z + 2, 0)
  const topY = normalizeYStud(canopyY + PLATE_H)
  // Raised center crown + fruit/blossom accents on integer studs
  s.place('brick-2x2', leaf, x + 1, topY, z + 1, 0)
  s.place('slope-2x2', leaf, x + 1, normalizeYStud(topY + BRICK_H), z + 1, 0)
  if (options.peachFruits) {
    s.place('round-1x1-plate', 'pink', x, topY, z, 0)
    s.place('round-1x1-plate', 'orange', x + 3, topY, z, 0)
    s.place('round-1x1-plate', 'orange', x, topY, z + 3, 0)
    s.place('round-1x1-plate', 'pink', x + 3, topY, z + 3, 0)
  } else {
    s.place('round-1x1-plate', leaf, x, topY, z, 0)
    s.place('round-1x1-plate', leaf, x + 3, topY, z + 3, 0)
  }
}

// ---------------------------------------------------------------------------
// 13 grand, zero-floating structure builders

/** Raised timber frame on each recessed gable. The brackets sit in the
 * one-stud channel behind the lower eaves, not on the sloping tiles. */
const addTempleGableFrames = (b: ArchitectureBuilder, wallTop: number) => {
  const roof = { tag: 'roof' } as const
  const deck = wallTop + 2 * ARCH_PLATE_H
  const cornice = deck + 4 * ARCH_BRICK_H
  const face = cornice + 2 * ARCH_PLATE_H
  const level = (course: number) => face + course * ARCH_BRICK_H
  for (const [postX, faceX] of [[31, 30], [60, 61]]) {
    for (let z = -44; z <= -28; z += 4) {
      for (let i = 0; i < 3; i++) b.place('brick-1x2', 'red', postX, deck + i * ARCH_BRICK_H, z, 1, roof)
      b.place('brick-2x2', 'brown', Math.min(postX, faceX), cornice - ARCH_BRICK_H, z, 0, roof)
      b.place('plate-1x4', 'yellow', faceX, cornice, z - 1, 1, roof)
      b.place('plate-1x4', 'brown', faceX, cornice + ARCH_PLATE_H, z - 1, 1, roof)
    }
    // Three uprights and a tie beam frame a raised amber seal over the doorway.
    for (const z of [-42, -36, -30]) {
      for (let i = 0; i < 3; i++) b.place('brick-1x2', 'brown', faceX, level(i), z, 1, roof)
    }
    for (let z = -43; z < -27; z += 4) b.place('brick-1x4', 'brown', faceX, level(3), z, 1, roof)
    for (const i of [4, 8]) b.place('brick-1x4', 'red', faceX, level(i), -37, 1, roof)
    for (const i of [5, 6, 7]) {
      b.place('brick-1x2', 'red', faceX, level(i), -38, 1, roof)
      b.place('brick-1x2', i === 6 ? 'trans-orange' : 'yellow', faceX, level(i), -36, 1, roof)
      b.place('brick-1x2', 'red', faceX, level(i), -34, 1, roof)
    }
    for (const i of [9, 10, 11]) b.place('brick-1x2', i === 11 ? 'yellow' : 'brown', faceX, level(i), -36, 1, roof)
  }
}

/**
 * ① 白虎岭下古寺（大雄宝殿）: X[28,64] Z[-52,-18] (36x34, 1,224 sq studs!), double-eaved palace roof (重檐歇山顶).
 * Features a long red-carpeted central nave, 8 vermilion colonnade columns, high golden clerestory windows,
 * grand 4-step stone stairway up to the elevated northern Buddha sanctuary, and 6 suspended interior lanterns.
 */
const buildAncientTemple = (expanded: boolean): { bricks: PlacedBrick[]; roofBrickIds: string[] } => {
  const b = new ArchitectureBuilder('temple')
  // Expansive interior floor X[30,62] Z[-50,-20] with red ceremonial central aisle X[42,50] + south gateway X[39,45] Z[-20,-18]
  b.plateFloor(30, 62, -50, -20, 0, (x) => (x >= 42 && x < 50 ? 'red' : 'tan'))
  b.plateFloor(39, 45, -20, -18, 0, 'tan')
  if (expanded) b.plateFloor(62, 64, -39, -31, 0, 'tan')

  // Grand raised northern Buddha sanctuary platform X[36,56] Z[-50,-42] (y = 0.4 -> 2.0, 4 plates high)
  for (let layer = 1; layer <= 4; layer += 1) {
    b.plateFloor(36, 56, -50, -42, normalizeYStud(layer * ARCH_PLATE_H), layer === 4 ? 'tan' : 'gray')
  }
  // Walkable 4-step ceremonial staircase approaching the sanctuary Z[-42,-38] (0.4 rise per step)
  b.stairs({
    x0: 40,
    z0: -42,
    width: 12,
    steps: 4,
    climbDirection: '-z',
    y0: ARCH_PLATE_H,
    color: 'tan',
    stepTrimColor: 'yellow',
  })

  // Tall 2-stud perimeter walls (10 courses = 12.0 studs interior headroom!) with golden clerestory windows
  const wallCourses = 10
  const wallTopY = normalizeYStud(wallCourses * ARCH_BRICK_H) // 12.0
  const wallColor = (_pos: number, layer: number): BrickColor => (
    layer === 0 ? 'gray' : layer >= 8 ? 'red' : 'tan'
  )

  // North back wall X[28,64] Z[-52,-50] with 4 high golden clerestory windows
  b.wallSegment({
    axis: 'x',
    fixed: -52,
    from: 28,
    to: 64,
    y0: 0,
    courses: wallCourses,
    thickness: 2,
    color: wallColor,
    openings: [
      { from: 32, to: 36, yStart: 5 * ARCH_BRICK_H, yEnd: 8 * ARCH_BRICK_H, glazeColor: 'trans-yellow' },
      { from: 40, to: 44, yStart: 5 * ARCH_BRICK_H, yEnd: 8 * ARCH_BRICK_H, glazeColor: 'trans-yellow' },
      { from: 48, to: 52, yStart: 5 * ARCH_BRICK_H, yEnd: 8 * ARCH_BRICK_H, glazeColor: 'trans-yellow' },
      { from: 56, to: 60, yStart: 5 * ARCH_BRICK_H, yEnd: 8 * ARCH_BRICK_H, glazeColor: 'trans-yellow' },
    ],
  })
  // South front wall X[28,64] Z[-20,-18] with grand 6-stud south gateway X[39,45] (7.2H headroom) + side windows
  b.wallSegment({
    axis: 'x',
    fixed: -20,
    from: 28,
    to: 64,
    y0: 0,
    courses: wallCourses,
    thickness: 2,
    color: wallColor,
    openings: [
      { from: 32, to: 36, yStart: 5 * ARCH_BRICK_H, yEnd: 8 * ARCH_BRICK_H, glazeColor: 'trans-yellow' },
      { from: 39, to: 45, yStart: 0, yEnd: 6 * ARCH_BRICK_H },
      { from: 49, to: 53, yStart: 5 * ARCH_BRICK_H, yEnd: 8 * ARCH_BRICK_H, glazeColor: 'trans-yellow' },
      { from: 57, to: 61, yStart: 5 * ARCH_BRICK_H, yEnd: 8 * ARCH_BRICK_H, glazeColor: 'trans-yellow' },
    ],
  })
  // West wall X[28,30] & East wall X[62,64] along Z[-50,-20] with 3 tall clerestory windows each
  for (const fixedX of [28, 62]) {
    b.wallSegment({
      axis: 'z',
      fixed: fixedX,
      from: -50,
      to: -20,
      y0: 0,
      courses: wallCourses,
      thickness: 2,
      color: wallColor,
      openings: [
        { from: -47, to: -43, yStart: 5 * ARCH_BRICK_H, yEnd: 8 * ARCH_BRICK_H, glazeColor: 'trans-yellow' },
        expanded && fixedX === 62
          ? { from: -39, to: -31, yStart: 0, yEnd: 8 * ARCH_BRICK_H }
          : { from: -37, to: -33, yStart: 5 * ARCH_BRICK_H, yEnd: 8 * ARCH_BRICK_H, glazeColor: 'trans-yellow' },
        { from: -27, to: -23, yStart: 5 * ARCH_BRICK_H, yEnd: 8 * ARCH_BRICK_H, glazeColor: 'trans-yellow' },
      ],
    })
  }

  // Eight towering interior vermilion colonnade pillars flanking the grand nave (clear of all 5 pilgrim spawns!)
  // 9 courses (y = 0.4..11.2) + 2 plate capitals (11.2..12.0) locking flush into the ceiling deck at y = 12.0
  for (const [px, pz] of [
    [34, -46], [34, -38], [34, -30], [34, -23],
    [56, -46], [56, -38], [56, -30], [56, -23],
  ] as const) {
    b.pillar({ x: px, z: pz, y0: ARCH_PLATE_H, courses: 9, color: 'red', baseColor: 'gray', capitalColor: 'yellow' })
    b.place('plate-2x2', 'yellow', px, 11.2, pz, 0, { tag: 'pillar' })
    b.place('plate-2x2', 'red', px, 11.6, pz, 0, { tag: 'pillar' })
  }

  // Golden Buddha altar & incense braziers on the raised northern sanctuary (y = 2.0)
  b.place('plate-2x6', 'yellow', 43, 2.0, -48, 0, { tag: 'interior' })
  b.place('hogwarts-ldraw-90398', 'lego-297', 46, 2.4, -48, 0, { tag: 'interior' })
  b.place('hogwarts-ldraw-2343', 'lego-297', 43, 2.4, -48, 0, { tag: 'interior' })
  b.place('hogwarts-ldraw-2343', 'lego-297', 48, 2.4, -48, 0, { tag: 'interior' })
  b.place('round-1x1-plate', 'orange', 45, 2.4, -47, 0, { tag: 'interior' })
  b.place('round-1x1-plate', 'yellow', 46, 2.4, -47, 0, { tag: 'interior' })
  // Flanking indoor floor incense urns along the nave
  b.place('brick-2x2', 'gray', 38, ARCH_PLATE_H, -34, 0, { tag: 'interior' })
  b.place('round-1x1-plate', 'orange', 38, 1.6, -34, 0, { tag: 'interior' })
  b.place('brick-2x2', 'gray', 52, ARCH_PLATE_H, -34, 0, { tag: 'interior' })
  b.place('round-1x1-plate', 'orange', 52, 1.6, -34, 0, { tag: 'interior' })

  // Grand double-eaved Chinese palace roof (重檐歇山顶) converging cleanly to a sharp golden ridge + 6 hanging lanterns
  buildChineseGableRoof(b, {
    x0: 28,
    x1: 64,
    z0: -52,
    z1: -18,
    yBase: wallTopY,
    ridgeAxis: 'x',
    roofColor: 'red',
    trimColor: 'yellow',
    gableColor: 'tan',
    beamColor: 'brown',
    doubleEave: true,
    lanternPositions: [
      { x: 40, z: -36, dropCourses: 2 },
      { x: 51, z: -36, dropCourses: 2 },
      { x: 40, z: -29, dropCourses: 2 },
      { x: 51, z: -29, dropCourses: 2 },
      { x: 40, z: -23, dropCourses: 2 },
      { x: 51, z: -23, dropCourses: 2 },
    ],
  })

  if (expanded) addTempleGableFrames(b, wallTopY)
  return { bricks: b.bricks, roofBrickIds: b.getRoofBrickIds() }
}

/** ② 白虎岭山道: X[28,52] Z[-12,12] (24x24). Four peaks framing a 6-stud crossroad pass. */
const buildBaihuRidge = (expanded: boolean) => {
  if (expanded) return buildBaihuPass()
  const s = createBrickSink('baihu')
  // Wide walkable mountain pass floor (y = 0..0.4):
  s.plateStripX(28, 38, -3, 3, 0, 'tan')
  s.plateStripZ(38, 44, -12, 12, 0, 'tan')
  s.plateStripX(44, 52, -3, 5, 0, 'gray')

  // NW towering peak X[28,38] Z[-12,-3] (10x9, height 14.4)
  s.place('hogwarts-ldraw-6082', 'lego-28', 28, 0, -12, 0) // X[28,38] Z[-12,-8], y=0..7.2
  s.wallX2(28, 38, -8, 0, 5, std2('gray'))                // X[28,38] Z[-8,-6], y=0..6.0
  s.wallX2(28, 38, -6, 0, 4, std2('tan'))                 // X[28,38] Z[-6,-4], y=0..4.8
  s.wallX1(28, 38, -4, 0, 2, std1('gray'))                // X[28,38] Z[-4,-3], y=0..2.4
  s.place('hogwarts-ldraw-47543', 'lego-72', 29, 7.2, -12, 0)
  s.place('hogwarts-ldraw-38317', 'lego-72', 30, 6.0, -8, 0)  // 4x2x3.6 crag seated 100% on wall!
  s.place('slope-2x2', 'gray', 28, 4.8, -6, 0)
  s.place('slope-2x2', 'tan', 34, 4.8, -6, 0)

  // SW towering peak X[28,38] Z[3,12] (10x9, height 14.4)
  s.place('hogwarts-ldraw-6082', 'lego-28', 28, 0, 8, 0)  // X[28,38] Z[8,12], y=0..7.2
  s.wallX2(28, 38, 6, 0, 5, std2('gray'))                 // X[28,38] Z[6,8], y=0..6.0
  s.wallX2(28, 38, 4, 0, 4, std2('tan'))                  // X[28,38] Z[4,6], y=0..4.8
  s.wallX1(28, 38, 3, 0, 2, std1('gray'))                 // X[28,38] Z[3,4], y=0..2.4
  s.place('hogwarts-ldraw-47543', 'lego-72', 29, 7.2, 8, 0)
  s.place('hogwarts-ldraw-38317', 'lego-72', 30, 6.0, 6, 0)
  s.place('slope-2x2', 'gray', 28, 4.8, 4, 2)
  s.place('slope-2x2', 'tan', 34, 4.8, 4, 2)

  // NE towering peak X[44,52] Z[-12,-3] (8x9, height 14.4) — leaves (46,2) & (46,-1) completely open!
  s.wallX2(44, 52, -12, 0, 6, std2('gray'))
  s.wallX2(44, 52, -10, 0, 6, std2('tan'))
  s.wallX2(44, 52, -8, 0, 5, std2('gray'))
  s.wallX2(44, 52, -6, 0, 4, std2('tan'))
  s.wallX1(44, 52, -4, 0, 2, std1('gray'))
  s.place('hogwarts-ldraw-47543', 'lego-72', 44, 7.2, -12, 0)
  s.place('slope-2x2', 'gray', 46, 6.0, -8, 0)
  s.place('slope-2x2', 'tan', 48, 6.0, -8, 0)
  s.place('slope-2x2', 'gray', 44, 4.8, -6, 0)
  s.place('slope-2x2', 'tan', 48, 4.8, -6, 0)

  // SE towering peak X[44,52] Z[5,12] (8x7, height 14.4)
  s.wallX2(44, 52, 10, 0, 6, std2('gray'))
  s.wallX2(44, 52, 8, 0, 6, std2('tan'))
  s.wallX2(44, 52, 6, 0, 4, std2('gray'))
  s.wallX1(44, 52, 5, 0, 2, std1('tan'))
  s.place('hogwarts-ldraw-47543', 'lego-72', 44, 7.2, 8, 0)
  s.place('slope-2x2', 'brown', 46, 4.8, 6, 2)
  s.place('round-1x1-plate', 'orange', 44, 4.8, 6, 0)

  return s.bricks
}

/** A moonstone lodges in the uneven cliff above the
 * cave. The outer niches are inset rather than built across the approach. */
const addMoonCaveFront = (s: BrickSink) => {
  s.place('plate-2x4', 'gray', 38, 0, 18)
  for (const x of [36, 42]) s.pillar('brick-2x2', 'gray', x, 18, 0, 7)
  for (const [left, right] of [[32, 36], [44, 50]]) {
    s.wallX1(left, right, 19, 0, 7, std1('black'))
    s.wallX1(left, right, 18, 0, 2, std1('gray'))
    s.wallX1(left, right, 18, 7.2, 1, std1('gray'))
    const x = (left + right) / 2
    s.place('brick-1x2', 'brown', x - 1, 2.4, 18)
    s.place('brick-1x2', 'trans-yellow', x - 1, 3.6, 18)
    s.place('plate-1x2', 'orange', x - 1, 4.8, 18)
  }
  // The timber-colored arch is the only architectural line. Above it,
  // broken shelves slope toward the moonstone seam, not a second doorway.
  s.place('brick-2x3', 'gray', 34, 8.4, 18)
  s.place('brick-2x3', 'gray', 43, 8.4, 18)
  for (const x of [34, 42]) s.place('brick-2x4', 'gray', x, 9.6, 18)
  s.place('plate-4x6', 'gray', 34, 10.8, 18)
  s.place('brick-2x4', 'lego-28', 34, 11.2, 18)
  s.place('slope-2x2x3', 'gray', 34, 12.4, 18, 1)
  s.place('brick-2x2', 'lego-28', 36, 12.4, 18)
  s.place('slope-2x2', 'lego-72', 36, 13.6, 18, 1)
  s.place('brick-1x2', 'black', 38, 11.2, 19)
  s.place('brick-1x2', 'trans-cyan', 38, 12.4, 19)
  s.place('slope-1x2', 'lego-72', 38, 13.6, 19, 2)
  s.place('slope-2x2', 'lego-72', 42, 10.8, 18, 1)
  s.place('slope-2x2', 'gray', 44, 10.8, 18, 3)
  s.place('slope-2x4', 'gray', 30, 8.4, 18)
  s.place('slope-2x2x3', 'gray', 46, 8.4, 18, 1)
  s.place('slope-2x4', 'lego-72', 48, 8.4, 18)
}

// A single windowed panel can be remapped on import and withdrawn in play
// without destroying either the surrounding lintel or the cell floor.
export const JOURNEY_WEST_CELL_DOOR = { kind: 'brick', id: 'xy-bowl-cell-door' } as const

const addBowlCell = (s: BrickSink) => {
  // Two passages, one on each side of the cell, return to the same arena.
  s.wallX2(32, 36, 34, 0, 7, std2('gray'))
  s.wallX2(40, 46, 34, 0, 7, std2('gray'))
  for (const x of [36, 46]) {
    s.place('plate-2x4', 'gray', x, 0, 34)
    for (const z of [34, 35]) s.place('hogwarts-ldraw-92950', 'lego-19', x - 1, 8.4, z)
    s.place('plate-2x6', 'gray', x - 1, 9.6, 34)
    // The cold marker sits in a split in the low shelf above each walk.
    s.place('brick-1x2', 'trans-cyan', x + 1, 10, 34)
    s.place('slope-1x2', x === 36 ? 'gray' : 'lego-72', x, 10, 35, 2)
  }
  // Barred windows let the player see the captive from either passage.
  for (const x of [40, 45]) {
    s.wallZ1(x, 26, 32, PLATE_H, 1, std1('gray'))
    for (const z of [26, 28, 30, 31]) s.pillar('brick-1x1', 'brown', x, z, 1.6, 4)
    s.place('plate-1x4', 'brown', x, 6.4, 27, 1)
  }
  s.wallX1(41, 45, 31, PLATE_H, 5, std1('brown'))
  for (const z of [26, 31]) s.place('hogwarts-ldraw-92950', 'lego-19', 40, 6.4, z)
  s.place('hogwarts-ldraw-60808', 'lego-19', 41, PLATE_H, 26).id = JOURNEY_WEST_CELL_DOOR.id
}

/** Unequal flanks lower into the rear well. A continuous ledge still bounds
 * the arena; nothing protrudes into either of the wide rescue passages. */
const buildBowlFlanks = (s: BrickSink) => {
  const rock = (z: number, layer: number, length: 2 | 4) => {
    const color = layer < (36 - z) / 9 ? 'black' : layer < (z - 18) / 5 + 2 ? 'lego-28' : 'gray'
    return std2(color)(z, layer, length)
  }
  s.wallZ2(30, 18, 36, 0, 5, rock)
  s.wallZ2(30, 18, 30, 6, 2, rock)
  s.wallZ2(30, 32, 36, 6, 1, rock)
  // The inside remains a solid boundary. On the outside, stagger two
  // recesses and place chipped ledges at their feet instead of a flat wall.
  s.wallZ2(50, 18, 36, 0, 1, rock)
  s.wallZ1(50, 18, 36, 1.2, 3, (z, layer, size) =>
    std1(layer === 0 || z >= 30 ? 'lego-72' : 'gray')(z, layer, size))
  for (const [from, to, height] of [[18, 20, 3], [22, 26, 3], [28, 32, 2], [34, 36, 3]]) {
    s.wallZ1(51, from, to, 1.2, height, (z, layer, size) =>
      std1(layer === 0 && z < 26 ? 'lego-28' : 'gray')(z, layer, size))
  }
  for (const [y, z, rotation] of [[1.2, 20, 3], [1.2, 26, 1], [3.6, 28, 3], [1.2, 32, 1]]) {
    s.place('slope-1x2', 'lego-72', 51, y, z, rotation)
  }
  s.wallZ2(50, 18, 22, 4.8, 3, rock)
  s.wallZ2(50, 24, 30, 4.8, 1, rock)
  s.wallZ2(50, 32, 36, 4.8, 1, rock)
  // Keep a full-height springer beneath the east end of the rear arch.
  s.wallZ2(50, 34, 36, 6, 2, std2('gray'))
  for (const [x, y, z, rotation] of [
    [30, 8.4, 26, 2], [30, 6, 30, 1], [30, 7.2, 32, 0],
    [50, 8.4, 20, 2], [50, 4.8, 22, 3], [50, 4.8, 30, 1],
  ]) s.place('slope-2x2', 'lego-72', x, y, z, rotation)
}

/** The overhang shades the west torch and its rock shelf. All additions
 * above the wall are a single removable assembly; the roof never boxes in
 * the cell, so the moonwell and its two passages retain their skylight. */
const addBowlOverhang = (s: BrickSink): string[] => {
  const start = s.bricks.length
  s.place('plate-4x6', 'lego-72', 30, 8.4, 20, 1)
  s.place('plate-2x4', 'gray', 34, 8.4, 20, 1)
  s.place('plate-4x4', 'gray', 32, 8.8, 20)
  s.place('slope-2x2', 'gray', 34, 9.2, 20, 1)
  s.place('slope-2x2', 'lego-72', 34, 9.2, 22, 2)
  s.place('brick-2x4', 'lego-28', 30, 8.8, 20, 1)
  s.place('brick-2x2', 'gray', 30, 10, 20)
  s.place('slope-2x2x3', 'gray', 30, 11.2, 20, 0)
  s.place('brick-2x4', 'gray', 30, 10, 22)
  s.place('slope-2x2', 'gray', 30, 11.2, 22, 2)
  s.place('slope-2x2', 'lego-72', 32, 11.2, 22, 1)
  s.place('slope-2x2', 'gray', 32, 8.8, 24, 2)
  return s.bricks.slice(start).map(b => b.id)
}

/** ③ 碗子山波月洞: X[30,52] Z[18,36] (22x18), bridged north arch & clear prison cell. */
const buildBowlCave = (expanded: boolean) => {
  const s = createBrickSink('bowl')
  if (expanded) {
    // Both pale tracks lead to the blue lamps at the rear of the cell.
    s.plateStripZ(32, 36, 20, 34, 0, 'black')
    s.plateStripX(36, 50, 20, 26, 0, 'gray')
    s.plateStripZ(36, 40, 26, 34, 0, 'gray')
    s.plateStripZ(40, 46, 26, 34, 0, 'black')
    s.plateStripZ(46, 50, 26, 34, 0, 'gray')
  } else {
    s.place('plate-6x12', 'black', 32, 0, 20, 0)
    s.place('plate-4x6', 'black', 44, 0, 20, 0)
    s.place('plate-2x6', 'gray', 44, 0, 24, 0)
    s.place('plate-6x12', 'black', 32, 0, 26, 0)
    s.place('plate-4x6', 'black', 44, 0, 26, 0)
    s.place('plate-2x6', 'gray', 44, 0, 30, 0)
    s.plateStripX(32, 50, 32, 34, 0, 'black')
  }

  if (expanded) buildBowlFlanks(s)
  else {
    s.wallZ2(30, 18, 36, 0, 7, std2('gray'))
    s.wallZ2(50, 18, 36, 0, 7, std2('gray'))
  }
  if (expanded) addBowlCell(s)
  else s.wallX2(32, 50, 34, 0, 7, std2('gray'))
  // North wall flanks leaving 4-stud entrance at X[38,42] Z[18,20]
  if (expanded) addMoonCaveFront(s)
  else {
    s.wallX2(32, 38, 18, 0, 7, std2('gray'))
    s.wallX2(42, 50, 18, 0, 7, std2('gray'))
  }

  // Twin 6-stud arches 92950 spanning X[37,43] at y = 8.4 — both ends rest solidly on the 2-stud north walls!
  s.place('hogwarts-ldraw-92950', 'lego-19', 37, 8.4, 18, 0)
  s.place('hogwarts-ldraw-92950', 'lego-19', 37, 8.4, 19, 0)
  s.place('brick-2x4', 'gray', 38, 9.6, 18, 0) // lintel crown seated squarely atop twin arches

  // High cavern peaks & steep rock crags seated 100% on 2-stud walls (y = 8.4..12.0)
  if (!expanded) for (const x of [32, 44]) s.place('hogwarts-ldraw-38317', 'lego-72', x, 8.4, 18, 0)
  if (expanded) {
    // The old rear arches cover x35..41 and x45..51. Keep the crags
    // within the four studs of rock between both eastern and western caps.
    s.place('slope-2x2x3', 'gray', 41, 8.4, 34, 1)
    s.place('slope-2x2', 'gray', 43, 8.4, 34, 3)
  } else {
    for (const x of [34, 40, 46]) s.place('hogwarts-ldraw-38317', 'lego-72', x, 8.4, 34, 0)
  }
  if (!expanded) {
    for (const z of [20, 30]) {
      s.place('hogwarts-ldraw-3678b', 'lego-72', 30, 8.4, z, 0)
      s.place('hogwarts-ldraw-3678b', 'lego-72', 50, 8.4, z, 0)
    }
    s.place('hogwarts-ldraw-15082', 'lego-28', 31, 8.4, 24, 0)
    s.place('hogwarts-ldraw-15082', 'lego-28', 50, 8.4, 24, 0)
  }

  // Interior cavern torch & cauldron (keep (40,24), (36,28), (44,28), (43,29) completely clear!)
  s.pillar('hogwarts-ldraw-3062b', 'lego-70', 33, 22, PLATE_H, 3)
  s.place('round-1x1-plate', expanded ? 'trans-orange' : 'orange', 33, 4.0, 22, 0)
  s.pillar('hogwarts-ldraw-3062b', 'lego-70', 48, 22, PLATE_H, 3)
  s.place('round-1x1-plate', expanded ? 'trans-orange' : 'orange', 48, 4.0, 22, 0)
  s.place('dish-3x3', 'black', 33, PLATE_H, 30, 0)

  return expanded ? { bricks: s.bricks, roofBrickIds: addBowlOverhang(s) } : s.bricks
}

/** A skylit well behind the cell. The dry landing at (41,43) is also the
 * structure's move target. An east arch offers a way past the guarded hall. */
const buildMoonwell = () => {
  const s = createBrickSink('moonwell')
  s.plateStripX(32, 50, 36, 40, 0, 'gray')
  s.plateStripX(32, 52, 40, 44, 0, 'tan')
  s.plateStripX(32, 36, 44, 48, 0, 'gray')
  s.plateStripX(36, 46, 44, 48, 0, 'blue')
  s.plateStripX(46, 50, 44, 48, 0, 'gray')
  s.wallZ2(30, 36, 50, 0, 6, std2('gray'))
  s.wallZ2(50, 36, 40, 0, 6, std2('gray'))
  s.wallZ2(50, 44, 50, 0, 6, std2('gray'))
  for (const x of [50, 51]) s.place('hogwarts-ldraw-92950', 'lego-19', x, 7.2, 39, 1)
  s.place('plate-2x6', 'gray', 50, 8.4, 39, 1)
  s.wallX2(32, 50, 48, 0, 5, std2('gray'))
  for (const x of [32, 46]) {
    s.wallX2(x, x + 4, 48, 6, 3, std2('gray'))
    s.place('slope-2x4', 'gray', x, 9.6, 48, 2)
    s.wallX2(x, x + 4, 46, PLATE_H, 3, std2('gray'))
    s.place('slope-2x4', 'gray', x, 4, 46)
  }

  // A stone moon with a blue core, reflected in short, offset streaks.
  for (const [i, width] of [4, 8, 10, 10, 8, 4].entries()) {
    const left = 41 - width / 2
    const y = 6 + i * BRICK_H
    s.wallX2(left, 41 + width / 2, 48, y, 1, (x, layer, length) => ({
      ...std2('white')(x, layer, length), color: i >= 2 && i <= 3 && x === 40 ? 'trans-cyan' : 'white',
    }))
  }
  for (const { x, z, color } of MOONWELL_FIRST_REFLECTIONS) s.place('round-1x1-plate', color, x, PLATE_H, z)
  for (const x of [33, 44]) {
    s.place('brick-2x2', 'gray', x, PLATE_H, 37)
    s.pillar('brick-2x2', 'brown', x, 37, 1.6, 2)
    s.place('brick-2x2', 'trans-cyan', x, 4, 37)
    s.place('slope-2x2', 'gray', x, 5.2, 37)
  }
  return [...s.bricks, ...dressMoonwell()]
}

/** ④ 花果山水帘洞: X[0,22] Z[-38,-22] (22x16). Twin 15.6H peaks, 4-stud north cliff, tall waterfall & full peach trees. */
const buildHuaguoMountain = () => {
  const s = createBrickSink('huaguo')
  // 4-stud-thick North Cliff X[0,22] Z[-38,-34] (7 courses = 8.4 studs tall) — supports full 8x4 peaks 47543!
  s.wallX2(0, 22, -38, 0, 7, std2('gray'))
  s.wallX2(0, 22, -36, 0, 7, std2('gray'))
  // 2-stud-thick West, East & South enclosure walls (6 courses = 7.2 studs tall, 100% airtight enclave!)
  s.wallZ2(0, -34, -22, 0, 6, std2('gray'))
  s.wallZ2(20, -34, -22, 0, 6, std2('gray'))
  s.wallX2(2, 20, -24, 0, 6, std2('gray'))

  // Twin towering 8x4x7.2 peaks 47543 seated 100% on the 4-stud-thick north cliff (height 15.6!)
  s.place('hogwarts-ldraw-47543', 'lego-72', 1, 8.4, -38, 0)
  s.place('hogwarts-ldraw-47543', 'lego-72', 13, 8.4, -38, 0)
  s.place('hogwarts-ldraw-38317', 'lego-72', 9, 8.4, -38, 0)
  // South & side mountain rim crags (seated 100% on 2-stud walls)
  s.place('hogwarts-ldraw-38317', 'lego-72', 4, 7.2, -24, 0)
  s.place('hogwarts-ldraw-38317', 'lego-72', 14, 7.2, -24, 0)
  s.place('hogwarts-ldraw-3678b', 'lego-72', 0, 7.2, -30, 0)
  s.place('hogwarts-ldraw-3678b', 'lego-72', 20, 7.2, -30, 0)

  // Interior paradise courtyard X[2,20] Z[-34,-24] (18x10, keeps (8,-28) & (6,-28) wide open!)
  // Crystal blue pool at NW X[2,8] Z[-34,-30]
  s.place('plate-4x6', 'blue', 2, 0, -34, 0)
  // Lush green meadow across remaining interior
  s.plateStripX(8, 20, -34, -30, 0, 'green')
  s.plateStripX(2, 20, -30, -24, 0, 'green')

  // Tall 7-layer crystal Water Curtain (水帘) hugging the north cliff face Z = -34 (y = 0.4..8.8)
  for (const x of [3, 4, 5, 6, 7]) {
    s.pillar('hogwarts-ldraw-3062b', 'lego-47', x, -34, PLATE_H, 7)
  }

  // Full 4x4 zero-floating peach trees in east garden + compact SW peach tree (keeping (6,-28) & (8,-28) clear)
  addFullTree(s, 15, -33, PLATE_H, { trunkLayers: 3, leafColor: 'green', peachFruits: true })
  addFullTree(s, 15, -28, PLATE_H, { trunkLayers: 3, leafColor: 'green', peachFruits: true })
  s.pillar('brick-2x2', 'brown', 2, -26, PLATE_H, 2)
  s.place('brick-2x2', 'green', 2, 2.8, -26, 0)
  s.place('round-1x1-plate', 'pink', 2, 4.0, -26, 0)
  s.place('round-1x1-plate', 'orange', 3, 4.0, -25, 0)

  // Stone Monkey throne dais along north-center ledge X[9,15] Z[-34,-33]
  s.place('plate-1x4', 'tan', 10, PLATE_H, -34, 0)

  return s.bricks
}

/** ⑤ 火焰山土地庙: X[4,18] Z[-7,7] (14x14), full double-eaved pitched roof (12.8H), twin 4-stud E/W arched doors. */
const buildEarthGodTemple = (expanded = false) => {
  const s = createBrickSink('earthgod')
  // Full studded floor across X[4,18] Z[-2,2] (main road) + north/south temple wings
  s.plateStripX(4, 18, -2, 2, 0, 'tan')
  s.plateStripX(5, 17, -6, -2, 0, 'gray')
  s.plateStripX(5, 17, 2, 6, 0, 'gray')

  const shrineWall = (_pos: number, layer: number, len: 1 | 2 | 4): { id: string; color: BrickColor } => {
    if (expanded) {
      const color = layer === 0 ? 'gray' : layer === 5 ? 'brown' : 'lego-28'
      if (len === 4) return { id: 'brick-1x4', color }
      if (len === 2) return { id: 'brick-1x2', color }
      return { id: 'brick-1x1', color }
    }
    if (len === 4) return { id: 'brick-1x4', color: layer === 0 ? 'gray' : 'red' }
    if (len === 2) return { id: 'brick-1x2', color: layer === 0 ? 'gray' : 'tan' }
    return { id: 'brick-1x1', color: 'brown' }
  }
  // North & South walls (6 courses = 7.2 studs)
  s.wallX1(4, 18, -7, 0, 6, shrineWall)
  if (expanded) {
    // Align a third arch with the existing four-stud road to Banana-Leaf
    // Cave. A solid wall here forced the escort around a crowded west flank.
    for (let course = 0; course < 5; course++) {
      const y = BRICK_H * course
      const stone = course === 0 ? 'gray' : course === 4 ? 'tan' : 'lego-28'
      const frame = course === 0 ? 'gray' : course === 4 ? 'brown' : 'red'
      s.place('brick-1x4', stone, 4, y, 6)
      for (const x of [8, 14]) s.place('brick-1x2', frame, x, y, 6)
      s.place('brick-1x2', stone, 16, y, 6)
    }
    s.wallX1(4, 9, 6, 6, 1, std1('brown'))
    s.wallX1(15, 18, 6, 6, 1, std1('brown'))
    s.place('hogwarts-ldraw-92950', 'lego-19', 9, 6, 6)
    s.place('plate-1x4', 'gray', 10, 0, 6)
  } else {
    s.wallX1(4, 18, 6, 0, 6, shrineWall)
  }
  // West & East wall flanks leaving 4-stud doors at Z[-2,2] (5 courses = 6.0 studs; top layer bridged by 6-stud arch)
  if (expanded) {
    // Exact positions of the old paths and arch seats are retained. Each
    // flank now reads as a limestone base, two warm timber jambs and lintel.
    for (const x of [4, 17]) {
      for (const [z, post] of [[-6, -4], [2, 2]]) {
        for (let course = 0; course < 5; course++) {
          const y = course * BRICK_H
          if (course === 0 || course === 4) {
            s.place('brick-1x4', course === 0 ? 'gray' : 'brown', x, y, z, 1)
          } else {
            s.place('brick-1x2', 'red', x, y, post, 1)
            s.place('brick-1x2', 'lego-28', x, y, z + (post === z ? 2 : 0), 1)
          }
        }
      }
    }
  } else {
    s.wallZ1(4, -6, -2, 0, 5, tan1)
    s.wallZ1(4, 2, 6, 0, 5, tan1)
    s.wallZ1(17, -6, -2, 0, 5, tan1)
    s.wallZ1(17, 2, 6, 0, 5, tan1)
  }

  // 6-stud arches 92950 spanning Z[-3,3] at y = 6.0 — both ends sit 1 full stud on the wall flanks!
  s.place('hogwarts-ldraw-92950', 'lego-19', 4, 6.0, -3, 1)
  s.place('hogwarts-ldraw-92950', 'lego-19', 17, 6.0, -3, 1)
  // Fill upper flank piers to y = 7.2 so all 4 walls form a level 14x14 perimeter at y = 7.2
  s.wallZ1(4, -6, -3, 6.0, 1, std1(expanded ? 'brown' : 'red'))
  s.wallZ1(4, 3, 6, 6.0, 1, std1(expanded ? 'brown' : 'red'))
  s.wallZ1(17, -6, -3, 6.0, 1, std1(expanded ? 'brown' : 'red'))
  s.wallZ1(17, 3, 6, 6.0, 1, std1(expanded ? 'brown' : 'red'))

  if (!expanded) {
    // Tier 1 interlocking roof base (y = 7.2..7.6): north & south 4-stud-deep decks resting on 3 walls each!
    s.place('plate-4x10', 'black', 4, 7.2, -7, 0)
    s.place('plate-2x4', 'tan', 14, 7.2, -7, 1)
    s.place('plate-2x4', 'tan', 16, 7.2, -7, 1)
    s.place('plate-4x10', 'black', 4, 7.2, 3, 0)
    s.place('plate-2x4', 'tan', 14, 7.2, 3, 1)
    s.place('plate-2x4', 'tan', 16, 7.2, 3, 1)

    // Tier 2 north-south bridging deck (y = 7.6..8.0): 7 plate-2x8 spanning Z[-4,4], locked onto both north & south plates!
    for (let x = 4; x < 18; x += 2) {
      s.place('plate-2x8', 'tan', x, 7.6, -4, 1)
    }
    // Tier 1 red eaves along north & south overhangs (y = 7.6)
    for (let x = 4; x < 18; x += 2) {
      s.place('slope-2x2', 'red', x, 7.6, -7, 0)
      s.place('slope-2x2', 'red', x, 7.6, 5, 2)
    }

    // Tier 2 upper shrine cupola (X[7,15] Z[-4,4], y = 8.0..10.4) + centered 4x4 pagoda finial 4742 (12.8H!)
    s.place('slope-2x2', 'red', 4, 8.0, -4, 3)
    s.place('slope-2x2', 'red', 4, 8.0, 2, 3)
    s.place('slope-2x2', 'red', 16, 8.0, -4, 1)
    s.place('slope-2x2', 'red', 16, 8.0, 2, 1)
    s.wallX2(7, 15, -4, 8.0, 2, std2('red'))
    s.wallX2(7, 15, 2, 8.0, 2, std2('red'))
    s.wallZ2(7, -2, 2, 8.0, 2, std2('tan'))
    s.wallZ2(13, -2, 2, 8.0, 2, std2('tan'))
    // Solid upper cupola cap (y = 10.4) bridging X[7,15] Z[-4,4]
    s.place('plate-2x8', 'red', 7, 10.4, -4, 1)
    s.place('plate-2x8', 'red', 9, 10.4, -4, 1)
    s.place('plate-2x8', 'red', 11, 10.4, -4, 1)
    s.place('plate-2x8', 'red', 13, 10.4, -4, 1)
    s.place('hogwarts-ldraw-4742', 'lego-72', 9, 10.8, -2, 0)
  }

  // North altar (clear of E-W road Z[-2,2] and xy-earth-god-flame (8,2))
  s.place('plate-2x6', 'tan', 8, PLATE_H, -6, 0)
  s.place('hogwarts-ldraw-90398', 'lego-297', 11, 0.8, -6, 0)
  s.place('hogwarts-ldraw-2343', 'lego-297', 9, 0.8, -6, 0)
  s.place('hogwarts-ldraw-2343', 'lego-297', 12, 0.8, -6, 0)
  // Black incense burner in SE alcove
  s.place('dish-3x3', 'black', 13, PLATE_H, 3, 0)

  if (!expanded) return s.bricks
  const roof = buildEarthShrineRoof()
  return { bricks: [...s.bricks, ...roof.bricks], roofBrickIds: roof.roofBrickIds }
}

/**
 * ⑥ 翠云山芭蕉洞: X[0,28] Z[19,49] (28x30, 840 sq studs!), twin-peaked green-and-gray sculpted mountain cavern.
 * Sole north mouth X[10,14] sealed by struct-banana-gate; interior features 6 towering stone pillars,
 * emerald light fissures, a grand 4-step stairway to Princess Iron Fan's southern throne dais, and eight stalactites.
 */
const buildBananaCave = (expanded: boolean, rainCourt: boolean): { bricks: PlacedBrick[]; roofBrickIds: string[] } => {
  const b = new ArchitectureBuilder('banana')
  // Full dark stone cavern floor X[2,26] Z[21,47] + north entrance threshold X[10,14] Z[19,21]
  b.plateFloor(2, 26, 21, 47, 0, (x, z) => (x >= 10 && x < 18 && z < 38 ? 'gray' : 'black'))
  b.plateFloor(10, 14, 19, 21, 0, 'gray')

  // Raised southern throne sanctuary dais X[6,22] Z[40,47] (y = 0.4 -> 2.0, 4 plates high, clear of Iron Fan at 12,27)
  for (let layer = 1; layer <= 4; layer += 1) {
    b.plateFloor(6, 22, 40, 47, normalizeYStud(layer * ARCH_PLATE_H), layer === 4 ? 'tan' : 'gray')
  }
  b.stairs({
    x0: 8,
    z0: 36,
    width: 12,
    steps: 4,
    climbDirection: '+z',
    y0: ARCH_PLATE_H,
    color: 'gray',
    stepTrimColor: 'tan',
  })

  // Tall 2-stud-thick cavern walls (9 courses = 10.8 studs tall)
  const wallCourses = 9
  const wallTopY = normalizeYStud(wallCourses * ARCH_BRICK_H) // 10.8
  // Follow a seam that tilts through the cliff rather than striping all nine
  // courses. The moving gate is a separate structure; its stone surround stays.
  const rockColor = (pos: number, layer: number, length: number): BrickColor => {
    if (!expanded) return layer % 2 === 0 ? 'gray' : 'black'
    const center = pos + length / 2
    const seam = Math.abs((center % 20) - 10) / 2
    if (layer < 1 + seam * 0.65) return 'black'
    return layer >= 6 + seam * 0.6 ? 'lego-28' : 'gray'
  }

  // North wall X[0,28] Z[19,21] leaving sole 4-stud entrance X[10,14] (7.2H headroom, sealed by struct-banana-gate)
  if (expanded) buildCuiyunMouth(b)
  else b.wallSegment({
    axis: 'x', fixed: 19, from: 0, to: 28, y0: 0, courses: wallCourses, thickness: 2, color: rockColor,
    openings: [{ from: 10, to: 14, yStart: 0, yEnd: 6 * ARCH_BRICK_H }],
  })
  // South wall X[0,28] Z[47,49] with high emerald cavern light fissures.
  // Leave original numbering in place even when the two rear arches replace
  // these pieces. Landing, gate, roof cutaway and the north silhouette stay put.
  const wallStart = b.bricks.length
  b.wallSegment({
    axis: 'x',
    fixed: 47,
    from: 0,
    to: 28,
    y0: 0,
    courses: wallCourses,
    thickness: 2,
    color: rockColor,
    openings: [
      { from: 6, to: 10, yStart: 4 * ARCH_BRICK_H, yEnd: 7 * ARCH_BRICK_H, glazeColor: 'trans-green' },
      { from: 18, to: 22, yStart: 4 * ARCH_BRICK_H, yEnd: 7 * ARCH_BRICK_H, glazeColor: 'trans-green' },
    ],
  })
  const wallEnd = b.bricks.length
  // West wall X[0,2] & East wall X[26,28] along Z[21,47] with twin emerald crystal slits each
  for (const fixedX of [0, 26]) {
    b.wallSegment({
      axis: 'z',
      fixed: fixedX,
      from: 21,
      to: 47,
      y0: 0,
      courses: wallCourses,
      thickness: 2,
      color: rockColor,
      openings: [
        { from: 25, to: 29, yStart: 4 * ARCH_BRICK_H, yEnd: 7 * ARCH_BRICK_H, glazeColor: 'trans-green' },
        { from: 37, to: 41, yStart: 4 * ARCH_BRICK_H, yEnd: 7 * ARCH_BRICK_H, glazeColor: 'trans-green' },
      ],
    })
  }

  // Six towering interior stone columns (8 courses y = 0.4..10.0 + 2 plate caps 10.0..10.8) supporting the mountain vault
  for (const [px, pz] of [
    [5, 24], [21, 24],
    [5, 32], [21, 32],
    [5, 42], [21, 42],
  ] as const) {
    const startY = pz >= 40 ? 2.0 : ARCH_PLATE_H
    const courses = pz >= 40 ? 7 : 8
    const capY = normalizeYStud(startY + courses * ARCH_BRICK_H)
    b.pillar({ x: px, z: pz, y0: startY, courses, color: 'gray', baseColor: 'black', capitalColor: 'green' })
    for (let cy = capY; cy < wallTopY - 1e-4; cy = normalizeYStud(cy + ARCH_PLATE_H)) {
      b.place('plate-2x2', 'gray', px, cy, pz, 0, { tag: 'pillar', onConflict: 'skip' })
    }
  }

  // Interior sanctuary treasure chalice & glowing braziers on the southern dais (y = 2.0)
  b.place('hogwarts-ldraw-2343', 'lego-297', 13, 2.0, 44, 0, { tag: 'interior' })
  b.place('round-1x1-plate', 'orange', 10, 2.0, 44, 0, { tag: 'interior' })
  b.place('round-1x1-plate', 'orange', 17, 2.0, 44, 0, { tag: 'interior' })

  const stalactites = [
    { x: 8, z: 24, lengthCourses: 2 },
    { x: 18, z: 24, lengthCourses: 2 },
    { x: 8, z: 30, lengthCourses: 1 },
    { x: 18, z: 30, lengthCourses: 1 },
    { x: 8, z: 36, lengthCourses: 2 },
    { x: 18, z: 36, lengthCourses: 2 },
    { x: 10, z: 43, lengthCourses: 2 },
    { x: 17, z: 43, lengthCourses: 2 },
  ]
  if (expanded) {
    buildCuiyunRidge(b, wallTopY)
    for (const { x, z, lengthCourses } of stalactites) {
      b.place('brick-2x2', 'gray', x, wallTopY - ARCH_BRICK_H, z, 0, { tag: 'roof' })
      if (lengthCourses === 2) b.place('brick-1x1', 'black', x, wallTopY - 2 * ARCH_BRICK_H, z, 0, { tag: 'roof' })
    }
  } else {
    buildVaultedCaveRoof(b, {
      x0: 0, x1: 28, z0: 19, z1: 49, yBase: wallTopY,
      rockColor: 'gray', accentColor: 'black', foliageColor: 'green', stalactites,
    })
  }

  if (!rainCourt) return { bricks: b.bricks, roofBrickIds: b.getRoofBrickIds() }

  const rear = new ArchitectureBuilder('xy-cuiyun-arches')
  rear.wallSegment({
    axis: 'x', fixed: 47, from: 0, to: 28, y0: 0, courses: 7, thickness: 2, color: rockColor,
    openings: [
      { from: 6, to: 10, yStart: 0, yEnd: 8.4 },
      { from: 18, to: 22, yStart: 0, yEnd: 8.4 },
    ],
  })
  return { bricks: [...b.bricks.slice(0, wallStart), ...rear.bricks, ...b.bricks.slice(wallStart, wallEnd).filter(p => p.pose.yStud >= 8.4), ...b.bricks.slice(wallEnd)], roofBrickIds: b.getRoofBrickIds() }
}

/** ⑦ 积雷山摩云洞: X[12,26] Z[-21,-9] (14x12), 10.8H rock cavern + tall timber gatehouse open X[18,22] (7.2 headroom). */
const buildMoyunCave = () => {
  const s = createBrickSink('moyun')
  // Full studded floor X[14,24] Z[-19,-11] (10x8)
  s.plateStripX(14, 24, -19, -11, 0, 'gray')

  // Solid 2-stud-thick dark-gray rock walls on N, W, E (6 courses = 7.2 studs)
  s.wallX2(12, 26, -21, 0, 6, std2('gray'))
  s.wallZ2(12, -19, -11, 0, 6, std2('gray'))
  s.wallZ2(24, -19, -11, 0, 6, std2('gray'))

  // South wooden log gatehouse Z[-11,-9] (6 courses = 7.2 studs) leaving 4-stud entrance X[18,22]
  for (let layer = 0; layer < 6; layer += 1) {
    const y = normalizeYStud(layer * BRICK_H)
    for (const x of [12, 14, 16, 22, 24]) {
      s.place('hogwarts-ldraw-30136', 'lego-70', x, y, -11, 0)
      s.place('hogwarts-ldraw-30136', 'lego-70', x, y, -10, 0)
    }
  }
  // Twin 6-stud timber arches 92950 spanning X[17,23] at y = 7.2 (headroom 7.2 for Bull Demon King!)
  s.place('hogwarts-ldraw-92950', 'lego-70', 17, 7.2, -11, 0)
  s.place('hogwarts-ldraw-92950', 'lego-70', 17, 7.2, -10, 0)
  s.place('brick-2x4', 'brown', 18, 8.4, -11, 0)

  // Steep dark-gray mountain crags atop 2-stud walls (height 10.8, 100% supported!)
  s.place('hogwarts-ldraw-38317', 'lego-72', 13, 7.2, -21, 0)
  s.place('hogwarts-ldraw-38317', 'lego-72', 17, 7.2, -21, 0)
  s.place('hogwarts-ldraw-38317', 'lego-72', 21, 7.2, -21, 0)
  s.place('hogwarts-ldraw-3678b', 'lego-72', 12, 7.2, -16, 0)
  s.place('hogwarts-ldraw-3678b', 'lego-72', 24, 7.2, -16, 0)
  s.place('round-1x1-plate', 'orange', 15, 7.2, -10, 0)
  s.place('round-1x1-plate', 'orange', 24, 7.2, -10, 0)

  return s.bricks
}

/** ⑧a / ⑧b 火焰山北段 & 南段: shared sealed core; expanded swaps the cap above it. */
const buildFlamingMountainRidge = (key: string, z0: number, z1: number, expanded: boolean) => {
  const s = createBrickSink(key)
  // Tier 1 (y = 0..7.2, full 12-stud width X[-14,-2]):
  // Core 4-stud-wide staggered red/orange volcanic spine X[-10,-6]
  s.wallZ2(-10, z0, z1, 0, 6, flame2)
  s.wallZ2(-8, z0, z1, 0, 6, (z, layer, len) => flame2(z + 1, layer + 1, len))
  // West & East cliff flanks using 6082 (4x10x7.2) + end bastions sealing all the way to z1
  const spanLen = z1 - z0
  let covered = 0
  for (let offset = 0; offset + 10 <= spanLen; offset += 10) {
    s.place('hogwarts-ldraw-6082', 'lego-28', -14, 0, z0 + offset, 1)
    s.place('hogwarts-ldraw-6082', 'lego-28', -6, 0, z0 + offset, 1)
    covered = offset + 10
  }
  if (z0 + covered < z1) {
    const tailZ = z0 + covered
    s.wallZ2(-14, tailZ, z1, 0, 6, flame2)
    s.wallZ2(-12, tailZ, z1, 0, 6, flame2)
    s.wallZ2(-6, tailZ, z1, 0, 6, flame2)
    s.wallZ2(-4, tailZ, z1, 0, 6, flame2)
  }

  // Tier 2 (y = 7.2..10.8): Core spine rises 3 more layers (X[-10,-6]) flanked cleanly by 6082 rock panels!
  s.wallZ2(-10, z0 + 2, z1 - 2, 7.2, 3, (z, layer, len) => flame2(z, layer + 2, len))
  s.wallZ2(-8, z0 + 2, z1 - 2, 7.2, 3, (z, layer, len) => flame2(z + 1, layer + 3, len))

  if (expanded) return buildVolcanicRidge(s.bricks, z1 < 0)

  // Tier 3 (y = 10.8..14.4): Centered 2x2 volcanic peaks & cones seated 100% on flat brick tops (ZERO slope collisions!)
  for (let z = z0 + 2; z + 2 <= z1 - 2; z += 4) {
    s.place('brick-2x2', z % 8 === 0 ? 'red' : 'orange', -9, 10.8, z, 0)
    s.place('cone-2x2', z % 8 === 0 ? 'orange' : 'yellow', -9, 12.0, z, 0)
    if (z + 2 < z1 - 2) {
      s.place('round-1x1-plate', 'yellow', -10, 10.8, z + 2, 0)
      s.place('round-1x1-plate', 'red', -7, 10.8, z + 2, 0)
      if (z + 4 <= z1 - 2) {
        s.place('round-1x1-plate', 'orange', -8, 10.8, z + 2, 0)
      }
    }
  }

  return s.bricks
}

/** 机关① 火焰墙: X[-10,-6] Z[-6,6] (4x12), 9.6H blazing barrier completely sealing the central pass when visible. */
const buildFireWall = () => {
  const s = createBrickSink('firewall')
  // Solid 4-stud-wide, 5-course (6.0-stud) staggered fiery wall
  s.wallZ2(-10, -6, 6, 0, 5, (z, layer, len) => ({
    id: len === 4 ? 'brick-2x4' : 'brick-2x2',
    color: (Math.abs(z) + layer) % 2 === 0 ? 'orange' : 'red',
  }))
  s.wallZ2(-8, -6, 6, 0, 5, (z, layer, len) => ({
    id: len === 4 ? 'brick-2x4' : 'brick-2x2',
    color: (Math.abs(z) + layer) % 2 === 0 ? 'red' : 'orange',
  }))
  // Centered 2-stud fire crest (y = 6.0..7.2) + flat-seated flame cones (y = 7.2..9.6) & ember studs
  s.wallZ2(-9, -6, 6, 6.0, 1, flame2)
  for (let z = -6; z < 6; z += 2) {
    s.place('cone-2x2', z % 4 === 0 ? 'orange' : 'yellow', -9, 7.2, z, 0)
    s.place('round-1x1-plate', z % 4 === 0 ? 'yellow' : 'red', -10, 6.0, z, 0)
    s.place('round-1x1-plate', z % 4 === 0 ? 'red' : 'orange', -7, 6.0, z + 1, 0)
  }

  return s.bricks
}

/** ⑨ 小须弥山: X[-46,-22] Z[-38,-20] (24x18), enclosed hermitage enclave with 14.0H double-eaved Pagoda Sanctuary. */
const buildXumiMountain = () => {
  const s = createBrickSink('xumi')
  // Solid 2-stud-thick outer sanctuary walls (6 courses = 7.2 studs, 100% enclosed enclave)
  s.wallX2(-46, -22, -38, 0, 6, std2('tan'))
  s.wallX2(-46, -22, -22, 0, 6, std2('tan'))
  s.wallZ2(-46, -36, -22, 0, 6, std2('gray'))
  s.wallZ2(-24, -36, -22, 0, 6, std2('gray'))

  // Full studded meditation courtyard inside X[-44,-24] Z[-36,-22] (keeps (-34,-28) open for Lingji!)
  s.plateStripX(-44, -24, -36, -22, 0, 'tan')

  // North 4-stud-deep Pagoda Sanctuary base X[-42,-26] Z[-38,-34] (adds inner 2-stud backing wall to y = 7.2)
  s.wallX2(-42, -26, -36, PLATE_H, 5, std2('tan'))
  s.plateStripX(-42, -26, -36, -34, 6.4, 'tan')
  s.plateStripX(-42, -26, -36, -34, 6.8, 'tan')
  // Solid sanctuary deck at y = 7.2..7.6 (X[-42,-26] Z[-38,-34])
  s.place('plate-4x6', 'tan', -42, 7.2, -38, 0)
  s.place('plate-2x4', 'tan', -36, 7.2, -38, 0)
  s.place('plate-2x4', 'tan', -36, 7.2, -36, 0)
  s.place('plate-4x6', 'tan', -32, 7.2, -38, 0)

  // Second-tier Pagoda Hall (X[-40,-28] Z[-38,-34], y = 7.6..11.2) + centered 4x4 pagoda cap 4742 (14.0H!)
  s.place('slope-2x2', 'brown', -42, 7.6, -38, 3)
  s.place('slope-2x2', 'brown', -42, 7.6, -36, 3)
  s.place('slope-2x2', 'brown', -28, 7.6, -38, 1)
  s.place('slope-2x2', 'brown', -28, 7.6, -36, 1)
  s.wallX2(-40, -28, -38, 7.6, 3, (_pos, layer, len) => ({ id: len === 4 ? 'brick-2x4' : 'brick-2x2', color: layer === 1 ? 'red' : 'tan' }))
  s.wallX2(-40, -28, -36, 7.6, 3, (_pos, layer, len) => ({ id: len === 4 ? 'brick-2x4' : 'brick-2x2', color: layer === 1 ? 'red' : 'tan' }))
  s.place('plate-4x6', 'tan', -40, 11.2, -38, 0)
  s.place('plate-4x6', 'tan', -34, 11.2, -38, 0)
  s.place('cone-2x2', 'yellow', -39, 11.6, -37, 0)
  s.place('hogwarts-ldraw-4742', 'lego-72', -36, 11.6, -38, 0)
  s.place('cone-2x2', 'yellow', -31, 11.6, -37, 0)

  // South wall mountain crags & corner lanterns (100% seated on 2-stud walls)
  for (const x of [-44, -36, -28]) s.place('hogwarts-ldraw-3678b', 'lego-71', x, 7.2, -22, 0)
  s.place('round-1x1-plate', 'yellow', -40, 7.2, -22, 0)
  s.place('round-1x1-plate', 'yellow', -30, 7.2, -22, 0)

  // Interior Zen altar in front of sanctuary (X[-37,-31] Z[-34,-32], integer studs)
  s.place('plate-2x6', 'tan', -37, PLATE_H, -34, 0)
  s.place('hogwarts-ldraw-90398', 'lego-297', -34, 0.8, -34, 0)
  s.place('hogwarts-ldraw-2343', 'lego-297', -36, 0.8, -34, 0)
  s.place('hogwarts-ldraw-2343', 'lego-297', -32, 0.8, -34, 0)

  return s.bricks
}

/** ⑩ 西去大道: X[-48,-22] Z[-8,18] (26x26), grand highway, milestone archway & 13.2H double-eaved Pavilion (ZERO floating!). */
const buildWestRoad = (expanded: boolean) => {
  const s = createBrickSink('westroad')
  // Wide ceremonial westward highway Z[-4,2] (26x6) + green roadside verges anchoring exact X[-48,-22] Z[-8,18]
  s.plateStripX(-48, -22, -4, 2, 0, 'tan')
  s.plateStripX(-48, -22, -8, -4, 0, 'green')
  s.plateStripX(-48, -22, 2, 6, 0, 'green')
  // SW & SE meadow anchors to cover X[-48,-22] Z[6,18]
  s.place('plate-4x6', 'green', -48, 0, 14, 0)
  s.place('plate-2x4', 'green', -24, 0, 14, 1)

  // Milestone arch: match the road at the sill, not the grey of the piers.
  // Timber capitals lift both arches together from 4.8 to 6 studs clear.
  const lift = expanded ? BRICK_H : 0
  s.place('plate-2x6', expanded ? 'tan' : 'gray', -47, 0, 7, 0)
  s.pillar('brick-2x2', 'gray', -47, 7, PLATE_H, 4)
  s.pillar('brick-2x2', 'gray', -43, 7, PLATE_H, 4)
  if (expanded) {
    // Independent sequence keeps the road, crest and pavilion IDs stable.
    const caps = createBrickSink('westroad-cap')
    for (const x of [-47, -43]) caps.place('brick-2x2', 'brown', x, 5.2, 7)
    s.bricks.push(...caps.bricks)
  }
  s.place('hogwarts-ldraw-92950', 'lego-19', -47, 5.2 + lift, 7, 0)
  s.place('hogwarts-ldraw-92950', 'lego-19', -47, 5.2 + lift, 8, 0)
  s.place('plate-2x6', 'red', -47, 6.4 + lift, 7, 0)
  s.place('slope-2x2', 'yellow', -47, 6.8 + lift, 7, 3)
  s.place('brick-2x2', 'red', -45, 6.8 + lift, 7, 0)
  s.place('cone-2x2', 'yellow', -45, 8.0 + lift, 7, 0)
  s.place('slope-2x2', 'yellow', -43, 6.8 + lift, 7, 1)

  // Grand 10x10 Double-Eaved Wayside Pavilion (重檐大凉亭) at X[-34,-24] Z[6,16] (height 13.2, ZERO floating!)
  s.plateStripX(-34, -24, 6, 16, 0, 'tan')
  // Four sturdy 2x2 red-brown corner columns (5 courses = y 0.4..6.4, 6-stud open walk-throughs on all 4 sides!)
  s.pillar('hogwarts-ldraw-6143', 'lego-70', -34, 6, PLATE_H, 5)
  s.pillar('hogwarts-ldraw-6143', 'lego-70', -26, 6, PLATE_H, 5)
  s.pillar('hogwarts-ldraw-6143', 'lego-70', -34, 14, PLATE_H, 5)
  s.pillar('hogwarts-ldraw-6143', 'lego-70', -26, 14, PLATE_H, 5)

  // Interlocking cross-beam roof deck:
  // Layer A (y = 6.4..6.8): Two full-span 10x4 dark timber beams resting solidly on NW/NE and SW/SE corner columns!
  s.place('plate-4x10', 'black', -34, 6.4, 6, 0)
  s.place('plate-4x10', 'black', -34, 6.4, 12, 0)
  // Layer B (y = 6.8..7.2): Five 2x8 red plates spanning Z[7,15] across BOTH north & south beams + N/S yellow trim!
  for (let x = -34; x < -24; x += 2) {
    s.place('plate-2x8', 'red', x, 6.8, 7, 1)
  }
  s.place('plate-1x4', 'yellow', -34, 6.8, 6, 0)
  s.place('plate-1x4', 'yellow', -30, 6.8, 6, 0)
  s.place('plate-1x2', 'yellow', -26, 6.8, 6, 0)
  s.place('plate-1x4', 'yellow', -34, 6.8, 15, 0)
  s.place('plate-1x4', 'yellow', -30, 6.8, 15, 0)
  s.place('plate-1x2', 'yellow', -26, 6.8, 15, 0)

  // First-tier sweeping yellow eaves around outer 2-stud rim (y = 7.2) + solid 6x6 red pavilion core (y = 7.2..9.6)
  for (const x of [-34, -32, -30, -28, -26]) {
    s.place('slope-2x2', 'yellow', x, 7.2, 6, 0)
    s.place('slope-2x2', 'yellow', x, 7.2, 14, 2)
  }
  for (const z of [8, 10, 12]) {
    s.place('slope-2x2', 'yellow', -34, 7.2, z, 3)
    s.place('slope-2x2', 'yellow', -26, 7.2, z, 1)
  }
  s.wallX2(-32, -26, 8, 7.2, 2, std2('red'))
  s.wallX2(-32, -26, 12, 7.2, 2, std2('red'))
  s.wallZ2(-32, 10, 12, 7.2, 2, std2('red'))
  s.wallZ2(-28, 10, 12, 7.2, 2, std2('red'))
  s.pillar('brick-2x2', 'red', -30, 10, 7.2, 2) // solid center core under finial

  // Second-tier upper pavilion roof deck (y = 9.6..10.0) + 4x4 pagoda crown 4742 (height 12.4!)
  s.place('plate-2x6', 'yellow', -32, 9.6, 8, 0)
  s.place('plate-2x6', 'yellow', -32, 9.6, 10, 0)
  s.place('plate-2x6', 'yellow', -32, 9.6, 12, 0)
  s.place('hogwarts-ldraw-4742', 'lego-72', -31, 10.0, 9, 0)

  // Roadside shade tree near NW verge
  addFullTree(s, -46, -8, PLATE_H, { trunkLayers: 3, leafColor: 'green' })

  return s.bricks
}

/** 机关② 芭蕉洞门: X[10,14] Z[17,19] (4x2), 8.4H heavy timber gate sealing Banana Cave until hidden. */
const buildBananaGate = () => {
  const s = createBrickSink('bananagate')
  // Solid 4-stud-wide, 2-stud-deep wooden log gate (6 courses = 7.2 studs) + tan stone lintel (8.4 studs)
  for (let layer = 0; layer < 6; layer += 1) {
    const y = normalizeYStud(layer * BRICK_H)
    s.place('hogwarts-ldraw-30136', 'lego-70', 10, y, 17, 0)
    s.place('hogwarts-ldraw-30136', 'lego-70', 12, y, 17, 0)
    s.place('hogwarts-ldraw-30136', 'lego-70', 10, y, 18, 0)
    s.place('hogwarts-ldraw-30136', 'lego-70', 12, y, 18, 0)
  }
  s.place('brick-2x4', 'tan', 10, 7.2, 17, 0)
  s.place('round-1x1-plate', 'yellow', 10, 8.4, 17, 0)
  s.place('round-1x1-plate', 'yellow', 13, 8.4, 17, 0)

  return s.bricks
}

/** Main pilgrim highway & full-bodied pine / peach-grove trees outside all 13 structure boxes. */
const buildRoadsAndLandmarks = (expanded: boolean) => {
  const s = createBrickSink('road')
  // 1. Temple south gate -> Baihu Ridge north mouth: X[40,44] Z[-18,-12]
  s.plateStripZ(40, 44, -18, -12, 0, 'tan')
  // 2. Baihu Ridge south mouth -> Bowl Cave north mouth: X[38,42] Z[12,18]
  s.plateStripZ(38, 42, 12, 18, 0, 'gray')
  // 3. Baihu Ridge west mouth -> Black Pine Forest -> Earth God Temple east door: X[18,28] Z[-2,2]
  s.plateStripX(18, 28, -2, 2, 0, 'tan')
  // 4. Earth God Temple west door -> Fire Wall east face: X[-6,4] Z[-2,2]
  s.plateStripX(-6, 4, -2, 2, 0, 'tan')
  // 5. Fire Wall west face -> West Road east edge: X[-22,-10] Z[-2,2]
  s.plateStripX(-22, -10, -2, 2, 0, 'tan')
  // 6. Earth God Temple south -> Banana Gate north face: X[10,14] Z[7,17]
  s.plateStripZ(10, 14, 7, 17, 0, 'gray')
  // 7. Black Pine Forest -> Moyun Cave south porch: X[18,22] Z[-9,-2]
  s.plateStripZ(18, 22, -9, -3, 0, 'gray')

  // Black Pine Forest full-bodied trees (strictly outside all roads & structures, keeping (22,0) wide open!)
  addFullTree(s, 19, 3, 0, { trunkLayers: 3, leafColor: 'green' })
  addFullTree(s, 23, 3, 0, { trunkLayers: 3, leafColor: 'green' })
  addFullTree(s, 23, -7, 0, { trunkLayers: 3, leafColor: 'green' })

  // South Mountain Peach Grove full-bodied peach trees near (44,-14) (east of road X[40,44], inside Z[-17,-13])
  addFullTree(s, 46, -17, expanded ? PLATE_H : 0, { trunkLayers: 3, leafColor: 'green', peachFruits: true })

  return s.bricks
}

// The eastern precinct uses the same building specifications and orthogonal
// placement as MCP. Its landscape is authored around the playable walkways.
const pilgrimModule = (addition: SceneArchitectureAddition) => {
  const { bricks, structure } = placeModule(addition)
  return { bricks, roofBrickIds: structure.roofBrickIds }
}

const buildSutraStudy = () => {
  const hall = pilgrimModule({ id: 'xy-sutra', intent: 'hall', scale: 'standard', palette: 'sandstone', x: 74, z: -62, rotation: 0 })
  const s = createBrickSink('study')
  // A lacquer case beneath the west windows and an open reading desk opposite.
  // Leave a visitor aisle on either side of the original offering table.
  const spines: BrickColor[] = ['red', 'tan', 'tan', 'brown', 'black', 'tan', 'red', 'red']
  s.place('plate-2x8', 'brown', 77, 0.8, -58, 1)
  spines.forEach((color, i) => s.place('brick-1x2', color, 77, 1.2, -58 + i))
  s.place('plate-2x8', 'brown', 77, 2.4, -58, 1)
  for (const y of [0.8, 2.4]) s.place('plate-2x4', 'brown', 89, y, -56, 1)
  for (const z of [-56, -53]) s.place('brick-1x2', 'brown', 89, 1.2, z)
  s.place('round-1x1-plate', 'black', 90, 2.8, -56)
  s.place('brick-1x1', 'trans-orange', 90, 3.2, -56)
  s.place('round-1x1-plate', 'red', 90, 4.4, -56)
  // Contrasting bindings flank a pale sheet. Only the roof belongs to the
  // cutaway; all three pieces of furniture should stay visible from above.
  for (const [x, y, z] of [[82, 2.4, -58], [77, 2.8, -52]]) {
    s.place('plate-1x2', 'red', x, y, z)
    s.place('plate-1x2', 'tan', x, y + 0.4, z)
    s.place('tile-1x2', 'brown', x, y + 0.8, z)
  }
  s.place('tile-1x2', 'white', 89, 2.8, -54)
  s.place('tile-1x2', 'tan', 84, 2.4, -58)
  return { ...hall, bricks: [...hall.bricks, ...s.bricks] }
}

const addStoneLantern = (s: BrickSink, x: number, z: number) => {
  s.place('brick-2x2', 'gray', x, PLATE_H, z)
  s.pillar('brick-1x1', 'brown', x, z, 1.6, 2)
  s.pillar('brick-1x1', 'brown', x + 1, z + 1, 1.6, 2)
  s.place('plate-2x2', 'red', x, 4, z)
  for (const dz of [0, 1]) s.place('brick-1x2', 'orange', x, 4.4, z + dz)
  s.place('plate-2x2', 'yellow', x, 5.6, z)
  s.place('slope-2x2', 'gray', x, 6, z)
}

/** East porch on the existing four-stud bank. Two overlapping courses span
 * the full eight-stud doorway, with the lanterns outside the walking lane. */
const addLotusPorch = (s: BrickSink) => {
  for (const z of [-41, -31]) {
    s.place('brick-2x2', 'gray', 65, PLATE_H, z)
    s.pillar('brick-2x2', 'red', 65, z, 1.6, 6)
    s.place('plate-2x2', 'yellow', 65, 8.8, z)
    s.place('plate-2x2', 'brown', 65, 9.2, z)
    s.place('plate-2x2', 'yellow', 65, 10, z)
    s.place('plate-2x2', 'yellow', 65, 12, z)
  }
  for (const z of [-39, -32]) {
    s.place('brick-1x1', 'red', 66, 8.4, z)
    s.place('brick-1x1', 'trans-orange', 66, 7.2, z)
    s.place('round-1x1-plate', 'yellow', 66, 6.8, z)
  }
  for (const z of [-41, -35]) s.place('plate-2x6', 'brown', 65, 9.6, z, 1)
  s.place('plate-2x8', 'red', 65, 10, -39, 1)
  for (let z = -41; z < -29; z += 2) {
    s.place('plate-2x4', 'brown', 64, 10.4, z)
    const tile = z === -41 || z === -31 ? 'yellow' : 'red'
    s.place('slope-2x2', tile, 64, 10.8, z, 3)
    s.place('slope-2x2', tile, 66, 10.8, z, 1)
  }
  s.place('plate-2x8', 'yellow', 65, 12, -39, 1)
}

const buildLotusCourt = () => {
  const s = createBrickSink('lotus')
  // The two stone banks are level with the temple, one plate below the
  // crossing. Cross-bond the east/west deck over the blue pond plates.
  for (const x of [64, 100]) {
    s.plateStripZ(x, x + 4, -46, -20, 0, 'tan')
    for (const z of [-44, -28]) addStoneLantern(s, x + 1, z)
  }
  s.plateStripZ(68, 100, -46, -20, 0, 'blue')
  s.plateStripX(68, 100, -46, -44, PLATE_H, 'gray')
  s.plateStripX(68, 100, -24, -20, PLATE_H, 'gray')
  // Pale stone points to the sandstone study, vermilion to the mountain gate.
  s.plateStripX(80, 88, -44, -38, PLATE_H, 'tan')
  s.plateStripX(80, 88, -38, -24, PLATE_H, 'red')
  for (const x of [68, 88]) {
    s.plateStripX(x, x + 12, -38, -32, PLATE_H, 'tan')
    for (const z of [-38, -33]) {
      s.wallX1(x, x + 12, z, 0.8, 1, std1('white'))
      for (const offset of [0, 5, 11]) s.place('round-1x1-plate', 'yellow', x + offset, 2, z)
    }
    for (const z of [-44, -32]) {
      // Offset paired water lilies, buds and ripples rather than a uniform blue slab.
      for (const dx of [2, 8]) {
        const dz = (x === 68) === (dx === 2) ? 1 : 3
        s.place('plate-2x2', 'green', x + dx, PLATE_H, z + dz)
        s.place('round-1x1-plate', 'pink', x + dx, 0.8, z + dz)
        s.place('round-1x1-plate', 'white', x + dx + 1, 0.8, z + dz + 1)
        s.place('plate-1x4', 'cyan', x + dx - 1, PLATE_H, z + (dz === 1 ? 4 : 1))
      }
    }
  }
  for (const x of [80, 87]) {
    s.wallZ1(x, -44, -38, 0.8, 1, std1('white'))
    s.wallZ1(x, -32, -24, 0.8, 1, std1('white'))
    for (const z of [-44, -39, -32, -25]) s.place('round-1x1-plate', 'yellow', x, 2, z)
  }
  addLotusPorch(s)
  return s.bricks
}

const buildPeachTrail = () => {
  const s = createBrickSink('orchard')
  // Redirection cues: follow the tan road to the ridge or loop back by
  // the white stone footbridge. Neither bridge is a teleport or a shortcut.
  for (const [z0, z1] of [[-10, -4], [4, 12], [18, 20]]) {
    for (const [x0, x1] of [[52, 56], [60, 64], [72, 80], [88, 116]]) {
      s.plateStripX(x0, x1, z0, z1, 0, 'green')
    }
    s.plateStripZ(56, 60, z0, z1, 0, 'gray')
    s.plateStripZ(80, 88, z0, z1, 0, 'tan')
  }
  s.plateStripZ(64, 72, -10, 20, 0, 'blue')
  for (const [z0, z1] of [[-4, 4], [12, 18]]) {
    const roadColor = z0 === -4 ? 'tan' : 'gray'
    s.plateStripX(52, 64, z0, z1, 0, roadColor)
    s.plateStripX(72, 88, z0, z1, 0, roadColor)
    s.plateStripX(88, 116, z0, z1, 0, 'green')
    s.plateStripX(64, 72, z0, z1, PLATE_H, z0 === -4 ? 'red' : 'white')
    for (const z of [z0, z1 - 1]) {
      s.wallX1(64, 72, z, 0.8, 1, std1('brown'))
      for (const x of [64, 71]) s.place('round-1x1-plate', 'yellow', x, 2, z)
    }
  }
  for (const x of [74, 90]) addStoneLantern(s, x, -8)
  for (const x of [60, 74]) addStoneLantern(s, x, 8)
  // Low fruit trees beside the bridges leave a view across the water. Tall
  // blossom groups climb into the distant cliffs instead of a flat orchard.
  for (const [x, z, layers, blossom] of [
    [52, -9, 4], [60, -9, 3, true], [52, 6, 4], [76, 5, 4],
    [90, 0, 3], [94, -8, 4], [99, -5, 6, true], [90, 8, 3],
    [96, 6, 5], [102, 3, 4], [91, 14, 4], [99, 13, 3], [105, 11, 6, true],
  ] as const) {
    addFullTree(s, x, z, PLATE_H, { trunkLayers: layers, leafColor: blossom ? 'pink' : 'green', peachFruits: true })
  }
  // Break the eastern skyline into a succession of staggered cliffs.
  for (const [x, z] of [[106, -10], [111, -4], [110, 8]]) {
    s.place('hogwarts-ldraw-6082', 'lego-28', x, PLATE_H, z, 1)
    s.place('hogwarts-ldraw-47543', 'lego-72', x, 7.6, z + 1, 1)
  }
  return s.bricks
}

const buildTempleGardens = () => {
  const s = createBrickSink('garden')
  // Join the three roofs to the main compound with walled pine gardens.
  for (const x of [64, 94]) {
    s.plateStripX(x, x + 10, -62, -46, 0, 'green')
    s.wallX2(x, x + 10, -62, PLATE_H, 3, std2('white'))
    s.plateStripX(x, x + 10, -62, -60, 4, 'gray')
    addFullTree(s, x + 1, -56, PLATE_H, { trunkLayers: 6 })
    addFullTree(s, x + 5, -51, PLATE_H, { trunkLayers: 4 })
  }
  for (const [x0, x1, z0, z1] of [
    [104, 116, -62, -44], [104, 116, -26, -10], [64, 70, -20, -10], [98, 104, -20, -10], [52, 64, -18, -10],
  ]) {
    s.plateStripX(x0, x1, z0, z1, 0, 'green')
    addFullTree(s, x0 + 1, z0 + 1, PLATE_H, { trunkLayers: 5 })
    addFullTree(s, x1 - 5, z1 - 5, PLATE_H, { trunkLayers: 3, peachFruits: true })
  }
  for (const [x, z] of [[111, -62], [110, -26]]) {
    s.place('hogwarts-ldraw-6082', 'lego-28', x, PLATE_H, z, 1)
    s.place('hogwarts-ldraw-47543', 'lego-72', x, 7.6, z + 1, 1)
  }
  // East bank: the pavilion sits beyond a separate walk, not on the pool edge.
  s.plateStripX(104, 120, -38, -32, 0, 'tan')
  s.plateStripX(104, 112, -42, -38, 0, 'green')
  s.plateStripX(108, 116, -32, -28, 0, 'green')
  s.plateStripX(114, 120, -43, -39, 0, 'green')
  s.plateStripX(116, 120, -32, -28, 0, 'green')
  addFullTree(s, 108, -41, PLATE_H, { trunkLayers: 4 })
  addStoneLantern(s, 105, -40)
  addStoneLantern(s, 117, -30)

  // Close the bare seam between the south door and the ridge. The two
  // stone shoulders flank the original four-stud shortcut without a step.
  s.plateStripX(28, 38, -18, -12, 0, 'green')
  s.plateStripX(46, 52, -18, -12, 0, 'green')
  for (const x of [38, 44]) s.plateStripZ(x, x + 2, -18, -12, 0, 'gray')
  addFullTree(s, 30, -17, PLATE_H, { trunkLayers: 4 })
  addStoneLantern(s, 36, -16)

  // Low, staggered banks carry the temple plinth into the pines and break
  // up the otherwise straight outer edge. Keep the west pass open.
  for (const [x, end, z] of [[28, 34, -54], [34, 44, -58], [44, 50, -56], [50, 58, -60], [58, 64, -58]]) {
    s.plateStripZ(x, end, z, -52, 0, 'green')
  }
  for (const x of [36, 52]) {
    s.place('brick-2x4', 'gray', x, PLATE_H, -56)
    s.place('slope-2x2', 'gray', x, 1.6, -56)
    s.place('slope-2x2', 'green', x + 2, 1.6, -56)
  }

  // Let the brook widen into a spring rather than terminating in a
  // ruler-straight strip of blue. The orchard footpath bends back to the cave.
  s.plateStripX(42, 52, 12, 18, 0, 'green')
  s.plateStripX(44, 52, 14, 16, PLATE_H, 'gray')
  s.plateStripX(52, 56, 20, 40, 0, 'green')
  s.plateStripX(60, 64, 20, 24, 0, 'green')
  s.plateStripZ(56, 60, 20, 40, 0, 'tan')
  s.plateStripX(52, 60, 40, 44, 0, 'tan')
  s.plateStripX(52, 60, 44, 48, 0, 'green')
  addFullTree(s, 52, 26, PLATE_H, { trunkLayers: 5 })
  addStoneLantern(s, 54, 36)
  addStoneLantern(s, 54, 45)
  s.plateStripX(64, 72, 20, 24, 0, 'blue')
  s.plateStripX(72, 80, 20, 24, 0, 'green')
  s.plateStripX(60, 76, 24, 28, 0, 'blue')
  s.plateStripX(62, 74, 28, 30, 0, 'blue')
  for (const [x, end, z] of [[80, 86, 22], [88, 98, 24], [98, 104, 22], [104, 112, 26], [112, 116, 22]]) {
    s.plateStripZ(x, end, 20, z, 0, 'green')
  }
  for (const [x, z] of [[60, 24], [62, 28], [70, 28], [72, 24], [104, 22]]) {
    s.place('brick-2x4', 'gray', x, PLATE_H, z)
    s.place('slope-2x2', 'green', x, 1.6, z, 2)
    s.place('slope-2x2', 'gray', x + 2, 1.6, z, 2)
  }
  s.place('plate-1x4', 'cyan', 66, PLATE_H, 26)
  return s.bricks
}

// ---------------------------------------------------------------------------
// Public deterministic BuildPlan entry point

export const buildJourneyWestMapPlan = (
  locale: Locale = 'zh-CN', edition: JourneyWestEdition = 'expanded', moyun: JourneyWestEdition = edition, rainCourt = false,
): BuildPlan => {
  const zh = locale === 'zh-CN'
  const expanded = edition === 'expanded'
  const expandedMoyun = moyun === 'expanded'
  const bounds = expanded ? JOURNEY_WEST_MAP_BOUNDS : JOURNEY_WEST_CLASSIC_MAP_BOUNDS

  const builders: Record<JourneyWestStructureId, () => PlacedBrick[] | { bricks: PlacedBrick[]; roofBrickIds?: string[] }> = {
    'struct-ancient-temple': () => buildAncientTemple(expanded),
    'struct-baihu-ridge': () => buildBaihuRidge(expanded),
    'struct-bowl-cave': () => buildBowlCave(expanded),
    'struct-huaguo-mountain': expanded ? () => openHuaguoWaterCurtain(reshapeHuaguoRim(buildHuaguoMountain())) : buildHuaguoMountain,
    'struct-earth-god-temple': () => buildEarthGodTemple(expanded),
    'struct-banana-cave': () => buildBananaCave(expanded, expanded && rainCourt),
    'struct-moyun-cave': expandedMoyun ? buildMoyunChamber : buildMoyunCave,
    'struct-flaming-mountain-north': () => buildFlamingMountainRidge('flame-n', bounds.minZ, -6, expanded),
    'struct-flaming-mountain-south': () => buildFlamingMountainRidge('flame-s', 6, bounds.maxZ, expanded),
    'struct-fire-wall': buildFireWall,
    'struct-xumi-mountain': expanded ? buildExpandedMeru : buildXumiMountain,
    'struct-west-road': () => buildWestRoad(expanded),
    'struct-banana-gate': buildBananaGate,
    'struct-xy-lotus-court': buildLotusCourt,
    'struct-xy-sutra-hall': buildSutraStudy,
    'struct-xy-tea-pavilion': () => pilgrimModule({ id: 'xy-tea', intent: 'pavilion', scale: 'standard', palette: 'jade', x: 120, z: -43, rotation: 1 }),
    'struct-xy-mountain-gate': () => pilgrimModule({ id: 'xy-gate', intent: 'gate', scale: 'grand', palette: 'vermilion', x: 70, z: -20, rotation: 0 }),
    'struct-xy-peach-trail': buildPeachTrail,
    'struct-xy-moonwell': buildMoonwell,
  }

  const allBricks: PlacedBrick[] = []
  const structures: BrickStructure[] = []
  const steps: BuildStep[] = []

  const moyunSpec = (expandedMoyun ? JOURNEY_WEST_STRUCTURE_SPECS : classicStructureSpecs).find(s => s.id === 'struct-moyun-cave')!
  for (const base of expanded ? JOURNEY_WEST_STRUCTURE_SPECS : classicStructureSpecs) {
    const spec = base.id === moyunSpec.id ? moyunSpec : base
    const built = builders[spec.id]()
    const pieceList = Array.isArray(built) ? built : built.bricks
    const roofBrickIds = Array.isArray(built) ? undefined : built.roofBrickIds
    const brickIds = pieceList.map((brick) => brick.id)
    allBricks.push(...pieceList)
    structures.push({
      id: spec.id,
      name: zh ? spec.nameZh : spec.nameEn,
      description: zh ? spec.descriptionZh : spec.descriptionEn,
      brickIds,
      ...(roofBrickIds && roofBrickIds.length > 0 ? { roofBrickIds } : {}),
    })
    steps.push({
      id: `step-${spec.id}`,
      title: zh ? `搭建${spec.nameZh}` : `Build ${spec.nameEn}`,
      description: zh ? spec.descriptionZh : spec.descriptionEn,
      brickIds,
    })
  }

  const roadBricks = buildRoadsAndLandmarks(expanded)
  if (expanded) roadBricks.push(...buildTempleGardens(), ...buildFirePassVerge(), ...buildMeruFoothills())
  // The spring and lamps travel with the cave, not its area trigger.
  if (expandedMoyun) roadBricks.push(...buildMoyunApproach(), ...buildMoyunSpring())
  allBricks.push(...roadBricks)
  steps.push({
    id: 'step-xy-roads',
    title: zh ? '铺设取经主干道与林地' : 'Lay Pilgrim Roads & Groves',
    description: zh ? '铺设贯通古寺、白虎岭、黑松林、土地庙、芭蕉洞与火焰山的石板道路。' : 'Lay the connecting stone roads and landmark trees.',
    brickIds: roadBricks.map((brick) => brick.id),
  })

  return {
    id: 'scenario-journey-west-flaming-mountain-plan',
    title: zh ? '西游记：白虎岭与火焰山' : 'Journey to the West: White Bone Ridge & Flaming Mountain',
    prompt: (zh ? '西游记：三打白骨精与三借芭蕉扇世界地图' : 'Journey to the West world map: White Bone Ridge and Flaming Mountain')
      + (moyun === edition ? '' : zh ? `。摩云洞：${moyunSpec.descriptionZh}` : `. Cloud-Touching Cave: ${moyunSpec.descriptionEn}`),
    source: 'template-local',
    bricks: allBricks,
    steps,
    structures,
  }
}

// ---------------------------------------------------------------------------
// Stage 3: Cast (20 characters), initial state, and 6 node-graph storylines
// ---------------------------------------------------------------------------

export const JOURNEY_WEST_CAMPAIGN_ID = 'xy-journey-west'

export const JOURNEY_WEST_ENTITY_IDS = {
  wukong: 'xy-wukong',
  tang: 'xy-tang',
  bajie: 'xy-bajie',
  wujing: 'xy-wujing',
  whiteHorse: 'xy-white-horse',
  maiden: 'xy-maiden',
  oldwoman: 'xy-oldwoman',
  boneDemon: 'xy-bone-demon',
  baihuSpirit: 'xy-baihu-spirit',
  yellowRobe: 'xy-yellow-robe',
  bowlImp1: 'xy-bowl-imp-1',
  bowlImp2: 'xy-bowl-imp-2',
  huaguoMonkey: 'xy-huaguo-monkey',
  earthGod: 'xy-earth-god-flame',
  ironFan: 'xy-iron-fan',
  lingji: 'xy-lingji',
  bullKing: 'xy-bull-king',
  yumian: 'xy-yumian',
  nezha: 'xy-nezha',
  liJing: 'xy-li-jing',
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
    rotationRadians?: number
    controller?: 'rule' | 'player' | 'ai'
    maxHealth?: number
    essential?: boolean
    spark: WorldEntity['mind']['spark']
  },
): WorldEntity => {
  const definition = worldEntityDefinitionById.get(definitionId)
  if (!definition) throw new Error(`Unknown Journey West entity definition: ${definitionId}`)
  const entity = createWorldEntity(definition, {
    id: spec.id,
    decisionKey: spec.id,
    name: spec.name,
    description: spec.description,
    factionId: spec.factionId,
    controller: spec.controller ?? 'rule',
    transform: { x: spec.x, y: 0, z: spec.z, rotationRadians: spec.rotationRadians ?? 0 },
  })
  if (spec.maxHealth !== undefined) {
    entity.maxHealth = spec.maxHealth
    entity.health = spec.maxHealth
  }
  if (spec.essential) entity.essential = true
  entity.mind.spark = spec.spark
  return entity
}

const buildJourneyWestCast = (locale: Locale): WorldEntity[] => {
  const zh = locale === 'zh-CN'
  const E = JOURNEY_WEST_ENTITY_IDS
  return [
    createCastEntity('monkey-king', {
      id: E.wukong,
      name: zh ? '孙悟空' : 'Sun Wukong',
      description: zh ? '护送唐僧西行取经的大徒弟，火眼金睛识妖魔，手持金箍棒。' : 'The Monkey King and eldest disciple escorting Tang Sanzang west, armed with his golden-banded iron staff.',
      factionId: 'blue',
      controller: 'player',
      x: 40, z: -24,
      essential: true,
      spark: {
        motive: zh ? '护送师父平安越过白虎岭与火焰山，哪怕受委屈也不愿半途而废' : 'See Master safely past White Bone Ridge and Flaming Mountain, no matter the misunderstanding.',
        temperament: zh ? '机敏刚烈、疾恶如仇、嘴硬心软' : 'Sharp-witted, fierce against demons, proud yet deeply loyal.',
        voice: zh ? '爽朗利落、带点顽皮，遇妖时毫不留情' : 'Brisk and spirited, playful with allies and blunt toward demons.',
        initiative: 0.82,
      },
    }),
    createCastEntity('priest', {
      id: E.tang,
      name: zh ? '唐三藏' : 'Tang Sanzang',
      description: zh ? '发愿西天取经的圣僧，心怀慈悲、不忍错伤凡人，持有旅途全部线索。' : 'The compassionate monk bound for the Western Heaven, unwilling to harm innocents and keeper of every trail clue.',
      factionId: 'blue',
      x: 42, z: -24,
      maxHealth: 200,
      essential: true,
      spark: {
        motive: zh ? '慈悲济世、坚守戒律，带徒弟们安然西行求法' : 'Uphold compassion and monastic vows while leading his disciples west.',
        temperament: zh ? '仁厚执着、易轻信凡人表象，但知错能改' : 'Gentle and steadfast, easily moved by appearances yet honest when shown the truth.',
        voice: zh ? '温润庄重，常以佛理劝诫徒弟' : 'Measured and serene, gently admonishing his disciples.',
        initiative: 0.65,
      },
    }),
    createCastEntity('rake-warrior', {
      id: E.bajie,
      name: zh ? '猪八戒' : 'Zhu Bajie',
      description: zh ? '手持九齿钉耙的二师兄，贪吃爱唠叨，危急关头仍肯赴花果山请回大师兄。' : 'The second disciple wielding a nine-toothed rake—quick to grumble, yet willing to fly to Flower-Fruit Mountain when Master is in peril.',
      factionId: 'blue',
      x: 44, z: -24,
      essential: true,
      spark: {
        motive: zh ? '保住师父、早日过山歇脚，遇硬仗时记得请大师兄回来' : 'Keep Master safe, get past the mountains, and fetch Senior Brother when a demon proves too strong.',
        temperament: zh ? '嘴碎贪懒、爱在师父面前挑理，但关键时刻重义气' : 'Chatty and self-indulgent, quick to stir up trouble yet loyal when it counts.',
        voice: zh ? '接地气、带点夸张和抱怨' : 'Earthy, dramatic, and quick with a complaint.',
        initiative: 0.72,
      },
    }),
    createCastEntity('pikeman', {
      id: E.wujing,
      name: zh ? '沙悟净' : 'Sha Wujing',
      description: zh ? '挑担护法的三师弟，沉稳踏实，始终守在师父与白马左右。' : 'The steady third disciple carrying the luggage and guarding Master and the White Horse.',
      factionId: 'blue',
      x: 42, z: -28,
      maxHealth: 200,
      essential: true,
      spark: {
        motive: zh ? '稳住师徒人心，守好师父与行李' : 'Keep the fellowship steady and protect Master.',
        temperament: zh ? '忠厚寡言、沉着可靠' : 'Steadfast, quiet, and dependable.',
        voice: zh ? '恳切朴实，常劝师兄们和气商量' : 'Plainspoken and earnest, urging harmony among his brothers.',
        initiative: 0.45,
      },
    }),
    createCastEntity('white-horse', {
      id: E.whiteHorse,
      name: zh ? '白龙马' : 'White Dragon Horse',
      description: zh ? '西海龙王三太子化身的取经白马，危难时刻会现出龙身劝八戒请回大圣。' : 'The Dragon Prince transformed into Tang Sanzang’s white steed, ready to reveal his dragon form in crisis.',
      factionId: 'blue',
      x: 44, z: -27,
      essential: true,
      spark: {
        motive: zh ? '载师父西行，在师父被擒时提醒八戒去花果山请大师兄' : 'Carry Master west and urge Bajie to summon Wukong when disaster strikes.',
        temperament: zh ? '隐忍忠诚、识大体' : 'Patient, loyal, and perceptive.',
        voice: zh ? '清朗恳切，言简意赅' : 'Clear, earnest, and concise.',
        initiative: 0.35,
      },
    }),
    createCastEntity('disguise-villager', {
      id: E.maiden,
      name: zh ? '村姑' : 'Young Maiden',
      description: zh ? '白虎岭上提着斋饭走来的年轻村姑，篮柄上拴着一根红绳。' : 'A young village woman on White Bone Ridge with a red cord tied to her meal basket.',
      factionId: 'neutral',
      x: 34, z: 1,
      spark: {
        motive: zh ? '给路过的几位师父送上斋饭' : 'Offer a meal to the pilgrims passing through.',
        temperament: zh ? '柔弱有礼，遇到质问有些慌张' : 'Meek and polite, visibly unsettled when questioned.',
        voice: zh ? '轻声细语，言辞恭敬' : 'Soft-spoken and respectful.',
        initiative: 0.4,
      },
    }),
    createCastEntity('disguise-villager', {
      id: E.oldwoman,
      name: zh ? '老妇' : 'Elderly Woman',
      description: zh ? '拄着拐杖寻女的老妇，杖上缠着一截红绳。' : 'An elderly woman searching for her daughter, with a red cord wrapped around her cane.',
      factionId: 'neutral',
      x: 32, z: -1,
      spark: {
        motive: zh ? '打听迟迟未归的女儿去了哪里' : 'Ask where her daughter has gone and why she has not returned.',
        temperament: zh ? '步履蹒跚、言辞哀切' : 'Frail in manner and tearful in speech.',
        voice: zh ? '颤巍巍地呼唤女儿，言语焦急' : 'Quavering and anxious, calling for her daughter.',
        initiative: 0.4,
      },
    }),
    createCastEntity('disguise-villager', {
      id: E.boneDemon,
      name: zh ? '寻亲老翁' : 'Old Man Looking for His Family',
      description: zh ? '白虎岭上一位寻亲的老翁，腕上系着一截红绳。' : 'An old man on White Bone Ridge searching for his family, with a red cord tied around his wrist.',
      factionId: 'neutral',
      x: 46, z: 2,
      maxHealth: 120,
      spark: {
        motive: zh ? '向过路人打听走失的家人' : 'Ask travelers about his missing family.',
        temperament: zh ? '忧心忡忡，问及红绳时语气迟疑' : 'Worried and hesitant when asked about the red cord.',
        voice: zh ? '声音衰老，问话客气' : 'A frail voice and polite questions.',
        initiative: 0.55,
      },
    }),
    createCastEntity('priest', {
      id: E.baihuSpirit,
      name: zh ? '白虎岭山神' : 'Mountain Spirit of White Bone Ridge',
      description: zh ? '白虎岭本境山神，受悟空拘唤前来作证防尸魔遁走。' : 'The local mountain spirit summoned by Wukong to bear witness and keep the Bone Demon from escaping.',
      factionId: 'neutral',
      x: 46, z: -1,
      essential: true,
      spark: {
        motive: zh ? '听从大圣调遣，为三打白骨精作见证' : 'Answer the Great Sage’s summons and bear witness against the Bone Demon.',
        temperament: zh ? '恭谨恪职' : 'Deferential and dutiful.',
        voice: zh ? '客气恭敬，称呼大圣与长老' : 'Polite and respectful.',
        initiative: 0.3,
      },
    }),
    createCastEntity('knight', {
      id: E.yellowRobe,
      name: zh ? '黄袍怪' : 'Yellow Robe Demon',
      description: zh ? '盘踞碗子山波月洞的强横妖王（原为天庭奎木狼星），武艺高强。' : 'The formidable demon lord of Moon-Wave Cave (originally the Star of Wood Wolf), fierce in melee.',
      factionId: 'neutral',
      x: 40, z: 24,
      maxHealth: 300,
      essential: true,
      spark: {
        motive: zh ? '在黑松林擒拿唐僧回波月洞，击败来犯的师弟们' : 'Capture Tang Sanzang in Black Pine Forest and crush any rescuers at Moon-Wave Cave.',
        temperament: zh ? '傲慢勇猛、出手狠辣' : 'Haughty, martial, and ruthless.',
        voice: zh ? '声若洪钟、居高临下' : 'Booming and imperious.',
        initiative: 0.68,
      },
    }),
    createCastEntity('skeleton', {
      id: E.bowlImp1,
      name: zh ? '波月洞小妖·甲' : 'Moon-Wave Imp I',
      description: zh ? '替黄袍怪看守波月洞口的小妖。' : 'A lesser demon guarding Moon-Wave Cave for Yellow Robe.',
      factionId: 'red',
      x: 36, z: 28,
      spark: {
        motive: zh ? '替大王守住波月洞与囚室' : 'Guard the cave entrance and prisoner for the Demon Lord.',
        temperament: zh ? '躁进好斗' : 'Brash and eager to fight.',
        voice: zh ? '尖声叫嚷' : 'Shrill and rowdy.',
        initiative: 0.5,
      },
    }),
    createCastEntity('skeleton', {
      id: E.bowlImp2,
      name: zh ? '波月洞小妖·乙' : 'Moon-Wave Imp II',
      description: zh ? '替黄袍怪巡哨波月洞内厅的小妖。' : 'A lesser demon patrolling the hall of Moon-Wave Cave.',
      factionId: 'red',
      x: 44, z: 28,
      spark: {
        motive: zh ? '拦住擅闯波月洞的敌人' : 'Stop intruders entering Moon-Wave Cave.',
        temperament: zh ? '躁进好斗' : 'Brash and aggressive.',
        voice: zh ? '大呼小叫' : 'Loud and rowdy.',
        initiative: 0.5,
      },
    }),
    createCastEntity('archer', {
      id: E.huaguoMonkey,
      name: zh ? '花果山群猴' : 'Flower-Fruit Mountain Monkey',
      description: zh ? '守在水帘洞碧潭与桃林间的猴儿，忠心迎候美猴王归山。' : 'A loyal monkey resident of Water-Curtain Cave welcoming the Monkey King home.',
      factionId: 'neutral',
      x: 6, z: -28,
      spark: {
        motive: zh ? '守护花果山桃林，欢欣侍奉大王' : 'Tend the peach grove and greet the Monkey King.',
        temperament: zh ? '活泼忠心' : 'Lively and devoted.',
        voice: zh ? '欢呼雀跃，一口一个大王' : 'Excited and cheering for the King.',
        initiative: 0.45,
      },
    }),
    createCastEntity('priest', {
      id: E.earthGod,
      name: zh ? '火焰山土地' : 'Earth God of Flaming Mountain',
      description: zh ? '驻守火焰山东麓土地庙的老土地，熟知芭蕉扇与牛魔王底细。' : 'The aged Earth God east of Flaming Mountain, keeper of the mountain’s history and the secret of the Banana Fan.',
      factionId: 'neutral',
      x: 8, z: 2,
      essential: true,
      spark: {
        motive: zh ? '为取经师徒指明借扇与求牛魔王之路' : 'Guide the pilgrims toward the Banana Fan and the Bull Demon King.',
        temperament: zh ? '和蔼明理、略带敬畏' : 'Kindly, knowledgeable, and deferential to Wukong.',
        voice: zh ? '絮叨而诚恳，娓娓道来前因后果' : 'Earnest and storytelling, explaining old origins carefully.',
        initiative: 0.55,
      },
    }),
    createCastEntity('fan-princess', {
      id: E.ironFan,
      name: zh ? '罗刹女' : 'Princess Iron Fan',
      description: zh ? '翠云山芭蕉洞洞主，执掌能灭八百里火焰的芭蕉扇，因红孩儿旧怨恼恨悟空。' : 'Mistress of Banana-Leaf Cave and keeper of the magic Banana Fan, bitter toward Wukong over her son Red Boy.',
      factionId: 'neutral',
      x: 12, z: 27,
      essential: true,
      spark: {
        motive: zh ? '守住芭蕉扇，绝不轻易借给害红孩儿分离的孙悟空' : 'Keep the Banana Fan from Wukong until her grievance over Red Boy is settled.',
        temperament: zh ? '刚烈护短、精明果断' : 'Fierce, protective of family, and sharp-minded.',
        voice: zh ? '凌厉锋锐，夹带怒气与讥讽' : 'Sharp, fiery, and cutting.',
        initiative: 0.66,
      },
    }),
    createCastEntity('priest', {
      id: E.lingji,
      name: zh ? '灵吉菩萨' : 'Lingji Bodhisattva',
      description: zh ? '坐镇小须弥山禅院的菩萨，藏有可抗芭蕉扇狂风的定风丹。' : 'The Bodhisattva of Little Mount Meru who holds the Wind-Fixing Pearl capable of resisting the Banana Fan.',
      factionId: 'neutral',
      x: -34, z: -28,
      essential: true,
      spark: {
        motive: zh ? '赐予定风丹助大圣再借芭蕉扇' : 'Bestow the Wind-Fixing Pearl to aid Wukong against the Banana Fan.',
        temperament: zh ? '从容慈悲、洞悉因果' : 'Serene, compassionate, and insightful.',
        voice: zh ? '平和悠远，点到为止' : 'Calm and resonant.',
        initiative: 0.4,
      },
    }),
    createCastEntity('bull-demon-king', {
      id: E.bullKing,
      name: zh ? '牛魔王' : 'Bull Demon King',
      description: zh ? '积雷山摩云洞大力王，昔日与悟空结拜，力大无穷、能施变化与铁棍震地。' : 'The Bull Demon King of Cloud-Touching Cave—Wukong’s former sworn brother, mighty, shape-shifting, and knockback-immune.',
      factionId: 'neutral',
      x: 20, z: -14,
      essential: true,
      spark: {
        motive: zh ? '维护家眷与声威，绝不容人轻辱摩云洞与芭蕉洞' : 'Defend his pride and household against any slight.',
        temperament: zh ? '豪迈暴烈、极重颜面，听闻红孩儿归正后会暗自释怀' : 'Boisterous, proud, and explosive, yet quietly softened upon hearing Red Boy thrives.',
        voice: zh ? '粗豪威严，怒喝如雷' : 'Thunderous, proud, and commanding.',
        initiative: 0.72,
      },
    }),
    createCastEntity('mage', {
      id: E.yumian,
      name: zh ? '玉面公主' : 'Jade-Faced Princess',
      description: zh ? '积雷山摩云洞女主人，娇纵多疑，见悟空来访便促牛魔王迎战。' : 'Mistress of Cloud-Touching Cave who urges the Bull Demon King to drive Wukong away.',
      factionId: 'neutral',
      x: 18, z: -12,
      spark: {
        motive: zh ? '护住摩云洞与牛魔王的宠爱，驱赶上门的猴子' : 'Guard Cloud-Touching Cave and urge the Bull King to expel the intruder.',
        temperament: zh ? '娇纵机警' : 'Haughty and sharp-tongued.',
        voice: zh ? '娇嗔带刺' : 'Coy yet cutting.',
        initiative: 0.48,
      },
    }),
    createCastEntity('mage', {
      id: E.nezha,
      name: zh ? '哪吒三太子' : 'Prince Nezha',
      description: zh ? '奉旨下界助战降伏牛魔王的天庭先锋。' : 'Vanguard of Heaven descending to help subdue the Bull Demon King.',
      factionId: 'blue',
      x: 24, z: 12,
      maxHealth: 180,
      spark: {
        motive: zh ? '助大圣降伏牛魔王，平息火焰山风波' : 'Aid the Great Sage in subduing the Bull Demon King.',
        temperament: zh ? '英气锐利、雷厉风行' : 'Bold, swift, and decisive.',
        voice: zh ? '清亮凌厉' : 'Crisp and commanding.',
        initiative: 0.65,
      },
    }),
    createCastEntity('knight', {
      id: E.liJing,
      name: zh ? '托塔李天王' : 'Pagoda-Bearing King Li',
      description: zh ? '率天兵降临助大圣收伏牛魔王的天庭统帅。' : 'Heavenly commander descending with Nezha to bind the Bull Demon King.',
      factionId: 'blue',
      x: 26, z: 14,
      maxHealth: 220,
      spark: {
        motive: zh ? '奉天命镇压牛魔王，助取经队伍过山' : 'Subdue the Bull Demon King by heavenly decree.',
        temperament: zh ? '威严持重' : 'Stern and authoritative.',
        voice: zh ? '沉稳庄严' : 'Deep and formal.',
        initiative: 0.55,
      },
    }),
  ]
}

const MOYUN_FACTION = 'journey-moyun'

const buildJourneyWestStorylines = (
  locale: Locale, edition: JourneyWestEdition, cast: readonly WorldEntity[], stagedRidge = false, shrineEscortPost = false,
): WorldScenarioRuntime[] => {
  const zh = locale === 'zh-CN'
  const E = JOURNEY_WEST_ENTITY_IDS
  const partyName = zh ? '取经师徒' : 'Westward Pilgrims'

  const grantTangClue = (id: string, textZh: string, textEn: string, tags: string[]): WorldScenarioAction => ({
    type: 'grant-clue',
    entityId: E.tang,
    clue: { id, text: zh ? textZh : textEn, kind: 'fact', confidence: 1, tags },
  })
  const revokeTangClue = (clueId: string): WorldScenarioAction => ({
    type: 'revoke-clue',
    entityId: E.tang,
    clueId,
  })
  // Author only the featured actor of a simultaneous move. Hidden entrances
  // and companion placement must not reveal a disguise or steal the shot.
  type Motion = Pick<Extract<WorldScenarioAction, { type: 'teleport' }>, 'animation' | 'focusCamera'>
  const cloudFlight = (durationSeconds: number, arcRadiusStuds: number): WorldTeleportAnimation => ({
    ...teleportAnimationPresets.cloud, durationSeconds, arcRadiusStuds,
    departureEffects: ['mist'], travelEffects: ['mist', 'spark'], arrivalEffects: ['mist'],
  })
  // Closed doors, sealed cells and sudden summons are cuts, not flights through masonry.
  const mistCut = (durationSeconds: number): WorldTeleportAnimation => ({
    ...teleportAnimationPresets.mist, durationSeconds,
    departureEffects: ['mist', 'fade'], travelEffects: [], arrivalEffects: ['mist', 'fade'],
  })
  const meruWindFlight: WorldTeleportAnimation = {
    ...cloudFlight(5, 21), easing: 'ease-out', arcAngleDegrees: -12,
    departureEffects: ['mist', 'spark'], travelEffects: ['mist'],
  }
  const meruMistReturn: WorldTeleportAnimation = { ...mistCut(2.2), arrivalEffects: ['spark', 'fade'] }
  const teleportPoint = (entityId: string, x: number, z: number, motion?: Motion): WorldScenarioAction => ({
    type: 'teleport', entityId, target: { kind: 'waypoint', id: `point:${x},0,${z}` }, ...motion,
  })
  const teleportEntity = (entityId: string, targetId: string, motion?: Motion): WorldScenarioAction => ({
    type: 'teleport', entityId, target: { kind: 'entity', id: targetId }, ...motion,
  })
  const teleportStructure = (entityId: string, structureId: JourneyWestStructureId, motion: Motion): WorldScenarioAction => ({
    type: 'teleport', entityId, target: { kind: 'structure', id: structureId }, ...motion,
  })

  // -------------------------------------------------------------------------
  // 1. Main storyline: xy-main-journey (12 wait milestones: xy-m1 .. xy-m12)
  // -------------------------------------------------------------------------
  const buildMainGraph = () => {
    const g = scenarioGraph()
    const m1 = g.wait('xy-m1', {
      go: { label: zh ? '古寺启程' : 'Depart temple', value: talkTo(E.wukong, E.tang) },
    }, {
      title: zh ? '古寺启程' : 'Depart the Ancient Temple',
      description: zh ? '让孙悟空与唐三藏交谈，集结师徒五人向南步入白虎岭。' : 'Speak with Tang Sanzang to gather all five pilgrims and head south toward White Bone Ridge.',
    })
    const m2 = g.wait('xy-m2', {
      arrive: { label: zh ? '步入白虎岭' : 'Enter White Bone Ridge', value: enters(E.tang, 'xy-area-baihu-ridge', {
        readyWhen: { mode: 'all', conditions: [
          { type: 'in-area', entityId: E.tang, areaId: 'xy-area-baihu-ridge' },
          { type: 'in-area', entityId: E.wukong, areaId: 'xy-area-baihu-ridge' },
          { type: 'near-entity', entityId: E.wukong, targetId: E.tang, maxDistanceStuds: 8 },
        ] },
        cancelWhen: { mode: 'all', negate: true, conditions: [
          { type: 'in-area', entityId: E.tang, areaId: 'xy-area-baihu-ridge' },
        ] },
      }) },
    }, {
      title: zh ? '白虎岭化斋' : 'Alms on White Bone Ridge',
      description: edition === 'expanded'
        ? (zh ? '护送唐三藏去白虎岭，入岭后与他会合。走南门直达，或从东门过莲桥、出山门，沿桃林驿道向西。' : 'Escort Tang to White Bone Ridge and meet him inside. Take the south door directly, or cross the east court and turn west after the mountain gate.')
        : (zh ? '护送唐三藏走入白虎岭山道，并在岭内与他会合。' : 'Escort Tang Sanzang into White Bone Ridge Pass and meet him inside.'),
    })
    const m3 = g.wait('xy-m3', {
      reveal: { label: zh ? '火眼揭穿村姑' : 'Expose the maiden', value: talkTo(E.wukong, E.maiden) },
      strike: { label: zh ? '一棒打死村姑' : 'Strike down the maiden', value: defeated(E.maiden) },
    }, {
      title: zh ? '一打·村姑' : 'First Strike · Young Maiden',
      description: zh ? '面对献斋的村姑：与她交谈当面揭穿妖相，或直接挥棒击杀。' : 'Confront the maiden: interact to expose her illusion, or strike her down.',
    })
    const m4 = g.wait('xy-m4', {
      reveal: { label: zh ? '火眼揭穿老妇' : 'Expose the elder woman', value: talkTo(E.wukong, E.oldwoman) },
      strike: { label: zh ? '二棒打死老妇' : 'Strike down the elder woman', value: defeated(E.oldwoman) },
    }, {
      title: zh ? '二打·老妇' : 'Second Strike · Elderly Woman',
      description: zh ? '寻女老妇现身山道：上前交谈识破，或再次挥棒击杀。' : 'The elderly woman appears: expose her by interacting, or strike her down.',
    })
    const m5 = g.wait('xy-m5', {
      question: { label: zh ? '盘问老翁的红绳' : 'Ask about the red cord', value: talkTo(E.wukong, E.boneDemon) },
      unmask: {
        label: zh ? '逼出尸魔原形' : 'Unmask the Bone Demon',
        value: healthBelow(E.boneDemon, 0.5),
      },
    }, {
      title: zh ? '三打·一根红绳' : 'Third Strike · A Red Cord',
      description: zh ? '问问老翁，村姑篮上的红绳为何系在他的手腕上。也可将其血量打至一半，唤山神作证。' : 'Ask why the cord from the maiden’s basket is on the old man’s wrist, or bring him to half health to call the Mountain Spirit as witness.',
    })
    const m6 = g.wait('xy-m6', {
      slain: { label: zh ? '击杀白骨夫人' : 'Defeat Lady White Bone', value: defeated(E.boneDemon) },
    }, {
      title: zh ? '白骨伏诛·师徒抉择' : 'Bone Demon Slain · Master’s Judgment',
      description: zh ? '彻底击败现出原形的白骨夫人，验明骷髅脊梁上的铭文。' : 'Defeat Lady White Bone in her true form to reveal the skeleton inscription.',
    })
    const m7 = g.wait('xy-m7', {
      arrive: { label: zh ? '抵达土地庙' : 'Reach Earth-God Shrine', value: enters(E.tang, 'xy-area-earth-god-temple') },
    }, {
      title: zh ? '火焰山土地指路' : 'Earth God’s Guidance',
      description: zh ? '护送唐三藏西行穿过黑松林，抵达火焰山土地庙打听过山之法。' : 'Escort Tang Sanzang west through Black Pine Forest to the Earth-God Shrine.',
    })
    const m8 = g.wait('xy-m8', {
      arrive: {
        label: zh ? '一借芭蕉扇' : 'First Borrowing',
        value: enters(E.wukong, 'xy-area-banana-gate-front', {
          conditions: { mode: 'all', conditions: [hasClue(E.tang, 'xy-clue-fan-needed')] },
        }),
      },
    }, {
      title: zh ? '一借·叩门' : 'First Borrowing · At the Gate',
      description: zh ? '由孙悟空南下前往翠云山芭蕉洞门前，向罗刹女借扇。' : 'Bring Sun Wukong south to Banana-Leaf Cave Gate to request the fan from Princess Iron Fan.',
    })
    const m9 = g.wait('xy-m9', {
      arrive: {
        label: zh ? '携定风丹再借' : 'Return with Wind-Fixing Pearl',
        value: enters(E.wukong, 'xy-area-banana-gate-front', {
          conditions: { mode: 'all', conditions: [hasClue(E.tang, 'xy-clue-wind-pearl')] },
        }),
      },
    }, {
      title: edition === 'expanded'
        ? (zh ? '二借·重叩洞门' : 'Second Borrowing · Back at the Gate')
        : (zh ? '二借·化虫入腹' : 'Second Borrowing · Into the Cave'),
      description: zh ? '取得灵吉菩萨定风丹后重返芭蕉洞门前再借芭蕉扇。' : 'Return to Banana-Leaf Cave Gate carrying Lingji’s Wind-Fixing Pearl.',
    })
    const m10FireCond: WorldScenarioCondition[] = [hasClue(E.tang, 'xy-clue-false-fan')]
    const m10 = g.wait('xy-m10', {
      testFan: {
        label: zh ? '火焰墙前试扇' : 'Test the fan at the Wall of Fire',
        value: enters(E.wukong, 'xy-area-fire-front', {
          conditions: { mode: 'all', conditions: m10FireCond },
          alternatives: [{
            eventType: 'command-complete',
            commandType: 'move',
            actorId: E.wukong,
            targetId: 'struct-fire-wall',
            conditions: { mode: 'all', conditions: m10FireCond },
          }],
        }),
      },
    }, {
      title: zh ? '试扇·火焰山口' : 'Testing the Fan at the Pass',
      description: zh ? '持借来的芭蕉扇前往火焰墙前试扇。' : 'Take the borrowed fan to the Wall of Fire to test it.',
    })
    const m11 = g.wait('xy-m11', {
      arrive: {
        label: zh ? '化身牛王智取真扇' : 'Disguise as Bull King',
        value: enters(E.wukong, 'xy-area-banana-gate-front', {
          conditions: { mode: 'all', conditions: [hasClue(E.tang, 'xy-clue-bull-away')] },
        }),
      },
    }, {
      title: zh ? '三借·化身牛魔王' : 'Third Borrowing · Disguised as the Bull King',
      description: zh ? '趁牛魔王赴碧波潭之宴，前往芭蕉洞门前化身牛王智取真扇。' : 'While the Bull King attends the banquet, return to Banana-Leaf Cave disguised as him to claim the true fan.',
    })
    const m12Cond: WorldScenarioCondition[] = [
      hasClue(E.tang, 'xy-clue-true-fan'),
      { type: 'stage-status', scenarioId: 'xy-side-bull-king', stageId: 'xy-s5-5', status: 'completed' },
    ]
    const m12 = g.wait('xy-m12', {
      extinguish: {
        label: zh ? '三扇熄火过山' : 'Extinguish Flaming Mountain',
        value: enters(E.wukong, 'xy-area-fire-front', {
          conditions: { mode: 'all', conditions: m12Cond },
          alternatives: [{
            eventType: 'command-complete',
            commandType: 'move',
            actorId: E.wukong,
            targetId: 'struct-fire-wall',
            conditions: { mode: 'all', conditions: m12Cond },
          }],
        }),
      },
    }, {
      title: zh ? '扇灭火焰山' : 'Extinguish Flaming Mountain',
      description: zh ? '降伏牛魔王夺回真芭蕉扇后，前往火焰墙前挥扇灭火、打通西去大道。' : 'With the Bull King subdued and the true fan in hand, return to the Wall of Fire to clear the pass west.',
    })

    g.chain(g.start('xy-main-start'), m1)

    // m1 -> join party & opening dialogue -> m2
    g.chain(
      g.port(m1, 'go'),
      g.say('xy-m1-say', [
        [E.tang, zh ? '悟空，前头山势险峻，正是白虎岭地界。师徒五人务须同行，莫要走散。' : 'Wukong, the jagged peaks ahead are White Bone Ridge. All five of us must travel together.'],
        [E.wukong, zh ? '师父放心！有老孙在前探路，妖魔鬼怪近不得身。' : 'Rest easy, Master! With me leading the way, no demon dares come near.'],
      ]),
      g.acts('xy-m1-act', [
        { type: 'join-party', entityId: E.tang, leaderId: E.wukong, partyName, status: 'active' },
        { type: 'join-party', entityId: E.bajie, leaderId: E.wukong, partyName, status: 'active' },
        { type: 'join-party', entityId: E.wujing, leaderId: E.wukong, partyName, status: 'active' },
        { type: 'join-party', entityId: E.whiteHorse, leaderId: E.wukong, partyName, status: 'active' },
        story(
          zh ? '古寺启程' : 'Departure from the Ancient Temple',
          zh ? '取经师徒在白虎岭下古寺整装集结，向南步入荒凉险峻的白虎岭山道。' : 'The five pilgrims assemble at the ancient temple and set out south into White Bone Ridge.',
        ),
      ]),
      m2,
    )

    // The orchard trip is a round trip: the visual pose travels while the
    // simulation already occupies its destination. Wait for each leg before
    // starting the next one. Do not force a manual camera to follow.
    const acrossBrook = edition === 'expanded'
    const peaches = acrossBrook ? JOURNEY_WEST_WAYPOINTS.peachGrove : classicPeachTree
    const flyOut = cloudFlight(acrossBrook ? 4.8 : 2, acrossBrook ? 18 : 5)
    const flyBack = cloudFlight(acrossBrook ? 4.2 : 1.8, acrossBrook ? 15 : 4)
    const onReturn = g.check('xy-m2-meet-at-ridge', {
      fallen: [{ type: 'entity-alive', entityId: E.maiden, alive: false }],
      together: [
        { type: 'entity-alive', entityId: E.maiden, alive: true },
        { type: 'near-entity', entityId: E.maiden, targetId: E.tang, maxDistanceStuds: 8 },
      ],
    })
    g.chain(
      g.port(m2, 'arrive'),
      g.say('xy-m2-say', [
        [E.tang, zh ? '悟空，为师腹中饥渴，你看这岭上可有果子充饥？' : 'Wukong, I am hungry and thirsty. Can you see any fruit on this ridge?'],
        [E.wukong, acrossBrook
          ? (zh ? '师父瞧，溪对岸的桃子把枝头都压弯了！你在岭上歇着，老孙驾筋斗云摘几个来。' : 'Look across the brook, Master! Those branches are bending under ripe peaches. Rest here. I’ll ride a cloud over and pick a few.')
          : (zh ? '山道边就有一株桃树！师父歇一歇，老孙去摘两个。' : 'There’s a peach tree just off the trail! Rest a moment, Master. I’ll pick a couple.')],
      ]),
      // Hold the escort in place rather than letting Tang's healer AI chase
      // the party leader to the grove as soon as the simulation lands him.
      g.act('xy-m2-hold-ridge', { type: 'join-party', entityId: E.tang, leaderId: E.wukong, partyName, status: 'reserve' }),
      g.acts('xy-m2-act', [
        { type: 'teleport', entityId: E.wukong, target: { kind: 'waypoint', id: `point:${peaches.x},${peaches.y},${peaches.z}` }, animation: flyOut },
        show({ kind: 'entity', id: E.maiden }),
        { type: 'issue-command', entityId: E.maiden, command: { type: 'move', target: { kind: 'entity', id: E.tang } } },
      ]),
      g.delay('xy-m2-outbound', flyOut.durationSeconds, { title: zh ? '悟空前往桃林' : 'Wukong heads for the grove' }),
      g.delay('xy-m2-pick', 1.2, { title: zh ? '在枝头摘桃' : 'Picking peaches' }),
      // Resolve against the actual master, not the center of a 24×24 trigger.
      g.act('xy-m2-fly-back', teleportEntity(E.wukong, E.tang, { animation: flyBack })),
      g.delay('xy-m2-inbound', flyBack.durationSeconds, { title: zh ? '携桃返回白虎岭' : 'Returning with peaches' }),
      g.act('xy-m2-rejoin', { type: 'join-party', entityId: E.tang, leaderId: E.wukong, partyName, status: 'active' }),
      onReturn,
    )
    g.chain(
      g.port(onReturn, 'together'),
      g.say('xy-m3-arrival', [
        [E.wukong, zh ? '师父，接着！这两个桃子最红。咦，这位施主是？' : 'Catch, Master! These were the ripest two. Who is our visitor?', { listenerId: E.tang }],
        [E.maiden, zh ? '长老，山里没什么好东西，这篮斋饭您趁热吃。' : 'Elder, it’s a humble meal, but please eat while it’s warm.', { listenerId: E.tang }],
        [E.tang, zh ? '悟空，先问清来意。你看她为送斋，篮上的红绳都磨断了一股。' : 'Ask before you act, Wukong. She’s carried that basket so far a strand of its red cord has snapped.', { listenerId: E.wukong }],
      ]),
      m3,
    )
    // A player can defeat the maiden on the ridge before the flight lands.
    // Do not ask a dead actor to speak or wait for a second defeat event.
    g.link(g.port(onReturn, 'fallen'), 'xy-m3-strike-say')
    // If the maiden's walk was interrupted, keep the handoff at Tang and
    // offer the normal approach/attack actions. Do not fake her arrival or
    // hold the player in a timer loop until a blocked NPC path clears.
    g.chain(
      g.port(onReturn, 'else'),
      g.say('xy-m2-late-visitor', [
        [E.wukong, zh ? '师父，接着这两个桃。山道上有个人提着篮子，俺也去问问。' : 'Here are your peaches, Master. Someone is carrying a basket down the trail. I’ll go and meet her.', { listenerId: E.tang }],
      ]),
      m3,
    )

    // The public Long Road edition stages these meetings at the player's
    // real interaction. The original map has its own classic campaign timing.
    const elderArrival = () => g.say('xy-m4-arrival', [
      [E.oldwoman, zh ? (stagedRidge ? '这位师父，可曾见我女儿？她提了篮饭出门，怎么还不回家？' : '几位师父，可曾见我女儿？她提了篮饭出门，怎么还不回家？') : 'Have you seen my daughter? She left with a basket of food and hasn’t come home.', stagedRidge ? { listenerId: E.wukong } : undefined],
      [E.wukong, zh ? '怪哉。篮子不见了，那根断了一股的红绳，倒缠上了你的拐杖。' : 'Strange. The basket is gone, yet the very same frayed cord is wound around your cane.', stagedRidge ? { listenerId: E.oldwoman } : undefined],
    ])
    // m3 shared transition -> m4
    const m3Next = g.acts('xy-m3-next', [
      hide({ kind: 'entity', id: E.maiden }, 1),
      show({ kind: 'entity', id: E.oldwoman }),
      { type: 'issue-command', entityId: E.oldwoman, command: { type: 'move', target: { kind: 'entity', id: E.tang } } },
    ])
    const tangCanHear = g.check('xy-m3-witness', {
      nearby: [{ type: 'near-entity', entityId: E.tang, targetId: E.wukong, maxDistanceStuds: 8 }],
    })
    g.link(g.port(m3, 'reveal'), tangCanHear)
    g.chain(
      g.port(tangCanHear, 'nearby'),
      g.say('xy-m3-reveal-say', [
        [E.wukong, zh ? '大胆妖精！休想哄骗俺师父，看你罐里装的尽是蛆虫青蛙！' : 'Bold demon! Think you can fool my Master? Your basket is full of maggots and frogs!', { listenerId: E.maiden }],
        [E.tang, zh ? '悟空，怎可无端惊吓施斋的良家女子，好生无礼。' : 'Wukong, why frighten a charitable young woman without cause?', { listenerId: E.wukong }],
      ]),
      g.act('xy-m3-reveal-rel', {
        type: 'adjust-relationship', fromId: E.tang, toId: E.wukong, trustDelta: -10,
        reason: zh ? '悟空惊走献斋村姑' : 'Wukong frightened away the maiden',
      }),
      m3Next,
      ...(stagedRidge ? [] : [elderArrival()]),
      m4,
    )
    g.chain(
      g.port(tangCanHear, 'else'),
      g.say('xy-m3-reveal-on-trail', [
        [E.wukong, zh ? '俺老孙眼里容不得假！你这一篮哪里是斋饭？' : 'You can’t fool my eyes! That basket holds no alms.', { listenerId: E.maiden }],
        [E.maiden, zh ? '好没道理的和尚！这斋饭我拿走便是。' : 'What an ungrateful monk! I’ll take my basket elsewhere.', { listenerId: E.wukong }],
      ]),
      'xy-m3-reveal-rel',
    )
    g.chain(
      g.port(m3, 'strike'),
      g.say('xy-m3-strike-say', [
        [E.bajie, zh ? '师父，你看！那送斋的村姑倒下了，篮里的饭都撒了！' : 'Master, look! The maiden is down. Her rice is scattered all over the path!'],
        [E.tang, zh ? '悟空！为师教你护人，送斋的村姑却倒在路上。且听这紧箍咒！' : 'Wukong! I charged you with protecting travelers, yet the maiden lies dead. Hear the Tightening Spell!'],
      ]),
      g.acts('xy-m3-strike-act', [
        grantTangClue('xy-clue-struck-maiden', '白虎岭上，送斋的村姑遇害；唐僧怪悟空没能护住她。', 'The maiden offering alms died on White Bone Ridge. Tang blamed Wukong for not protecting her.', ['白骨精', '村姑']),
        { type: 'adjust-relationship', fromId: E.tang, toId: E.wukong, trustDelta: -25, reason: zh ? '送斋村姑遇害' : 'The maiden died on the ridge' },
        { type: 'set-health', entityId: E.wukong, mode: 'damage', value: 30, deferSupportSeconds: 4 },
      ]),
      m3Next[0],
    )

    const elderManArrival = () => g.say('xy-m5-arrival', stagedRidge ? [
      [E.boneDemon, zh ? '这位师父，你可见一位提饭篮的姑娘，或一位拄拐杖的老妇？' : 'Good monk, have you seen a girl with a food basket or an elderly woman with a cane?', { listenerId: E.wukong }],
    ] : [
      [E.bajie, zh ? '猴哥，又来个寻人的老头儿。咦，他腕上的红绳也断了一股！' : 'Another villager looking for his family, Monkey. Wait, the red cord on his wrist has a broken strand too!'],
    ])
    // m4 shared transition -> m5
    const m4Next = g.acts('xy-m4-next', [
      hide({ kind: 'entity', id: E.oldwoman }, 1),
      teleportPoint(E.boneDemon, 46, 2),
      show({ kind: 'entity', id: E.boneDemon }),
      { type: 'issue-command', entityId: E.boneDemon, command: { type: 'move', target: { kind: 'entity', id: E.tang } } },
    ])
    g.chain(
      g.port(m4, 'reveal'),
      ...(stagedRidge ? [elderArrival()] : []),
      g.say('xy-m4-reveal-say', [
        [E.wukong, zh ? '又是那妖精变作老妇来哄骗！快滚，莫再现眼！' : 'The same demon disguised as an old woman! Begone!', { listenerId: E.oldwoman }],
        [E.tang, zh ? '悟空一再驱赶山中行人，实在令人寒心。' : 'Driving away mountain folk twice over troubles my heart deeply, Wukong.', { listenerId: E.wukong }],
      ]),
      g.act('xy-m4-reveal-rel', {
        type: 'adjust-relationship', fromId: E.tang, toId: E.wukong, trustDelta: -10,
        reason: zh ? '悟空驱赶寻女老妇' : 'Wukong drove away the elderly woman',
      }),
      m4Next,
      ...(stagedRidge ? [] : [elderManArrival()]),
      m5,
    )
    g.chain(
      g.port(m4, 'strike'),
      g.say('xy-m4-strike-say', [
        [E.bajie, zh ? '师父，这回又把人家老娘打死了，再留着猴哥，咱们怕是要背人命官司！' : 'Master, he struck down her mother too! Keep him around and we will face mortal charges!'],
        [E.tang, zh ? '冥顽不灵！再念紧箍咒，看你还敢不敢妄造杀孽！' : 'Obstinate ape! Endure the Tightening Fillet once more!'],
      ]),
      g.acts('xy-m4-strike-act', [
        grantTangClue('xy-clue-struck-oldwoman', '悟空在白虎岭又一棒打死了寻女老妇。', 'Wukong struck down the elderly woman on White Bone Ridge.', ['白骨精', '老妇']),
        { type: 'adjust-relationship', fromId: E.tang, toId: E.wukong, trustDelta: -25, reason: zh ? '二棒打死老妇' : 'Struck down the elderly woman' },
        { type: 'set-health', entityId: E.wukong, mode: 'damage', value: 30, deferSupportSeconds: 4 },
      ]),
      m4Next[0],
    )

    // Both actions summon the witness. Give the non-combat approach its own port so
    // the story dock can offer it alongside the health threshold.
    const witness = g.acts('xy-m5-witness', [
      teleportEntity(E.baihuSpirit, E.wukong),
      show({ kind: 'entity', id: E.baihuSpirit }),
    ])
    const ropeQuestion: LineInput = [E.wukong,
      zh ? '老丈，这红绳是从篮子上解下来的，还是从拐杖上解下来的？' : 'Tell me, old man, did you untie that cord from a basket or a cane?',
      { listenerId: E.boneDemon }]
    const tangWitness: LineInput = [E.tang,
      zh ? '他一听“拐杖”便去摸手腕……悟空，为师也看见了。' : 'His hand went straight to his wrist when you said “cane”. I saw it too, Wukong.',
      { listenerId: E.wukong }]
    const cordTrust = () => g.act('xy-m5-question-trust', {
      type: 'adjust-relationship', fromId: E.tang, toId: E.wukong, trustDelta: 10,
      reason: zh ? '悟空让师父亲眼看破红绳的破绽' : 'Wukong let his master see the trick with the cord for himself',
    })
    if (stagedRidge) {
      const tangSawTheCord = g.check('xy-m5-cord-witness', {
        nearby: [
          { type: 'near-entity', entityId: E.tang, targetId: E.boneDemon, maxDistanceStuds: 8 },
          { type: 'near-entity', entityId: E.tang, targetId: E.wukong, maxDistanceStuds: 8 },
        ],
      })
      g.chain(
        g.port(m5, 'question'),
        elderManArrival(),
        g.say('xy-m5-question', [ropeQuestion]),
        tangSawTheCord,
      )
      g.chain(
        g.port(tangSawTheCord, 'nearby'),
        g.say('xy-m5-tang-saw-cord', [tangWitness]),
        cordTrust(),
        witness[0],
      )
      g.link(g.port(tangSawTheCord, 'else'), witness[0])
    } else {
      g.chain(g.port(m5, 'question'), g.say('xy-m5-question', [ropeQuestion, tangWitness]), cordTrust(), witness[0])
    }
    g.chain(
      g.port(m5, 'unmask'),
      witness,
      g.say('xy-m5-say', [
        [E.wukong, zh ? '本境山神在此作证，休教这尸魔再使解尸法逃走！' : 'Local Mountain Spirit, stand witness and bar this corpse-demon from slipping away!'],
        [E.baihuSpirit, zh ? '小神遵命，定护住四方不令妖邪遁走！' : 'At your command, Great Sage—she shall not escape!'],
        [E.boneDemon, zh ? '可恨的弼马温，既然识破了我三变，便让你尝尝白骨刺的厉害！' : 'Cursed ape! Since you saw through all three guises, taste my bone shards!'],
      ]),
      g.acts('xy-m5-transform', [
        {
          type: 'set-definition', entityId: E.boneDemon, definitionId: 'bone-demon', healthMode: 'full',
          identity: {
            name: zh ? '白骨夫人' : 'Lady White Bone',
            description: zh ? '白虎岭尸魔，伪装被识破后现出白骨原形。' : 'The demon of White Bone Ridge, unmasked in her skeletal form.',
          },
        },
        setFaction(E.boneDemon, 'red'),
        { type: 'issue-command', entityId: E.boneDemon, command: { type: 'attack', target: { kind: 'entity', id: E.wukong } } },
      ]),
      m6,
    )

    // m6 -> skeleton inscription -> check if Wukong struck maiden/oldwoman -> trust vs banish -> m7
    const m6Shared = g.chain(
      g.port(m6, 'slain'),
      g.acts('xy-m6-shared', [
        grantTangClue('xy-clue-bone-inscription', '白骨夫人伏诛后化作一堆骷髅，脊梁上赫然刻着「白骨夫人」四字。', 'The slain demon collapsed into bones inscribed “Lady White Bone” along the spine.', ['白骨精', '铭文']),
        story(
          zh ? '白骨现形' : 'The Skeleton Revealed',
          zh ? '白骨夫人倒地化作森森白骨，脊梁上赫然显出「白骨夫人」四字。山神见妖已伏诛，拱手隐去。' : 'Lady White Bone collapses into a pile of pale bones bearing her name on the spine as the Mountain Spirit departs.',
        ),
      ]),
    )
    g.link(m6Shared, g.act('xy-m6-hide-spirit', hide({ kind: 'entity', id: E.baihuSpirit }, 1)))

    const m6Choice = g.check('xy-m6-choice', {
      trust: {
        label: zh ? '两次皆未杀生·信任未破' : 'Spared disguises · Trust intact',
        value: {
          mode: 'any',
          negate: true,
          conditions: [
            hasClue(E.tang, 'xy-clue-struck-maiden'),
            hasClue(E.tang, 'xy-clue-struck-oldwoman'),
          ],
        },
      },
    }, { title: zh ? '师徒信任抉择' : 'Master’s Judgment' })
    g.link(m6Shared, m6Choice)

    g.chain(
      g.port(m6Choice, 'trust'),
      g.say('xy-m6-trust-say', [
        [E.tang, zh ? '阿弥陀佛……果真是尸魔作祟。悟空两次识妖而不妄杀，是为师错怪你了。' : 'Amitabha… it truly was a corpse-demon. You exposed her twice without reckless slaughter; I misjudged you, Wukong.'],
        [E.wukong, zh ? '师父明鉴便好！前面就是黑松林与火焰山地界，咱们继续西行！' : 'All is well now that Master sees the truth! Westward through Black Pine Forest!'],
      ]),
      g.act('xy-m6-trust-rel', {
        type: 'adjust-relationship', fromId: E.tang, toId: E.wukong, trustDelta: 20,
        reason: zh ? '唐僧见白骨铭文认错' : 'Tang Sanzang saw the bone inscription and apologized',
      }),
      m7,
    )

    g.chain(
      g.port(m6Choice, 'else'),
      g.say('xy-m6-banish-say', [
        [E.bajie, zh ? '师父别信！那定是猴哥变出来的障眼法，免得您念紧箍咒！' : 'Don’t fall for it, Master! That skeleton must be Monkey’s illusion to escape the spell!'],
        [E.tang, zh ? '悟空杀性太重，这纸贬书你拿去，回你的花果山罢，莫再随我西行！' : 'Your temper is too fierce, Wukong. Take this letter of banishment and return to Flower-Fruit Mountain!'],
        [E.wukong, zh ? '师父既写贬书，老孙不敢违命……八戒、沙师弟，好生照看师父！' : 'Since Master writes a banishment letter, I dare not disobey… Bajie, Wujing, look after Master well!'],
      ]),
      // Giving Bajie control demotes Wukong to rule AI. End his participation
      // before that hand-off, including retaliation against a recent attacker.
      g.act('xy-m6-exile-truce', { type: 'set-faction', entityId: E.wukong, factionId: 'neutral', ceasefire: true }),
      g.acts('xy-m6-banish-act', [
        { type: 'adjust-relationship', fromId: E.tang, toId: E.wukong, trustDelta: -30, affinityDelta: -20, mutual: true, reason: zh ? '唐僧写贬书逐徒' : 'Tang Sanzang banished Wukong' },
        grantTangClue('xy-clue-banishment-letter', '唐僧写下贬书，将孙悟空逐回花果山。', 'Tang Sanzang wrote a banishment letter sending Wukong back to Flower-Fruit Mountain.', ['贬书', '逐徒']),
        { type: 'leave-party', entityId: E.wukong },
        { type: 'leave-party', entityId: E.tang },
        { type: 'leave-party', entityId: E.bajie },
        { type: 'leave-party', entityId: E.wujing },
        { type: 'leave-party', entityId: E.whiteHorse },
        teleportStructure(E.wukong, 'struct-huaguo-mountain', { animation: {
          ...cloudFlight(5.4, 26), arcAngleDegrees: -18, travelEffects: ['mist'],
        } }),
        { type: 'set-controller', entityId: E.bajie, controller: 'player', focusCamera: true },
        { type: 'join-party', entityId: E.tang, leaderId: E.bajie, partyName, status: 'active' },
        { type: 'join-party', entityId: E.wujing, leaderId: E.bajie, partyName, status: 'active' },
        { type: 'join-party', entityId: E.whiteHorse, leaderId: E.bajie, partyName, status: 'active' },
        // With no route shortcut, the escort follows the player by default.
        { type: 'issue-command', entityId: E.tang, command: { type: 'follow', target: { kind: 'entity', id: E.bajie } } },
        story(
          zh ? '贬书逐徒' : 'The Letter of Banishment',
          zh ? journeyWestBanishmentNarration.zh : journeyWestBanishmentNarration.en,
        ),
      ]),
      m7,
    )

    // m7 -> Earth God explains Flaming Mountain -> check if Wukong is in party -> scattered ending or m8
    const m7Check = g.check('xy-m7-check', {
      scattered: {
        label: zh ? '无大圣·师徒离散' : 'Without Wukong · Scattered',
        value: {
          mode: 'all',
          negate: true,
          conditions: [{ type: 'party-member', entityId: E.wukong, status: 'active' }],
        },
      },
    }, { title: zh ? '大圣是否在队' : 'Is Wukong in the party?' })

    g.chain(
      g.port(m7, 'arrive'),
      g.say('xy-m7-say', [
        [E.earthGod, zh ? '长老止步！前头正是八百里火焰山，寸草不生，唯有向南边翠云山芭蕉洞罗刹女借来芭蕉扇，方可熄火过山。' : 'Halt, Elder! Eight hundred li of Flaming Mountain bar the road. Only Princess Iron Fan’s Banana Fan from south at Cuiyun Mountain can quench the blaze.', { listenerId: E.tang }],
      ]),
      g.act('xy-m7-clue', grantTangClue('xy-clue-fan-needed', '火焰山土地告知，唯有向翠云山芭蕉洞罗刹女借芭蕉扇方可过山。', 'The Earth God explained that only Princess Iron Fan’s Banana Fan can extinguish Flaming Mountain.', ['火焰山', '芭蕉扇'])),
      m7Check,
    )

    g.chain(
      g.port(m7Check, 'scattered'),
      g.say('xy-m7-scattered-say', [
        [E.earthGod, zh ? '唉，齐天大圣不在队伍之中，罗刹女法宝厉害，凭你们几位实在难越火焰山啊……' : 'Alas, without the Great Sage in your company, none can win the Banana Fan or pass Flaming Mountain…', { listenerId: E.tang }],
      ]),
      g.act('xy-m7-scattered-story', story(
        zh ? '结局 · 师徒离散' : 'Ending · Fellowship Scattered',
        zh ? '失了孙悟空同行，八戒与沙僧虽护着唐僧走到火焰山脚，却面对烈焰高墙束手无策，西行之路就此止步。' : 'Without Sun Wukong, the pilgrims reach the foot of Flaming Mountain only to find the blazing pass insurmountable.',
      )),
      g.outcome('xy-m7-outcome', 'xy-ending-scattered', {
        title: zh ? '结局 · 师徒离散' : 'Ending · Fellowship Scattered',
        lock: true,
        haltCampaign: true,
      }),
    )
    if (shrineEscortPost) {
      // The next three borrowings are Wukong's solo errand. Like the peach
      // errand, a reserve post survives dialogue clearing commands and reload.
      g.chain(g.port(m7Check, 'else'), g.act('xy-m7-wait-at-shrine', {
        type: 'join-party', entityId: E.tang, leaderId: E.wukong, partyName, status: 'reserve',
      }), m8)
    } else g.link(g.port(m7Check, 'else'), m8)

    // The first borrowing is a scripted setback, not an open-ended duel.
    g.chain(
      g.port(m8, 'arrive'),
      g.act('xy-m8-out', teleportPoint(E.ironFan, 12, 13, { animation: mistCut(1.2) })),
      g.say('xy-m8-say', [
        [E.wukong, zh ? '嫂嫂！老孙护师父西行，特来借芭蕉扇扇灭火焰山，用毕立刻奉还！' : 'Sister-in-law! I escort my Master west—lend me your Banana Fan to quench Flaming Mountain, and I shall return it at once!'],
        [E.ironFan, zh ? '泼猴好大的胆子！你害我红孩儿骨肉分离，还敢上门借扇？吃我两剑！' : 'Audacious ape! You tore my Red Boy from me and dare ask for my fan? Taste my blades!'],
      ]),
      g.delay('xy-m8-prep', 2, { title: zh ? '芭蕉洞前起了风' : 'A wind rises at the gate' }),
      g.acts('xy-m8-fight', [
        setFaction(E.ironFan, 'red'),
        { type: 'issue-command', entityId: E.ironFan, command: { type: 'attack', target: { kind: 'entity', id: E.wukong } } },
      ]),
      g.delay('xy-m8-blow-delay', 8, { title: zh ? '罗刹女正展开芭蕉扇' : 'Princess Iron Fan unfolds her fan' }),
      g.acts('xy-m8-blow', [
        // Do NOT set suppressAreaEvents: landing in Xumi triggers s4-1 (S1)
        teleportStructure(E.wukong, 'struct-xumi-mountain', {
          focusCamera: true,
          animation: meruWindFlight,
        }),
        { type: 'set-faction', entityId: E.ironFan, factionId: 'neutral', ceasefire: true },
        { type: 'issue-command', entityId: E.ironFan, command: { type: 'stop' } },
        teleportPoint(E.ironFan, 12, 26),
        story(
          zh ? '一扇五万里' : 'Blown Fifty Thousand Li',
          zh ? '罗刹女祭起芭蕉扇一挥，狂风将孙悟空直吹到西边的小须弥山！' : 'One sweep of the Banana Fan hurls Sun Wukong across the skies to Little Mount Meru!',
        ),
      ]),
      m9,
    )

    // m9: the standoff and handoff stay at the gate. The sealed gate is still
    // solid; don't transport the player through it just to play the exchange.
    g.chain(
      g.port(m9, 'arrive'),
      ...(edition === 'expanded' ? [
        g.delay('xy-m9-clear-mist', meruMistReturn.durationSeconds, {
          title: zh ? '芭蕉洞前云雾散去' : 'Mist clears at Banana-Leaf Gate',
        }),
      ] : []),
      g.say('xy-m9-say', [
        [E.ironFan, zh ? '怎么扇不动这猴子了？不好，快闭洞门！' : 'Why won’t this monkey budge?! Quick—seal the cave!'],
        [E.wukong, zh ? '嘿嘿，有灵吉菩萨的定风丹，你可扇不动俺！再不借扇，老孙就化只小虫，从门缝钻进去！' : 'Ha! With Lingji’s Wind-Fixing Pearl, your wind can’t move me! Lend me the fan or I’ll turn into a gnat and slip through the crack!'],
      ]),
      g.say('xy-m9-done', [
        [E.ironFan, zh ? '罢了！扇子从门缝递给你，拿了就走！' : 'Enough! I’ll pass the fan through the gate. Take it and go!'],
      ]),
      // Add the journal entry only once the spoken handoff has finished.
      g.act('xy-m9-act-4', grantTangClue('xy-clue-false-fan', '罗刹女交出一把芭蕉扇。去火焰山口试试，能否扇灭山火？', 'Princess Iron Fan handed over a fan. Will it put out the flames at the pass?', ['芭蕉扇', '试扇'])),
      m10,
    )

    // m10 -> False fan intensifies blaze, Earth God reveals origin & Red Boy story -> m11
    g.chain(
      g.port(m10, 'testFan'),
      g.acts('xy-m10-burn', [
        { type: 'set-health', entityId: E.wukong, mode: 'damage', value: 35 },
        revokeTangClue('xy-clue-false-fan'),
        teleportEntity(E.earthGod, E.wukong, { animation: { ...mistCut(1.5), arrivalEffects: ['mist', 'spark', 'fade'] } }),
      ]),
      g.say('xy-m10-say', [
        [E.wukong, zh ? '哎呀！越扇火越旺，那婆娘给了把假扇！' : 'Ow! The flames grew fiercer—she tricked me with a fake fan!'],
        [E.earthGod, zh ? '大圣息怒。这火焰山原是当年您蹬倒八卦炉落下的火砖所化；如今要得真扇，须往北边积雷山摩云洞寻牛魔王。顺带告知他，红孩儿已归正成了善财童子，或能化干戈为玉帛。' : 'Peace, Great Sage. These flames fell from the Eight-Trigram Furnace you kicked over long ago. Seek the Bull Demon King north at Cloud-Touching Cave—and tell him Red Boy now serves peacefully as a Bodhisattva’s attendant.'],
      ]),
      g.acts('xy-m10-clues', [
        grantTangClue('xy-clue-seek-bull', '土地告知，要借真芭蕉扇须先去积雷山摩云洞寻牛魔王。', 'The Earth God advised visiting the Bull Demon King at Cloud-Touching Cave to obtain the true fan.', ['牛魔王', '摩云洞']),
        grantTangClue('xy-clue-red-boy-story', '红孩儿已归正为善财童子，安享清福，可用来宽慰牛魔王夫妇。', 'Red Boy now lives in peace as an enlightened attendant—news that may soften the Bull King.', ['红孩儿', '善财童子']),
      ]),
      m11,
    )

    // m11: Wukong uses his disguise to get the true fan at the same gate.
    g.chain(
      g.port(m11, 'arrive'),
      g.acts('xy-m11-in', [
        { type: 'set-definition', entityId: E.wukong, definitionId: 'bull-demon-king', healthMode: 'keep-ratio' },
      ]),
      g.say('xy-m11-say', [
        [E.wukong, zh ? '夫人，且别开门！那猴头诡计多端，快从门缝把真芭蕉扇递给老牛收好！' : 'Wife, keep the gate shut! That monkey is full of tricks. Pass me the true Banana Fan through the gate for safekeeping!'],
        [E.ironFan, zh ? '大王回来得正好。接稳了，这真扇你务须贴身藏妥！' : 'Just in time, my lord. Here, take it and keep it close!'],
      ]),
      g.acts('xy-m11-out', [
        grantTangClue('xy-clue-true-fan', '孙悟空化身牛魔王，从罗刹女手中智取到真芭蕉扇。', 'Disguised as the Bull King, Wukong secured the true Banana Fan from Princess Iron Fan.', ['真芭蕉扇']),
      ]),
      g.delay('xy-m11-revert-delay', 2),
      g.acts('xy-m11-revert', [
        { type: 'set-definition', entityId: E.wukong, definitionId: 'monkey-king', healthMode: 'keep-ratio' },
        story(
          zh ? '智取真扇' : 'The True Fan Secured',
          zh ? '真芭蕉扇已经到手！快带真扇回火焰山土地庙与师父会合。' : 'The true Banana Fan is yours! Bring it back to the Earth-God Shrine to reunite with Master.',
        ),
      ]),
      m12,
    )

    // m12 -> extinguish fire wall -> check redeemed + full party -> root-extinguished vs united
    const m12Check = g.check('xy-m12-check', {
      root: {
        label: zh ? '断绝火根·师徒圆满' : 'Flame Root Extinguished',
        value: [
          { type: 'scenario-outcome', scenarioId: 'xy-side-bull-king', outcomeId: 'xy-bull-redeemed' },
          { type: 'party-size', leaderId: E.wukong, comparison: 'gte', value: 5, aliveOnly: true },
        ],
      },
    }, { title: zh ? '火焰山终局判定' : 'Flaming Mountain Finale' })

    // Dialogue clears commands for the whole cast. Start the walk only after
    // the last line of each ending. Send Wukong ahead to a separate patch of
    // road, or Tang's party-follow rule turns him straight back at the pass.
    const crossPass = (id: string) => {
      const march = (key: string, actor: string, x: number, z: number) => g.act(key, {
        type: 'issue-command', entityId: actor,
        command: { type: 'move', ...(shrineEscortPost ? { procession: true } : {}), target: { kind: 'waypoint', id: `point:${x},0.4,${z}` } },
      })
      const first = march(id, E.tang, -35, 5)
      const second = march(`${id}-escort`, E.wukong, -32, 2)
      if (!shrineEscortPost) return [first, second]
      // Each live companion has a different patch of the road. Fan out the
      // orders before waiting: a slow horse must not hold up the whole party.
      const destinations = [[E.bajie, -33, -2], [E.wujing, -37, 1], [E.whiteHorse, -38, -3]] as const
      const eligible = (actor: string): WorldScenarioCondition[] => [
        { type: 'party-member', entityId: actor, leaderId: E.wukong, status: 'active' },
        { type: 'entity-alive', entityId: actor, alive: true },
        { type: 'entity-downed', entityId: actor, downed: false },
        { type: 'visibility', target: { kind: 'entity', id: actor }, visible: true },
      ]
      const joined = g.join(`${id}-orders-ready`, 'all')
      for (const [actor, x, z] of destinations) {
        const check = g.check(`${id}-able-${actor}`, { walks: eligible(actor) })
        g.link(second, check)
        const issued = g.join(`${id}-issued-${actor}`, 'any')
        g.chain(g.port(check, 'walks'), march(`${id}-walk-${actor}`, actor, x, z), issued)
        g.link(g.port(check, 'else'), issued)
        g.link(issued, joined)
      }
      const ready = g.wait(`${id}-party-arrives`, { gathered: {
        ...afterSeconds(0), readyWhen: { mode: 'all', conditions: [{
          type: 'party-at-area', leaderId: E.wukong, areaId: 'xy-area-west-road',
        }] },
      } }, { title: zh ? '等同行众人越过山口' : 'Wait for the pilgrims to cross' })
      g.link(joined, ready)
      const done = g.delay(`${id}-gathered`, 0)
      g.link(g.port(ready, 'gathered'), done)
      g.link(first, second)
      return [[first, done]]
    }

    g.chain(
      g.port(m12, 'extinguish'),
      g.act('xy-m12-hide-fire', { type: 'set-visibility', target: { kind: 'structure', id: 'struct-fire-wall' }, visible: false, hideEffect: 'collapse' }),
      g.say('xy-m12-say', [
        [E.wukong, zh ? '一扇熄火，二扇生风，三扇下雨——火焰山通了！' : 'One wave quenches the blaze, two raise the wind, three summon rain—Flaming Mountain is open!'],
        [E.tang, zh ? '善哉善哉，多亏悟空与众徒弟齐心协力，咱们踏上西去大道吧！' : 'Praise be—thanks to Wukong and all my disciples, the road west lies clear!'],
      ]),
      ...(edition === 'classic' ? [g.act('xy-m12-march', {
        type: 'issue-command', entityId: E.tang,
        command: { type: 'move', target: { kind: 'structure', id: 'struct-west-road' } },
      })] : []),
      m12Check,
    )

    g.chain(
      g.port(m12Check, 'root'),
      g.say('xy-m12-root-say', [
        [E.wukong, zh ? '老孙再连扇四十九扇，断绝火根，教这八百里从此风调雨顺！' : 'Forty-nine waves more to extinguish the root of flame forever—let rain bless these eight hundred li!'],
        [E.bullKing, zh ? '大圣高义，老牛与夫人既知孩儿平安，愿就此皈依向善。' : 'Great Sage, knowing our son is at peace, my wife and I lay down arms and turn toward virtue.'],
      ]),
      ...(edition === 'expanded' ? crossPass('xy-m12-root-march') : []),
      g.act('xy-m12-root-story', story(
        zh ? '结局 · 断绝火根·师徒圆满' : 'Ending · Flame Root Extinguished',
        zh ? '孙悟空连扇四十九扇断绝火焰山火根，牛魔王夫妇释怀皈依，师徒五人全员齐整，迎着甘霖踏上西去大道。' : 'Forty-nine sweeps extinguish the root of flame forever. The Bull King and Iron Fan make peace, and all five pilgrims walk west beneath gentle rain.',
      )),
      g.outcome('xy-m12-root-end', 'xy-ending-root-extinguished', {
        title: zh ? '结局 · 断绝火根·师徒圆满' : 'Ending · Flame Root Extinguished',
        lock: true,
        haltCampaign: true,
      }),
    )

    g.chain(
      g.port(m12Check, 'else'),
      ...(edition === 'expanded' ? crossPass('xy-m12-march') : []),
      g.act('xy-m12-united-story', story(
        zh ? '结局 · 师徒齐心过火焰山' : 'Ending · Across Flaming Mountain Together',
        zh ? '火焰山烈焰熄灭，甘霖洒满山口。取经师徒整顿行囊，沿西去大道继续踏上求法征程。' : 'The flames subside beneath cooling rain, and the pilgrims step onto the Great Road West to continue their quest.',
      )),
      g.outcome('xy-m12-united-end', 'xy-ending-united', {
        title: zh ? '结局 · 师徒齐心过火焰山' : 'Ending · Across Flaming Mountain Together',
        lock: true,
        haltCampaign: true,
      }),
    )

    return g.build()
  }

  // -------------------------------------------------------------------------
  // 2. Side 1: xy-side-guard (伽蓝护法, loop up to 4 times with 20s cooldown)
  // -------------------------------------------------------------------------
  const buildGuardGraph = () => {
    const g = scenarioGraph()
    const fall = g.wait('xy-g1', {
      fall: { label: zh ? '唐僧倒地' : 'Tang Sanzang downed', value: downed(E.tang) },
    }, {
      title: zh ? '暗中护持' : 'Hidden Guardians',
      description: zh ? '唐三藏倒地时，六丁六甲与护教伽蓝最多暗中护持三次；第四次倒地将导致取经中断。' : 'Hidden guardians revive Tang Sanzang up to three times; a fourth fall ends the pilgrimage.',
      cooldownSeconds: 20,
    })
    g.chain(g.start('xy-guard-start'), fall)
    const spent = g.check('xy-g1-spent', {
      halt: { label: zh ? '护法用尽·取经中断' : 'Guardians spent · Halted', value: [passedAtLeast('xy-side-guard', 'xy-g1', 4)] },
    }, { title: zh ? '护法次数判定' : 'Guardian Charges' })
    g.chain(g.port(fall, 'fall'), spent)
    g.chain(
      g.port(spent, 'halt'),
      g.act('xy-g1-halt-story', story(
        zh ? '结局 · 取经中断' : 'Ending · Pilgrimage Halted',
        zh ? '暗中护法的神力已经耗尽，唐三藏力竭倒地，西天取经之路就此中断。' : 'With the hidden guardians’ strength exhausted, Tang Sanzang can go no further and the pilgrimage ends.',
      )),
      g.outcome('xy-g1-halted', 'xy-ending-halted', {
        title: zh ? '结局 · 取经中断' : 'Ending · Pilgrimage Halted',
        lock: true,
        haltCampaign: true,
      }),
    )
    const protect = g.chain(
      g.port(spent, 'else'),
      g.act('xy-g1-protect-story', story(
        zh ? '伽蓝暗中护持' : 'Hidden Guardians Intervene',
        zh ? '六丁六甲、护教伽蓝在暗中显灵护持，助唐三藏起身后重振精神。' : 'Hidden celestial guardians shield Tang Sanzang, restoring his strength as he rises.',
      )),
      g.delay('xy-g1-wait', 8.5),
      g.act('xy-g1-heal', healthRatio(E.tang, 0.7)),
    )
    g.link(protect, fall)
    return g.build()
  }

  // -------------------------------------------------------------------------
  // 3. Side 2: xy-side-bowl-cave (波月洞·黄袍怪, mutexGroup: xy-bajie-horse)
  // -------------------------------------------------------------------------
  const buildBowlCaveGraph = () => {
    const g = scenarioGraph()
    const expanded = edition === 'expanded'
    const unlockCell: WorldScenarioAction[] = expanded ? [
      hide(JOURNEY_WEST_CELL_DOOR),
      { type: 'issue-command', entityId: E.tang, command: { type: 'stop' } },
    ] : []
    const captive: WorldScenarioCondition[] = [
      { type: 'visibility', target: JOURNEY_WEST_CELL_DOOR, visible: true },
      { type: 'in-area', entityId: E.tang, areaId: 'xy-area-bowl-cell' },
    ]
    const s21 = g.wait('xy-s2-1', {
      ambush: {
        label: zh ? '唐三藏进入林中' : 'Tang Sanzang enters the forest',
        value: enters(E.tang, 'xy-area-black-pine', {
          conditions: { mode: 'all', conditions: [hasClue(E.tang, 'xy-clue-banishment-letter')] },
        }),
      },
    }, {
      title: zh ? '黑松林遇妖' : 'Ambush in Black Pine Forest',
      description: zh ? '护送唐三藏沿黑松林山路继续西行。' : 'Escort Tang Sanzang west along the Black Pine trail.',
    })
    const yellowRobeLow = healthBelow(E.yellowRobe, 0.2, {
      alternatives: [{
        eventType: 'damage',
        targetId: E.yellowRobe,
        conditions: { mode: 'all', conditions: [{ type: 'health-ratio', entityId: E.yellowRobe, comparison: 'lte', value: 0.2 }] },
      }],
    })
    const s22 = g.wait('xy-s2-2', {
      direct: { label: zh ? '力克黄袍怪直救师父' : 'Overpower Yellow Robe directly', value: yellowRobeLow },
      retreat: {
        label: zh ? '八戒败阵·小白龙劝请大圣' : 'Bajie defeated · White Dragon advises',
        value: healthBelow(E.bajie, 0.3, {
          conditions: { mode: 'all', conditions: [{ type: 'in-area', entityId: E.bajie, areaId: 'xy-area-bowl-cave' }] },
          alternatives: [
            healthBelow(E.wujing, 0.3, {
              conditions: { mode: 'all', conditions: [{ type: 'in-area', entityId: E.wujing, areaId: 'xy-area-bowl-cave' }] },
            }),
            talkTo(E.bajie, E.whiteHorse),
          ],
        }),
      },
      ...(expanded ? {
        moonwell: {
          label: zh ? '绕到后洞照月井' : 'Slip around to the Moonwell',
          value: enters(E.bajie, 'xy-area-moonwell', {
            conditions: { mode: 'all', conditions: captive },
            alternatives: [{
              eventType: 'command-issued', commandType: 'move', actorId: E.bajie, targetId: 'struct-xy-moonwell',
              conditions: { mode: 'all', conditions: captive },
            }],
          }),
        },
      } : {}),
    }, {
      title: expanded ? (zh ? '波月洞·三条救师路' : 'Three Ways to Rescue Master') : (zh ? '八戒败阵·小白龙' : 'Bajie’s Retreat & White Dragon'),
      description: expanded
        ? (zh ? '正门可战黄袍怪，退回可请大师兄。若不想惊动守卫，从桃林沿溪南行，循青灯进后洞。' : 'Face Yellow Robe or ask the White Horse for help. To slip past the guards, follow the brook south from the orchard to the blue lamps.')
        : (zh ? '闯入波月洞营救唐僧；若不敌黄袍怪，退回与白龙马商议请回大师兄。' : 'Storm Moon-Wave Cave to rescue Master, or consult the White Horse to recall Wukong.'),
    })
    const s23 = g.wait('xy-s2-3', {
      rescue: { label: zh ? '重创黄袍怪救出师父' : 'Drive off Yellow Robe', value: yellowRobeLow },
    }, {
      title: zh ? '救出师父' : 'Rescue Master',
      description: zh ? '将波月洞黄袍怪打至残血（20% 以下），逼天庭召回奎木狼星救出唐三藏。' : 'Bring Yellow Robe below 20% health so Heaven recalls him and Tang Sanzang is freed.',
    })

    g.chain(g.start('xy-bowl-start'), s21)
    g.chain(
      g.port(s21, 'ambush'),
      g.acts('xy-s2-1-show', [
        teleportEntity(E.yellowRobe, E.tang),
        show({ kind: 'entity', id: E.yellowRobe }),
      ]),
      g.say('xy-s2-1-say', [
        [E.yellowRobe, zh ? '哈哈！孙猴子既已被逐，这唐僧肉今日便归我波月洞了！' : 'Ha! With Monkey banished, Tang Sanzang belongs to Moon-Wave Cave today!'],
        [E.tang, zh ? '八戒、悟净，快去波月洞救我！' : 'Bajie, Wujing—help!'],
      ]),
      g.acts('xy-s2-1-capture', [
        { type: 'leave-party', entityId: E.tang },
        setFaction(E.tang, 'neutral'),
        teleportPoint(E.tang, 43, 29, { animation: { ...mistCut(2), departureEffects: ['lightning', 'mist', 'fade'] } }),
        { type: 'issue-command', entityId: E.tang, command: { type: 'guard', target: { kind: 'waypoint', id: 'point:43,0,29' } } },
        teleportPoint(E.yellowRobe, 40, 24),
        setFaction(E.yellowRobe, 'red'),
        show({ kind: 'entity', id: E.bowlImp1 }),
        show({ kind: 'entity', id: E.bowlImp2 }),
        ...(expanded ? [show(JOURNEY_WEST_CELL_DOOR)] : []),
      ]),
      s22,
    )

    // A spoken summons and a direct victory both return Master to Bajie.
    // Preserve the original release node IDs for in-progress saves.
    const stop = g.acts('xy-s2-2-direct-stop', [
      setFaction(E.yellowRobe, 'neutral'),
      { type: 'issue-command', entityId: E.yellowRobe, command: { type: 'stop' } },
    ])
    const recall = g.say('xy-s2-2-direct-say', [
      [E.yellowRobe, zh ? '不好，天庭星官来召！奎木狼且回天复命！' : 'Heaven’s summons! The Star of Wood Wolf must return above!'],
    ])
    const delay = g.delay('xy-s2-2-direct-delay', 3)
    const release = g.acts('xy-s2-2-direct-free', [
      hide({ kind: 'entity', id: E.yellowRobe }),
      hide({ kind: 'entity', id: E.bowlImp1 }),
      hide({ kind: 'entity', id: E.bowlImp2 }),
      setFaction(E.tang, 'blue'),
      { type: 'join-party', entityId: E.tang, leaderId: E.bajie, partyName, status: 'active' },
      ...unlockCell,
    ])
    g.chain(
      g.port(s22, 'direct'),
      stop, recall, delay,
      release,
      g.outcome('xy-s2-2-direct-end', 'xy-bowl-without-monkey', { lock: true }),
    )

    if (expanded) {
      // Only a deliberate detour draws the guards away. Walking into the
      // gallery by hand also works, but issuing a move never grants the clue.
      const atWell = g.check('xy-s2-2-at-well', {
        inside: [{ type: 'in-area', entityId: E.bajie, areaId: 'xy-area-moonwell' }],
      })
      const approach = g.wait('xy-s2-2-approach', {
        arrive: {
          label: zh ? '沿青灯走到照月井' : 'Follow the blue lamps to the Moonwell',
          value: enters(E.bajie, 'xy-area-moonwell'),
        },
      }, { title: zh ? '悟净引开守卫' : 'Wujing Draws the Guards Away' })
      g.chain(
        g.port(s22, 'moonwell'),
        g.acts('xy-s2-2-diversion', [
          setFaction(E.yellowRobe, 'neutral'),
          { type: 'issue-command', entityId: E.yellowRobe, command: { type: 'stop' } },
          hide({ kind: 'entity', id: E.yellowRobe }),
          hide({ kind: 'entity', id: E.bowlImp1 }),
          hide({ kind: 'entity', id: E.bowlImp2 }),
        ]),
        atWell,
      )
      g.chain(
        g.port(atWell, 'else'),
        g.say('xy-s2-2-divert-say', [
          [E.wujing, zh ? '二师兄，我去引开守卫。你认准青灯，听见水声就是后洞了！' : 'I’ll draw them away. Follow the blue lights, Brother. When you hear water, you’re there!'],
        ]),
        approach,
      )
      const summon = g.wait('xy-s2-2-summon', {
        name: {
          label: zh ? '唤出奎木狼真名' : 'Call the Star Wolf by name',
          value: talkTo(E.bajie, E.yellowRobe, {
            conditions: { mode: 'all', conditions: [hasClue(E.tang, 'xy-clue-moonwell')] },
          }),
        },
      }, {
        title: zh ? '井里少了一颗星' : 'A Missing Star',
        description: zh ? '借天庭点卯的钟声，对井边的黄袍怪喊出星名。' : 'Echo the heavenly roll call and call Yellow Robe by his celestial name.',
      })
      const reveal = g.acts('xy-s2-2-moonlight', [
        teleportPoint(E.yellowRobe, 44, 42),
        show({ kind: 'entity', id: E.yellowRobe }),
      ])
      g.link(g.port(atWell, 'inside'), reveal[0])
      g.chain(
        g.port(approach, 'arrive'),
        reveal,
        g.say('xy-s2-2-reflection', [
          [E.bajie, zh ? '怪了，井里照出二十七颗星。空的那一格，怎么站着头黄毛狼？' : 'Twenty-seven stars in the water. Why is a yellow wolf standing where the last one should be?'],
          [E.yellowRobe, zh ? '天庭点卯的钟声……十几年了，这口井怎还在替我听着？' : 'The bell for Heaven’s roll call… All these years, has the well been listening for me?'],
          [E.bajie, zh ? '俺老猪从前也在天上当差。西方七宿打头的，可不正是奎木狼！' : 'I served up there too. First of the seven western stars: the Star Wolf!'],
        ]),
        g.act('xy-s2-2-read-star', grantTangClue('xy-clue-moonwell', '照月井中独缺奎宿。唤出奎木狼真名便能催他归位。', 'The Star Wolf is missing from the well. Call his name to summon him back to Heaven.', ['照月井', '奎木狼'])),
        summon,
      )
      g.chain(
        g.port(summon, 'name'),
        g.say('xy-s2-2-roll-call', [
          [E.bajie, zh ? '奎木狼，点到你的名了！' : 'Star Wolf, they’re calling your name!'],
          [E.yellowRobe, zh ? '臣在！……唉，竟应了。开门，放那长老走吧。' : 'Present! …Ah. I answered. Open the cell and let the monk go.'],
        ]),
        release[0],
      )
    }

    // The retreat is a cut to the same clearing for its speakers. Resolve
    // the Dragon's landing with his larger body, next to the actual landing
    // for Bajie rather than the nominal center of a potentially occupied road.
    const withinEarshot: WorldScenarioCondition = {
      type: 'near-entity', entityId: E.whiteHorse, targetId: E.bajie, maxDistanceStuds: 6,
    }
    const canAdvise: WorldScenarioCondition[] = [withinEarshot, { type: 'entity-downed', entityId: E.whiteHorse, downed: false }]
    const regroup = g.check('xy-s2-2-retreat-regroup', { together: canAdvise })
    g.chain(
      g.port(s22, 'retreat'),
      g.acts('xy-s2-2-retreat-act', [
        teleportPoint(E.bajie, 22, 0, { animation: { ...mistCut(1.4), departureEffects: ['fade'], arrivalEffects: ['fade'] } }),
        teleportPoint(E.wujing, 22, 0),
        { type: 'set-definition', entityId: E.whiteHorse, definitionId: 'dragon', healthMode: 'full' },
      ]),
      g.act('xy-s2-2-retreat-dragon-land', teleportEntity(E.whiteHorse, E.bajie)),
      regroup,
    )
    const advice = g.say('xy-s2-2-retreat-say', [
      [E.whiteHorse, zh ? '二师兄！那黄袍怪神通广大，唯有速去花果山请回大师兄，方能救出师父！' : 'Second Brother! Yellow Robe is too mighty—fly to Flower-Fruit Mountain and bring back Senior Brother Wukong!', { listenerId: E.bajie }],
      [E.bajie, zh ? '容俺喘口气。小白龙，一会儿你给俺指条云路，俺这就去花果山请猴哥！' : 'Let me catch my breath. Then show me the way through the clouds, Little Dragon, and I’ll fetch Brother Monkey!', { listenerId: E.whiteHorse }],
    ])
    g.link(g.port(regroup, 'together'), advice)
    // An obstructed landing may leave the two apart. Fall back to the usual
    // player interaction rather than speaking across the map or granting a clue.
    const waitForDragon = g.wait('xy-s2-2-wait-for-dragon', {
      meet: talkTo(E.bajie, E.whiteHorse, {
        readyWhen: { mode: 'all', conditions: canAdvise },
        cancelWhen: { mode: 'all', negate: true, conditions: [withinEarshot] },
      }),
    }, { title: zh ? '与小白龙会合' : 'Regroup with the White Dragon' })
    g.link(g.port(regroup, 'else'), waitForDragon)
    g.link(g.port(waitForDragon, 'meet'), advice)
    const s22RetreatEnd = g.chain(
      advice,
      g.act('xy-s2-2-clue', grantTangClue('xy-clue-seek-monkey', '小白龙现出龙身，力劝八戒速赴花果山请回大师兄。', 'The White Dragon urged Bajie to fly to Flower-Fruit Mountain and recall Wukong.', ['请回大圣', '小白龙'])),
    )
    // Revert dragon back to white-horse after 25s via a non-blocking stage-timer wait
    // (so it never holds the global dialogue playback lane while xy-side-monkey-return plays!)
    g.link(s22RetreatEnd, s23)
    const horseRevertWait = g.wait('xy-s2-2-horse-revert-wait', {
      revert: afterSeconds(25),
    }, { title: zh ? '白龙马复原计时' : 'White Dragon Revert Timer' })
    g.link(s22RetreatEnd, horseRevertWait)
    g.chain(
      g.port(horseRevertWait, 'revert'),
      g.act('xy-s2-2-horse-revert', { type: 'set-definition', entityId: E.whiteHorse, definitionId: 'white-horse', healthMode: 'keep-ratio' }),
    )

    // s2-3 -> Yellow Robe recalled -> check if Wukong is back in party
    const s23Check = g.check('xy-s2-3-check', {
      withMonkey: {
        label: zh ? '大圣同救师父' : 'Rescued with Wukong',
        value: [{ type: 'party-member', entityId: E.wukong, status: 'active' }],
      },
    }, { title: zh ? '归队判定' : 'Rescuer Check' })
    g.chain(
      g.port(s23, 'rescue'),
      g.acts('xy-s2-3-stop', [
        setFaction(E.yellowRobe, 'neutral'),
        { type: 'issue-command', entityId: E.yellowRobe, command: { type: 'stop' } },
      ]),
      g.say('xy-s2-3-say', [
        [E.yellowRobe, zh ? '天庭星宿相召，奎木狼归位去了！' : 'Heaven recalls the Star of Wood Wolf—I yield!'],
      ]),
      g.delay('xy-s2-3-delay', 3),
      g.acts('xy-s2-3-free', [
        hide({ kind: 'entity', id: E.yellowRobe }),
        hide({ kind: 'entity', id: E.bowlImp1 }),
        hide({ kind: 'entity', id: E.bowlImp2 }),
        setFaction(E.tang, 'blue'),
        ...unlockCell,
      ]),
      s23Check,
    )
    g.chain(
      g.port(s23Check, 'withMonkey'),
      g.act('xy-s2-3-join-wk', { type: 'join-party', entityId: E.tang, leaderId: E.wukong, partyName, status: 'active' }),
      g.outcome('xy-s2-3-end-wk', 'xy-bowl-with-monkey', { lock: true }),
    )
    g.chain(
      g.port(s23Check, 'else'),
      g.act('xy-s2-3-join-bj', { type: 'join-party', entityId: E.tang, leaderId: E.bajie, partyName, status: 'active' }),
      g.outcome('xy-s2-3-end-bj', 'xy-bowl-without-monkey', { lock: true }),
    )

    return g.build()
  }

  // -------------------------------------------------------------------------
  // 4. Side 3: xy-side-monkey-return (义激美猴王, mutexGroup: xy-bajie-horse)
  // -------------------------------------------------------------------------
  const buildMonkeyReturnGraph = () => {
    const g = scenarioGraph()
    const s31 = g.wait('xy-s3-1', {
      fly: {
        label: zh ? '腾云赴花果山' : 'Fly to Flower-Fruit Mountain',
        value: talkTo(E.bajie, E.whiteHorse, {
          conditions: { mode: 'all', conditions: [hasClue(E.tang, 'xy-clue-seek-monkey')] },
        }),
      },
    }, {
      title: zh ? '腾云赴花果山' : 'Cloud-Leap to Flower-Fruit Mountain',
      description: zh ? '由猪八戒与白龙马交谈，腾云前往花果山水帘洞请回孙悟空。' : 'Have Bajie talk to the White Horse to cloud-leap to Flower-Fruit Mountain.',
    })
    const s32 = g.wait('xy-s3-2', {
      provoke: { label: zh ? '义激美猴王' : 'Provoke the Monkey King', value: talkTo(E.bajie, E.wukong) },
    }, {
      title: zh ? '激将' : 'The Taunt',
      description: zh ? '在水帘洞与孙悟空交谈，用激将法请回大师兄。' : 'Speak with Sun Wukong at Water-Curtain Cave to rouse him back into action.',
    })
    const s33 = g.wait('xy-s3-3', {
      reconcile: {
        label: zh ? '师徒和好' : 'Reconcile with Master',
        value: talkTo(E.wukong, E.tang, {
          conditions: {
            mode: 'all',
            conditions: [
              hasClue(E.tang, 'xy-clue-bone-inscription'),
              { type: 'faction', entityId: E.tang, factionId: 'blue' },
            ],
          },
        }),
      },
    }, {
      title: zh ? '大圣归来·师徒和好' : 'Return & Reconciliation',
      description: zh ? '救出唐三藏后，由孙悟空与师父交谈冰释前嫌、撤销贬书。' : 'Once Tang Sanzang is free, speak with him as Sun Wukong to revoke the banishment.',
    })

    // A blocking wait here lets Wujing finish the fight before Wukong can
    // rejoin it. Long Road alone holds the interaction for its longer shot.
    const outbound = cloudFlight(4, 18)
    g.chain(g.start('xy-return-start'), s31)
    g.chain(
      g.port(s31, 'fly'),
      g.act('xy-s3-1-tp', teleportStructure(E.bajie, 'struct-huaguo-mountain', { animation: outbound, focusCamera: true })),
      s32,
    )

    // v1.3: check whether Tang was already rescued (faction blue) so he joins Wukong's party immediately
    const s32TangCheck = g.check('xy-s3-2-tang-check', {
      rescued: {
        label: zh ? '唐僧已脱险·同步归队' : 'Master already rescued',
        value: [{ type: 'faction', entityId: E.tang, factionId: 'blue' }],
      },
    }, { title: zh ? '唐僧归队检查' : 'Master Party Sync' })

    // The rescue may finish in parallel while Bajie is away. Report what has
    // actually happened, then name the grove where the cloud journey ends.
    const s32Report = g.check('xy-s3-2-report', {
      rescued: {
        label: zh ? '师父已脱险' : 'Master is safe',
        value: [{ type: 'faction', entityId: E.tang, factionId: 'blue' }],
      },
    }, { title: zh ? '师父近况' : 'News of Master' })
    g.link(g.port(s32, 'provoke'), s32Report)
    g.chain(
      g.port(s32Report, 'rescued'),
      g.say('xy-s3-2-report-safe', [
        [E.bajie, zh ? '猴哥，师父已脱了险！可你若不回去，他怕是还要把白虎岭上的事想岔了。' : 'Brother Monkey, Master’s safe now! But if you don’t come back, he’ll never get White Bone Ridge straight.', { listenerId: E.wukong }],
      ]),
      'xy-s3-2-say',
    )
    g.chain(
      g.port(s32Report, 'else'),
      g.say('xy-s3-2-report-captive', [
        [E.bajie, zh ? '猴哥！师父还困在波月洞。那黄袍怪还说你这齐天大圣不过是个畏战躲山的弼马温！' : 'Brother Monkey! Master’s still trapped in Moon-Wave Cave. Yellow Robe says the Great Sage is just a runaway stable-keeper hiding in the hills!', { listenerId: E.wukong }],
      ]),
      'xy-s3-2-say',
    )
    g.chain(
      g.say('xy-s3-2-say', [
        [E.wukong, zh ? '八戒，跟紧了！咱们先在黑松林落脚，再去见师父。' : 'Stay close, Bajie! We’ll touch down in Black Pine Forest first, then go find Master.', { listenerId: E.bajie }],
      ]),
      g.act('xy-s3-2-rejoin-blue', setFaction(E.wukong, 'blue')),
      g.acts('xy-s3-2-act', [
        { type: 'adjust-relationship', fromId: E.wukong, toId: E.tang, affinityDelta: 30, reason: zh ? '八戒义激美猴王' : 'Bajie roused Wukong to rescue Master' },
        { type: 'set-controller', entityId: E.wukong, controller: 'player', focusCamera: true },
        teleportPoint(E.wukong, 22, 0, { animation: cloudFlight(5, 18), focusCamera: true }),
        { type: 'leave-party', entityId: E.bajie },
        { type: 'leave-party', entityId: E.wujing },
        { type: 'leave-party', entityId: E.whiteHorse },
        { type: 'join-party', entityId: E.bajie, leaderId: E.wukong, partyName, status: 'active' },
        { type: 'join-party', entityId: E.wujing, leaderId: E.wukong, partyName, status: 'active' },
        { type: 'join-party', entityId: E.whiteHorse, leaderId: E.wukong, partyName, status: 'active' },
        teleportPoint(E.bajie, 23, 1),
      ]),
      s32TangCheck,
    )
    g.chain(
      g.port(s32TangCheck, 'rescued'),
      g.acts('xy-s3-2-join-tang', [
        { type: 'leave-party', entityId: E.tang },
        { type: 'join-party', entityId: E.tang, leaderId: E.wukong, partyName, status: 'active' },
      ]),
      s33,
    )
    g.link(g.port(s32TangCheck, 'else'), s33)

    g.chain(
      g.port(s33, 'reconcile'),
      g.say('xy-s3-3-say', [
        [E.tang, zh ? '悟空，此番险些酿成大祸，方知白虎岭所遇确是白骨尸魔。贬书作废，师徒重归于好吧。' : 'Wukong, this peril proved White Bone Ridge truly hid a demon. The banishment is void—walk with me again.'],
        [E.wukong, zh ? '师父言重了！师徒五人齐整，咱们西进火焰山！' : 'Say no more, Master! All five of us are whole again—westward to Flaming Mountain!'],
      ]),
      g.acts('xy-s3-3-act', [
        { type: 'adjust-relationship', fromId: E.tang, toId: E.wukong, trustDelta: 60, affinityDelta: 25, reason: zh ? '大圣归来师徒和好' : 'Wukong returned and reconciled with Master' },
        revokeTangClue('xy-clue-banishment-letter'),
        { type: 'leave-party', entityId: E.tang },
        { type: 'join-party', entityId: E.tang, leaderId: E.wukong, partyName, status: 'active' },
      ]),
      g.outcome('xy-s3-3-end', 'xy-return-reconciled', { lock: true }),
    )

    return g.build()
  }

  // -------------------------------------------------------------------------
  // 5. Side 4: xy-side-xumi (小须弥山·求取定风丹)
  // -------------------------------------------------------------------------
  const buildXumiGraph = () => {
    const g = scenarioGraph()
    const s41 = g.wait('xy-s4-1', {
      land: {
        label: zh ? '落入小须弥山' : 'Land at Little Mount Meru',
        value: enters(E.wukong, 'xy-area-xumi', {
          conditions: { mode: 'all', conditions: [{ type: 'stage-status', scenarioId: 'xy-main-journey', stageId: 'xy-m8', status: 'completed' }] },
        }),
      },
    }, {
      title: zh ? '落入小须弥山' : 'Arrival at Little Mount Meru',
      description: zh ? '被芭蕉扇扇至小须弥山后，拜见灵吉菩萨求取解方。' : 'After being blown to Little Mount Meru, seek counsel from Lingji Bodhisattva.',
    })
    const s42 = g.wait('xy-s4-2', {
      pearl: { label: zh ? '求取定风丹' : 'Receive Wind-Fixing Pearl', value: talkTo(E.wukong, E.lingji) },
    }, {
      title: zh ? '求取定风丹' : 'Obtain the Wind-Fixing Pearl',
      description: edition === 'expanded'
        ? (zh ? '到山脚石坪与灵吉菩萨交谈，领取定风丹后再回芭蕉洞借扇。' : 'Meet Lingji Bodhisattva on the lower stone terrace, then take the Wind-Fixing Pearl back to Banana-Leaf Cave.')
        : (zh ? '与灵吉菩萨交谈领取定风丹，随后返回芭蕉洞再借扇。' : 'Talk to Lingji Bodhisattva to receive the Wind-Fixing Pearl and return to Banana-Leaf Cave.'),
    })

    const listener = edition === 'expanded' ? { listenerId: E.wukong } : undefined
    g.chain(g.start('xy-xumi-start'), s41)
    g.chain(
      g.port(s41, 'land'),
      // The entry event comes from the resolved landing immediately. Do
      // not talk over the visible flight (or its camera shot).
      ...(edition === 'expanded' ? [
        g.delay('xy-s4-1-touch-down', meruWindFlight.durationSeconds, {
          title: zh ? '狂风渐歇，悟空落入小须弥山' : 'The gale eases as Wukong lands at Little Mount Meru',
        }),
      ] : []),
      g.say('xy-s4-1-say', [
        [E.lingji, edition === 'expanded'
          ? (zh ? '大圣，来山脚石坪歇歇。是罗刹女一扇把你吹来的？' : 'Catch your breath on the lower terrace, Great Sage. Did Princess Iron Fan blow you here?')
          : (zh ? '大圣何以至此？莫非是被翠云山罗刹女的芭蕉扇扇过来的？' : 'Great Sage, what wind brings you here? Princess Iron Fan’s Banana Fan, no doubt?'),
        // Keep the existing reading window for this staged landing.
        listener && { ...listener, seconds: zh ? 4.5 : 10 }],
      ]),
      s42,
    )
    g.chain(
      g.port(s42, 'pearl'),
      g.say('xy-s4-2-say', [
        [E.lingji, zh ? '这枚定风丹赠予大圣，含在口中任她如何扇也吹不动分毫。我这就送你回芭蕉洞前。' : 'Take this Wind-Fixing Pearl—her gale will not move you an inch. I will send you back to Banana-Leaf Cave.', listener],
      ]),
      g.act('xy-s4-2-clue', grantTangClue('xy-clue-wind-pearl', '灵吉菩萨所赠定风丹，可令芭蕉扇狂风吹之不动。', 'Lingji Bodhisattva’s Wind-Fixing Pearl negates the Banana Fan’s gale.', ['定风丹', '灵吉菩萨'])),
      g.delay('xy-s4-2-delay', 2),
      // Do NOT suppressAreaEvents: landing at (12,13) with wind-pearl triggers m9 (S1)
      g.act('xy-s4-2-tp', teleportPoint(E.wukong, 12, 13, { animation: meruMistReturn, focusCamera: true })),
      g.outcome('xy-s4-2-end', 'completed', { lock: true }),
    )

    return g.build()
  }

  // -------------------------------------------------------------------------
  // 6. Side 5: xy-side-bull-king (积雷山·牛魔王)
  // -------------------------------------------------------------------------
  const buildBullKingGraph = () => {
    const g = scenarioGraph()
    const s51 = g.wait('xy-s5-1', {
      visit: {
        label: zh ? '访摩云洞' : 'Visit Cloud-Touching Cave',
        value: enters(E.wukong, 'xy-area-moyun', {
          conditions: { mode: 'all', conditions: [hasClue(E.tang, 'xy-clue-seek-bull')] },
        }),
      },
    }, {
      title: zh ? '摩云洞访牛王' : 'Visit the Bull King',
      description: zh ? '前往北边积雷山摩云洞拜访牛魔王。' : 'Head north to Cloud-Touching Cave to meet the Bull Demon King.',
    })
    const s52 = g.wait('xy-s5-2', {
      persuade: {
        label: zh ? '转告红孩儿近况' : 'Share news of Red Boy',
        value: talkTo(E.wukong, E.bullKing, {
          conditions: { mode: 'all', conditions: [hasClue(E.tang, 'xy-clue-red-boy-story')] },
        }),
      },
      press: {
        label: zh ? '向玉面公主强索芭蕉扇' : 'Demand the fan from Jade',
        value: talkTo(E.wukong, E.yumian),
      },
      anger: {
        label: zh ? '兄弟反目' : 'Brothers clash',
        value: talkTo(E.wukong, E.bullKing, {
          alternatives: [{ eventType: 'stage-timer', delaySeconds: 20 }],
        }),
      },
    }, {
      title: zh ? '兄弟叙旧' : 'Old Sworn Brothers',
      description: zh ? '趁牛王还肯听，转告红孩儿的平安信；若当面逼问玉面公主，或沉默 20 秒，兄弟便要反目。' : 'Reassure the Bull King about Red Boy. If you pressure Jade or stay silent for 20 seconds, the brothers fall out.',
    })
    const s53 = g.wait('xy-s5-3', {
      banquet: {
        label: zh ? '与牛王过招' : 'Spar with the Bull King',
        value: healthBelow(E.bullKing, 0.6),
      },
      invitation: { label: zh ? '牛王赴碧波潭宴' : 'Bull King departs for banquet', value: afterSeconds(45) },
    }, {
      title: zh ? '牛王赴碧波潭宴' : 'Banquet at Bibo Pond',
      description: zh ? '与牛魔王交手将其血量压至 60% 以下（或僵持 45 秒），待他动身赴宴露破绽。' : 'Press the Bull King below 60% health (or hold out 45s) until he leaves for Bibo Pond.',
    })
    const s54Cond: WorldScenarioCondition[] = [
      { type: 'stage-status', scenarioId: 'xy-main-journey', stageId: 'xy-m11', status: 'completed' },
      hasClue(E.tang, 'xy-clue-true-fan'),
    ]
    const reunionAtShrine: WorldScenarioCondition[] = [E.wukong, E.tang].map(entityId =>
      ({ type: 'in-area', entityId, areaId: 'xy-area-earth-god-temple' }))
    const reunionConditions = shrineEscortPost ? [...s54Cond, ...reunionAtShrine] : s54Cond
    const s54 = g.wait('xy-s5-4', {
      ambush: {
        label: zh ? '携扇回土地庙会合' : 'Bring the fan back to the shrine',
        value: enters(E.wukong, 'xy-area-earth-god-temple', {
          conditions: { mode: 'all', conditions: s54Cond },
          ...(shrineEscortPost ? {
            readyWhen: { mode: 'all' as const, conditions: reunionAtShrine },
            cancelWhen: { mode: 'all' as const, negate: true, conditions: [reunionAtShrine[0]] },
          } : {}),
          alternatives: [
            talkTo(E.wukong, E.tang, { conditions: { mode: 'all', conditions: reunionConditions } }),
            talkTo(E.wukong, E.bajie, { conditions: { mode: 'all', conditions: reunionConditions } }),
          ],
        }),
      },
    }, {
      title: zh ? '归途·土地庙' : 'Return to the Shrine',
      description: zh ? '带着真芭蕉扇返回火焰山土地庙与师父会合。' : 'Carry the true Banana Fan back to the Earth-God Shrine to meet Master.',
    })
    const s55 = g.wait('xy-s5-5', {
      subdue: {
        label: zh ? '降伏牛魔王' : 'Subdue the Bull King',
        value: healthBelow(E.bullKing, 0.2, {
          alternatives: [{
            eventType: 'damage',
            targetId: E.bullKing,
            conditions: { mode: 'all', conditions: [{ type: 'health-ratio', entityId: E.bullKing, comparison: 'lte', value: 0.2 }] },
          }],
        }),
      },
    }, {
      title: zh ? '降伏牛魔王' : 'Subdue the Bull Demon King',
      description: zh ? '击败现出真身的牛魔王（将其血量压至 20% 以下），夺回真芭蕉扇。' : 'Bring the Bull Demon King below 20% health to reclaim the true Banana Fan.',
    })

    g.chain(g.start('xy-bull-start'), s51)
    g.chain(
      g.port(s51, 'visit'),
      g.act('xy-s5-1-show', show({ kind: 'entity', id: E.bullKing })),
      g.say('xy-s5-1-say', [
        [E.yumian, zh ? '大王，那毛脸雷公嘴的猴子打上门来了，快将他赶出去！' : 'My lord, that monkey has marched right to our door—drive him off!'],
        [E.bullKing, zh ? '贤弟，我只问一句。你上回在南海，可见过我那孩儿？' : 'Brother, just tell me this. Did you see my boy when you last crossed the Southern Sea?'],
      ]),
      s52,
    )

    // In the long road the Bull King and Jade share one persistent household.
    // Move the feud between factions rather than turning a single family member red.
    const bullFeud = (hostile: boolean): WorldScenarioAction => shrineEscortPost
      ? { type: 'set-faction-relation', a: MOYUN_FACTION, b: 'blue', relation: hostile ? 'hostile' : 'neutral' }
      : setFaction(E.bullKing, hostile ? 'red' : 'neutral')
    // s5-2: declining to answer has an explicit interaction as well as the idle fallback.
    const duel = g.delay('xy-s5-2-delay', 3, { title: zh ? '牛王走下石阶' : 'The Bull King descends the steps' })
    g.chain(
      duel,
      g.acts('xy-s5-2-hostile', [
        bullFeud(true),
        { type: 'issue-command', entityId: E.bullKing, command: { type: 'attack', target: { kind: 'entity', id: E.wukong } } },
      ]),
      s53,
    )
    g.chain(
      g.port(s52, 'persuade'),
      g.say('xy-s5-2-persuade-say', [
        [E.wukong, zh ? '大哥莫怪，红孩儿如今已成善财童子，安稳修行。老孙只借芭蕉扇过山，绝无恶意！' : 'Hear me, Elder Brother—Red Boy thrives in peace as an attendant of Guanyin. I only ask to borrow the fan!'],
        [E.bullKing, zh ? '哼，孩儿无恙便好……只是你欺到摩云洞门前，老牛总得先试你几棍！' : 'Hmph, good to know my son fares well… still, you came knocking at my door, so test my iron staff first!'],
      ]),
      g.acts('xy-s5-2-persuade-act', [
        grantTangClue('xy-clue-red-boy-peace', '牛魔王听闻红孩儿已成善财童子，心中宿怨大减。', 'Hearing Red Boy thrives as an enlightened attendant eased the Bull King’s resentment.', ['牛魔王', '红孩儿']),
        { type: 'adjust-relationship', fromId: E.bullKing, toId: E.wukong, hostilityDelta: -40, reason: zh ? '悟空转告红孩儿近况' : 'Wukong shared good news of Red Boy' },
      ]),
      duel,
    )
    const anger = g.say('xy-s5-2-anger-say', [
      [E.bullKing, zh ? '我问的是孩儿，你眼里却只有扇子。好，今日便不论兄弟了！' : 'I asked about my son. All you care for is the fan. So much for brotherhood!'],
    ])
    g.chain(
      g.port(s52, 'press'),
      g.say('xy-s5-2-press-say', [
        [E.wukong, zh ? '师父还在火里等着。公主，快叫你家大王把扇子拿来！' : 'My master waits in the heat. Princess, tell your king to fetch the fan!'],
        [E.yumian, zh ? '大王，听听！他连你一句话也不肯答。' : 'You hear that, my lord? He won’t even answer you.'],
      ]),
      anger,
    )
    g.chain(g.port(s52, 'anger'), anger, duel)

    // s5-3 (v1.3 exact order): neutral -> stop -> dialogue -> delay 3s -> hide -> teleport & heal -> grant bull-away -> s5-4
    const cease = g.acts('xy-s5-3-cease', [
      bullFeud(false),
      { type: 'issue-command', entityId: E.bullKing, command: { type: 'stop' } },
    ])
    g.link(g.port(s53, 'invitation'), cease[0])
    const banquet = g.say('xy-s5-3-say', [
      [E.bullKing, zh ? '且住！碧波潭老龙设宴相请，老牛先赴宴去，改日再与你分高下！' : 'Hold! The Dragon Lord of Bibo Pond awaits me at a banquet—we finish this later!'],
    ])
    const departDelay = g.delay('xy-s5-3-delay', 3)
    const depart = () => g.acts('xy-s5-3-depart', [
      hide({ kind: 'entity', id: E.bullKing }),
      teleportPoint(E.bullKing, 20, -14),
      healthRatio(E.bullKing, 1.0),
      grantTangClue('xy-clue-bull-away', '牛魔王已离洞赴碧波潭之宴，此时可化身牛王去芭蕉洞智取真扇。', 'The Bull King left for Bibo Pond, leaving an opening to visit Banana-Leaf Cave in disguise.', ['牛魔王', '碧波潭']),
    ])
    if (edition === 'expanded') {
      g.chain(g.port(s53, 'banquet'), cease, banquet)
      // Only escorts who followed the duel through the narrow lantern gate
      // need to clear the fork. Walk on toward the shrine so Tang cannot
      // stop in the narrow north-south lane Wukong uses to exit the cave.
      const atGate = g.check('xy-s5-3-at-gate', {
        inside: [{ type: 'in-area', entityId: E.tang, areaId: 'xy-area-moyun' }],
      })
      g.link(banquet, atGate)
      g.chain(
        g.port(atGate, 'inside'),
        g.act('xy-s5-3-clear-gate', {
          type: 'issue-command', entityId: E.tang,
          command: { type: 'move', target: { kind: 'waypoint', id: 'point:16,0.4,0' } },
        }),
        departDelay,
      )
      g.link(g.port(atGate, 'else'), departDelay)
      g.chain(departDelay, depart(), s54)
    } else {
      g.chain(g.port(s53, 'banquet'), cease, banquet, departDelay, depart(), s54)
    }

    // Nameplates, roster, and interaction cards use the live entity
    // identity. Swap it while still hidden, without changing the quest ID
    // or dubbing the second actor with another hard-coded cast name.
    const identityFor = (id: string) => {
      const { name, description } = cast.find(entity => entity.id === id)!
      return { name, description }
    }
    g.chain(
      g.port(s54, 'ambush'),
      ...(shrineEscortPost ? [g.act('xy-s5-4-rejoin-master', {
        type: 'join-party', entityId: E.tang, leaderId: E.wukong, partyName, status: 'active',
      })] : []),
      g.acts('xy-s5-4-disguise', [
        teleportEntity(E.bullKing, E.wukong),
        {
          type: 'set-definition', entityId: E.bullKing, definitionId: 'rake-warrior',
          healthMode: 'keep-ratio', identity: identityFor(E.bajie),
        },
        setFaction(E.bullKing, 'neutral'),
        show({ kind: 'entity', id: E.bullKing }),
      ]),
      g.say('xy-s5-4-say', [
        [E.bullKing, zh ? '师兄辛苦了！这芭蕉扇沉得很，递给俺老猪替你扛着吧！' : 'Hard work, Senior Brother! That fan looks heavy—hand it over and let me carry it!', { listenerId: E.wukong }],
      ]),
    )
    // Returning to the shrine doesn't imply Bajie came with the others.
    // The real Bajie can interrupt only while he's nearby and able to speak.
    const witness = g.check('xy-s5-4-witness', {
      bajie: [
        { type: 'near-entity', entityId: E.bajie, targetId: E.wukong, maxDistanceStuds: 8 },
        { type: 'entity-downed', entityId: E.bajie, downed: false },
      ],
    }, { title: zh ? '谁看破了假八戒' : 'Who sees through the disguise?' })
    const unmask = g.act('xy-s5-4-reveal-1', {
      type: 'set-definition', entityId: E.bullKing, definitionId: 'bull-demon-king',
      healthMode: 'full', identity: identityFor(E.bullKing),
    })
    const taken = g.say('xy-s5-4-taken', [
      [E.bullKing, zh ? '哈哈，真扇到手！泼猴还敢耍老牛，今日定不饶你！' : 'Ha! The true fan is back in my grasp! Now face my wrath!', { listenerId: E.wukong }],
    ])
    g.link('xy-s5-4-say', witness)
    g.chain(
      g.port(witness, 'bajie'),
      g.say('xy-s5-4-warn-bajie', [
        [E.bajie, zh ? '哎呀不好！我在这儿呢，那是牛魔王变的假八戒！' : 'Wait—I am right here! That is the Bull King in disguise!', { listenerId: E.wukong }],
      ]),
      unmask,
    )
    g.chain(
      g.port(witness, 'else'),
      g.say('xy-s5-4-warn-wukong', [
        [E.wukong, zh ? '八戒向来嫌行李沉，哪会主动帮俺扛扇子？坏了，是牛魔王！' : 'Bajie always grumbles about his own load. Why offer to carry mine? The Bull King!', { listenerId: E.bullKing }],
      ]),
      unmask,
    )
    g.chain(
      unmask,
      taken,
      g.act('xy-s5-4-revoke', revokeTangClue('xy-clue-true-fan')),
      g.delay('xy-s5-4-reveal-delay', 3),
      ...(shrineEscortPost ? [g.act('xy-s5-4-restore-household', setFaction(E.bullKing, MOYUN_FACTION))] : []),
      g.act('xy-s5-4-reveal-2', bullFeud(true)),
      g.act('xy-s5-4-reveal-3', {
        type: 'issue-command', entityId: E.bullKing, command: { type: 'attack', target: { kind: 'entity', id: E.wukong } },
      }),
      s55,
    )

    // s5-5 -> Bull King subdued -> Iron Fan surrenders true fan & Banana Gate opens -> check redeemed vs heavenly troops
    const s55Check = g.check('xy-s5-5-check', {
      redeemed: {
        label: zh ? '夫妻释怀皈依' : 'Bull King & Iron Fan yield willingly',
        value: [hasClue(E.tang, 'xy-clue-red-boy-peace')],
      },
    }, { title: zh ? '降伏结局判定' : 'Bull King Outcome' })

    g.chain(
      g.port(s55, 'subdue'),
      g.acts('xy-s5-5-stop', [
        bullFeud(false),
        { type: 'issue-command', entityId: E.bullKing, command: { type: 'stop' } },
        teleportEntity(E.ironFan, E.bullKing, { animation: mistCut(1.6) }),
        grantTangClue('xy-clue-true-fan', '罗刹女献出真芭蕉扇，火焰山山口已可一扇熄灭。', 'Princess Iron Fan surrendered the true Banana Fan.', ['真芭蕉扇']),
        hide({ kind: 'structure', id: 'struct-banana-gate' }),
      ]),
      s55Check,
    )

    g.chain(
      g.port(s55Check, 'redeemed'),
      g.say('xy-s5-5-redeemed-say', [
        [E.bullKing, zh ? '罢了罢了，贤弟神通不减当年，又带来了红孩儿平安的信儿。夫人，把真扇借与他过山吧！' : 'Enough—your skill is unmatched, and you brought glad tidings of Red Boy. Wife, give him the true fan!'],
        [E.ironFan, zh ? '大圣拿去便是，愿早日熄了火焰山，护长老平安西行。' : 'Take it, Great Sage—quench Flaming Mountain and see your Master safely west.'],
      ]),
      g.outcome('xy-s5-5-redeemed-end', 'xy-bull-redeemed', { lock: true }),
    )

    g.chain(
      g.port(s55Check, 'else'),
      g.acts('xy-s5-5-heaven-in', [
        teleportEntity(E.nezha, E.bullKing),
        teleportEntity(E.liJing, E.bullKing),
        show({ kind: 'entity', id: E.nezha }),
        show({ kind: 'entity', id: E.liJing }),
      ]),
      g.say('xy-s5-5-subdued-say', [
        [E.liJing, zh ? '牛魔王休得猖狂！天兵天将已至，速速束手就擒！' : 'Bull Demon King, cease your defiance! Heaven’s host commands your surrender!'],
        [E.nezha, zh ? '大圣，这老牛已被降伏，快持真扇去熄灭火焰山！' : 'Great Sage, the Bull King is subdued—take the true fan to Flaming Mountain!'],
      ]),
      g.delay('xy-s5-5-heaven-delay', 8),
      g.acts('xy-s5-5-heaven-out', [
        hide({ kind: 'entity', id: E.nezha }),
        hide({ kind: 'entity', id: E.liJing }),
      ]),
      g.outcome('xy-s5-5-subdued-end', 'xy-bull-subdued', { lock: true }),
    )

    return g.build()
  }

  const allCast = Object.values(E)

  return [
    {
      id: 'xy-main-journey',
      assetId: 'scenario-journey-west-flaming-mountain',
      title: zh ? '白虎岭至火焰山' : 'White Bone Ridge to Flaming Mountain',
      description: zh
        ? '主线剧情：从白虎岭下古寺出发，经历三打白骨精的信任考验，再西进火焰山三借芭蕉扇、扇灭八百里烈焰。'
        : 'Main quest: depart the ancient temple through Three Strikes at the Bone Demon, then borrow the Banana Fan thrice to quench Flaming Mountain.',
      enabled: true,
      priority: 100,
      campaignId: JOURNEY_WEST_CAMPAIGN_ID,
      castEntityIds: allCast,
      areas: buildJourneyWestAreas(locale, edition),
      processedEventIds: [],
      claimedEventIds: [],
      authoringVersion: 9,
      graph: buildMainGraph(),
    },
    {
      id: 'xy-side-guard',
      assetId: 'scenario-journey-west-flaming-mountain',
      title: zh ? '伽蓝护法' : 'Hidden Guardians',
      description: zh
        ? '护法支线：六丁六甲与护教伽蓝在暗中护持唐三藏最多三次；第四次倒地将导致取经中断。'
        : 'Guardian storyline: celestial protectors revive Tang Sanzang up to three times; a fourth fall halts the pilgrimage.',
      enabled: true,
      priority: 95,
      campaignId: JOURNEY_WEST_CAMPAIGN_ID,
      castEntityIds: [E.tang],
      processedEventIds: [],
      claimedEventIds: [],
      authoringVersion: 9,
      graph: buildGuardGraph(),
    },
    {
      id: 'xy-side-bowl-cave',
      assetId: 'scenario-journey-west-flaming-mountain',
      title: zh ? '波月洞·黄袍怪' : 'Moon-Wave Cave · Yellow Robe',
      description: zh
        ? '悟空被逐后的危机支线：唐僧在黑松林遭黄袍怪擒入波月洞，八戒、沙僧与小白龙奋力营救。'
        : 'Crisis storyline after Wukong’s banishment: Yellow Robe captures Master in Black Pine Forest and drags him to Moon-Wave Cave.',
      enabled: true,
      priority: 80,
      mutexGroup: 'xy-bajie-horse',
      campaignId: JOURNEY_WEST_CAMPAIGN_ID,
      castEntityIds: [E.tang, E.bajie, E.wujing, E.whiteHorse, E.wukong, E.yellowRobe, E.bowlImp1, E.bowlImp2],
      processedEventIds: [],
      claimedEventIds: [],
      authoringVersion: 9,
      graph: buildBowlCaveGraph(),
    },
    {
      id: 'xy-side-monkey-return',
      assetId: 'scenario-journey-west-flaming-mountain',
      title: zh ? '义激美猴王' : 'Recalling the Monkey King',
      description: zh
        ? '猪八戒听从白龙马相劝，腾云赴花果山水帘洞义激孙悟空出山救师，最终师徒和好如初。'
        : 'Bajie flies to Flower-Fruit Mountain to rouse Sun Wukong back into battle and heal the rift with Master.',
      enabled: true,
      priority: 70,
      mutexGroup: 'xy-bajie-horse',
      campaignId: JOURNEY_WEST_CAMPAIGN_ID,
      castEntityIds: [E.bajie, E.whiteHorse, E.wukong, E.tang, E.wujing],
      processedEventIds: [],
      claimedEventIds: [],
      authoringVersion: 9,
      graph: buildMonkeyReturnGraph(),
    },
    {
      id: 'xy-side-xumi',
      assetId: 'scenario-journey-west-flaming-mountain',
      title: zh ? '小须弥山·定风丹' : 'Little Mount Meru · Wind-Fixing Pearl',
      description: zh
        ? '一借被芭蕉扇吹至小须弥山后，拜见灵吉菩萨求取定风丹并重返芭蕉洞。'
        : 'After being blown to Little Mount Meru, receive the Wind-Fixing Pearl from Lingji Bodhisattva and return to Banana-Leaf Cave.',
      enabled: true,
      priority: 75,
      campaignId: JOURNEY_WEST_CAMPAIGN_ID,
      castEntityIds: [E.wukong, E.lingji, E.tang],
      processedEventIds: [],
      claimedEventIds: [],
      authoringVersion: 9,
      graph: buildXumiGraph(),
    },
    {
      id: 'xy-side-bull-king',
      assetId: 'scenario-journey-west-flaming-mountain',
      title: zh ? '积雷山·牛魔王' : 'Cloud-Touching Cave · Bull Demon King',
      description: zh
        ? '假扇失效后北访摩云洞牛魔王，历经赴宴、化八戒夺扇与最终降伏，决定是否与牛王夫妇释怀皈依。'
        : 'After the fake fan fails, confront the Bull Demon King through banquet, disguise ambush, and final reckoning.',
      enabled: true,
      priority: 85,
      campaignId: JOURNEY_WEST_CAMPAIGN_ID,
      castEntityIds: [E.wukong, E.tang, E.bajie, E.bullKing, E.yumian, E.ironFan, E.nezha, E.liJing],
      processedEventIds: [],
      claimedEventIds: [],
      authoringVersion: 9,
      graph: buildBullKingGraph(),
    },
  ]
}

const groundEntitiesOnFloorPlates = (entities: WorldEntity[], bricks: PlacedBrick[]): WorldEntity[] => {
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

export const createJourneyWestScenario = (
  locale: Locale = 'zh-CN', edition: JourneyWestEdition = 'expanded', moyun: JourneyWestEdition = edition,
  options: { rainCourt?: boolean; stageRidgeIntroductions?: boolean; shrineEscortPost?: boolean } = {},
): WorldScenarioAsset => {
  const zh = locale === 'zh-CN'
  const plan = buildJourneyWestMapPlan(locale, edition, moyun, options.rainCourt)
  if (edition === 'expanded' && options.rainCourt) mountCuiyunRainCourt(plan, zh)
  const entities = groundEntitiesOnFloorPlates(buildJourneyWestCast(locale), plan.bricks)
  const E = JOURNEY_WEST_ENTITY_IDS
  // Keep his landing spot available for Bajie's visit. This only suppresses
  // idle wandering, never explicit commands, scripted movement or combat.
  entities.find(entity => entity.id === E.wukong)!.autonomy.holdPositionWhenIdle = true
  if (options.shrineEscortPost) for (const entity of entities) {
    if (entity.id === E.bullKing || entity.id === E.yumian) entity.factionId = MOYUN_FACTION
  }
  const [mainScenario, ...additionalScenarios] = buildJourneyWestStorylines(locale, edition, entities, options.stageRidgeIntroductions, options.shrineEscortPost)

  const world: WorldState = {
    ...createEmptyWorldState(plan.id),
    paused: true,
    randomSeed: 59610,
    ...(options.shrineEscortPost ? { factions: [{ id: MOYUN_FACTION, name: zh ? '积雷山摩云洞' : 'Cloud-Touching Cave', color: '#b7791f' }], factionRelations: [{ a: 'blue', b: MOYUN_FACTION, relation: 'neutral' as const }] } : {}),
    entities,
    hiddenTargets: [
      ...(edition === 'expanded' ? [JOURNEY_WEST_CELL_DOOR] : []),
      { kind: 'entity', id: E.maiden },
      { kind: 'entity', id: E.oldwoman },
      { kind: 'entity', id: E.boneDemon },
      { kind: 'entity', id: E.baihuSpirit },
      { kind: 'entity', id: E.yellowRobe },
      { kind: 'entity', id: E.bowlImp1 },
      { kind: 'entity', id: E.bowlImp2 },
      { kind: 'entity', id: E.bullKing },
      { kind: 'entity', id: E.nezha },
      { kind: 'entity', id: E.liJing },
    ],
    narrative: {
      processedEventIds: [],
      memoriesByEntityId: {},
      cluesByEntityId: {},
      directorTurns: [],
      relationshipsByEntityId: {
        [E.tang]: {
          [E.wukong]: makeRelationship(E.wukong, { trust: 60, affinity: 40 }),
        },
        [E.wukong]: {
          [E.tang]: makeRelationship(E.tang, { affinity: 50, trust: 50 }),
        },
        [E.bullKing]: {
          [E.wukong]: makeRelationship(E.wukong, { affinity: -40, hostility: 60 }),
        },
      },
      stories: [{
        id: 'xy-opening-chapter',
        title: zh ? '第 1 回 · 白虎岭下整装西行' : 'Chapter 1 · Setting Out Below White Bone Ridge',
        body: zh
          ? '唐三藏师徒五人在白虎岭下古寺歇脚整装。南去白虎岭妖雾暗伏，西边八百里火焰山更炽热难越。让孙悟空先与师父交谈，开启西行征程。'
          : 'Tang Sanzang and his companions gather at the ancient temple below White Bone Ridge. Demon mist lurks to the south, and eight hundred li of Flaming Mountain burn to the west. Speak with Master as Sun Wukong to begin.',
        createdAtSeconds: 0,
        eventIds: [],
        characterIds: [E.wukong, E.tang, E.bajie, E.wujing, E.whiteHorse],
        chapterNumber: 1,
        source: 'local',
      }],
    },
  }

  return {
    id: 'scenario-journey-west-flaming-mountain',
    title: zh ? '西游记：三打白骨精 · 三借芭蕉扇' : 'Journey to the West: Three Strikes & Three Borrows',
    category: zh ? '剧情场景' : 'Story Scene',
    description: edition === 'expanded'
      ? (zh
          ? '出古寺南门直抵白虎岭，或从东门逛莲池，沿桃林溪畔探访照月井。19 处地标与机关、20 名角色、6 条剧情线与 4 个结局。'
          : 'Take the south door to White Bone Ridge or explore the lotus pools and follow the orchard brook to the Moonwell. 19 landmarks and gates, 20 characters, 6 storylines and 4 endings.')
      : (zh
          ? '大型史诗剧情场景：含 13 处乐高地标与机关、20 名具名角色、6 条战役联动节点图剧情线与 4 个战役结局，完整演绎三打白骨精、波月洞救师、义激美猴王与三借芭蕉扇。'
          : 'Flagship epic story world with 13 LEGO landmarks and gates, 20 named characters, 6 linked node-graph storylines, and 4 campaign endings spanning White Bone Ridge and Flaming Mountain.'),
    plan,
    world,
    scenario: mainScenario,
    additionalScenarios,
  }
}
