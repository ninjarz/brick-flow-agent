/** A finite design vocabulary shared by the editor, the planning loop and MCP. */
export const semanticCatalog = [
  {
    id: 'pavilion', name: '凉亭', nameEn: 'Garden pavilion',
    description: '四柱敞亭，侧面设低栏，后有长凳，正面留空。',
    descriptionEn: 'Open pavilion with four posts, low side rails, a rear bench and a clear entrance.',
    aliases: ['亭子', '园亭', '凉亭子', 'gazebo', 'open pavilion'],
  },
  {
    id: 'gate', name: '山门', nameEn: 'Temple gate',
    description: '双翼低檐衬托中央高门，门道前后贯通。',
    descriptionEn: 'A tall central portal with lower tiled wings and a clear through-passage.',
    aliases: ['门楼', '牌楼', '寺门', '大门', 'gateway', 'gatehouse'],
  },
  {
    id: 'hall', name: '大殿', nameEn: 'Great hall',
    description: '正中开门，两侧有窗，内设案台。中、大型采用重檐。',
    descriptionEn: 'An enclosed hall with a central door, side windows and a rear table. Double eaves at standard and grand scales.',
    aliases: ['正殿', '主殿', '殿堂', '寺庙大殿', 'main hall', 'temple hall'],
  },
  {
    id: 'watchtower', name: '望楼', nameEn: 'Watchtower',
    description: '下层是可进入的岗房，挑出的上层设装饰性瞭望廊，无楼梯。',
    descriptionEn: 'Enterable guard room below an overhanging lookout gallery. The upper level is decorative, without stairs.',
    aliases: ['瞭望塔', '瞭望楼', '哨塔', '岗楼', 'watch tower', 'lookout tower', 'guard tower'],
  },
  {
    id: 'teahouse', name: '临水茶阁', nameEn: 'Waterside teahouse',
    description: '后设漏窗照壁借景，两侧低栏围合，檐下悬灯，正面通透可入。',
    descriptionEn: 'Open waterside veranda with a rear framed screen wall, low side rails, hanging lanterns and a clear front entry.',
    aliases: ['茶阁', '茶亭', '水阁', '茶榭', '水榭', 'tea pavilion', 'tea house', 'waterside pavilion'],
  },
  {
    id: 'courtyard', name: '照壁游廊', nameEn: 'Screen-wall cloister',
    description: '中轴借景漏窗照壁配双侧游廊高窗，前设挑檐挂灯，空间进深分明。',
    descriptionEn: 'Covered cloister framing a central screen-wall aperture with glazed side galleries and hanging eaves lanterns.',
    aliases: ['游廊', '照壁', '景墙', '回廊', '长廊', 'cloister', 'screen wall', 'corridor pavilion'],
  },
  {
    id: 'archbridge', name: '风雨廊桥', nameEn: 'Covered arch bridge',
    description: '双侧凭栏阶式起拱配桥头望柱与中段歇山桥亭，桥面通达可步行穿越。',
    descriptionEn: 'Stepped-parapet timber and stone bridge topped by a central tiled pavilion canopy and bridge-head lanterns.',
    aliases: ['拱桥', '廊桥', '风雨桥', '莲桥', '石桥', 'bridge', 'arch bridge', 'covered bridge'],
  },
  {
    id: 'pagoda', name: '飞檐宝塔', nameEn: 'Tiered pagoda',
    description: '三层逐级收分重檐宝塔，底层正中开门可入，顶立金色相轮塔刹。',
    descriptionEn: 'Three-tier tapering Chinese pagoda with an enterable ground sanctuary, stacked eaves and a gilded spire finial.',
    aliases: ['宝塔', '佛塔', '古塔', '木塔', '塔', 'pagoda', 'stupa', 'tiered tower'],
  },
  {
    id: 'rockery', name: '叠石假山', nameEn: 'Garden rockery',
    description: '太湖叠石峰峦夹抱清泉跌水，苔绿点缀其间，后依观泉轩檐。',
    descriptionEn: 'Stepped garden rockery crags framing a translucent spring waterfall, mossy ledges and a sheltered viewing eave.',
    aliases: ['假山', '叠石', '山水', '清泉', '瀑布假山', 'rockery', 'rock garden', 'waterfall garden'],
  },
] as const

export const semanticScales = ['compact', 'standard', 'grand'] as const
export const semanticPalettes = ['vermilion', 'jade', 'sandstone'] as const
export type SemanticIntent = typeof semanticCatalog[number]['id']
export type SemanticScale = typeof semanticScales[number]
export type SemanticPalette = typeof semanticPalettes[number]
export type SemanticSpec = { intent: string; scale?: SemanticScale; palette?: SemanticPalette }

const intentIds = semanticCatalog.map(entry => entry.id).join(', ')

export const semanticSpecSchema = {
  type: 'object',
  properties: {
    intent: {
      type: 'string', minLength: 1, maxLength: 64,
      description: `Use an exact catalog ID (${intentIds}) or a listed Chinese or English alias. No free-form prompt.`,
    },
    scale: { type: 'string', enum: semanticScales, default: 'standard' },
    palette: { type: 'string', enum: semanticPalettes, default: 'vermilion' },
  },
  required: ['intent'],
  additionalProperties: false,
} as const

const names = (entry: typeof semanticCatalog[number]) =>
  [entry.id, entry.name, entry.nameEn, ...entry.aliases].map(name => name.toLowerCase())

/** Discovery only. Even an unambiguous search result must be selected by ID or alias. */
export const searchArchitecture = (query = '') => {
  if (typeof query !== 'string' || [...query].length > 128) throw new Error('query must be a string of at most 128 characters.')
  const text = query.trim().toLowerCase()
  const words = ` ${text.replace(/[^a-z0-9]+/g, ' ')} `
  return semanticCatalog.filter(entry =>
    !text || names(entry).some(name => name.includes(text)
      || (/[a-z]/.test(name) ? words.includes(` ${name} `) : text.includes(name))))
}

function option<T extends string>(value: unknown, key: string, choices: readonly T[], fallback: T): T {
  if (value === undefined) return fallback
  if (typeof value === 'string' && choices.some(choice => choice === value)) return value as T
  throw new Error(`Invalid ${key}. Choose one of: ${choices.join(', ')}.`)
}

export const parseSemanticSpec = (input: unknown) => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Expected a semantic architecture object.')
  if (Object.keys(input).some(key => !Object.hasOwn(semanticSpecSchema.properties, key))) {
    throw new Error('Unknown field. Only intent, scale and palette are allowed.')
  }
  const { intent, scale, palette } = input as Record<string, unknown>
  const key = typeof intent === 'string' && intent.length <= 64 ? intent.trim().toLowerCase() : ''
  const entry = semanticCatalog.find(item => names(item).includes(key))
  if (!entry) throw new Error(`Unsupported intent. Choose an exact ID or alias: ${intentIds}.`)
  return {
    intent: entry.id,
    scale: option(scale, 'scale', semanticScales, semanticSpecSchema.properties.scale.default),
    palette: option(palette, 'palette', semanticPalettes, semanticSpecSchema.properties.palette.default),
  }
}
