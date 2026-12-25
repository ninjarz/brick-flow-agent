import type { SceneLandmark } from './sceneLandmarks'
import type { SceneTimeOfDay } from './sceneLighting'

export type CinematicTourStop = {
  landmarkId: string
  canonicalId: string
  name: string
  timeOfDay: SceneTimeOfDay
  captionZh: string
  captionEn: string
  dwellSeconds: number
}

const curatedLongRoadOrder: ReadonlyArray<{
  canonicalId: string
  timeOfDay: SceneTimeOfDay
  captionZh: string
  captionEn: string
}> = [
  {
    canonicalId: 'struct-xy-atlas-canal-bridge',
    timeOfDay: 'dawn',
    captionZh: '东线水乡晨雾初起，廊桥流水映微光',
    captionEn: 'Morning mist over the eastern canal bridge and calm waters',
  },
  {
    canonicalId: 'struct-xy-atlas-market-bell',
    timeOfDay: 'dawn',
    captionZh: '晨钟集市早烟袅袅，檐角铜钟唤醒长街',
    captionEn: 'Dawn bell and curling market chimney smoke along the avenue',
  },
  {
    canonicalId: 'struct-xy-lotus-court',
    timeOfDay: 'noon',
    captionZh: '晴昼莲池波光粼粼，游鱼戏影穿过十字莲桥',
    captionEn: 'Sunlit ripples and koi drifting beneath the cross-shaped lotus bridge',
  },
  {
    canonicalId: 'struct-ancient-temple',
    timeOfDay: 'noon',
    captionZh: '古寺红柱重檐端肃，绿草远山环抱禅院',
    captionEn: 'Crimson temple eaves framed by sunlit meadow and misty peaks',
  },
  {
    canonicalId: 'struct-huaguo-mountain',
    timeOfDay: 'noon',
    captionZh: '青峰层叠飞瀑悬垂，松石间云影流转',
    captionEn: 'Layered crags and drifting cloud shadows across Huaguo Mountain',
  },
  {
    canonicalId: 'struct-flaming-mountain-north',
    timeOfDay: 'dusk',
    captionZh: '斜阳染红火焰山口，暮云苍茫铺展西路',
    captionEn: 'Terracotta dusk glowing over Flaming Mountain Pass',
  },
  {
    canonicalId: 'struct-xy-atlas-sunset-stars',
    timeOfDay: 'dusk',
    captionZh: '落霞峡谷金辉满崖，石阶蜿蜒通向云驿',
    captionEn: 'Golden twilight spilling down the stone stairs of Sunset Gorge',
  },
  {
    canonicalId: 'struct-xy-atlas-lantern-bridge',
    timeOfDay: 'night',
    captionZh: '暮色四合华灯初上，灯桥暖影在水面摇曳',
    captionEn: 'Lantern light shimmering across the evening water at Lantern Bridge',
  },
  {
    canonicalId: 'struct-xy-atlas-terminus-overlook',
    timeOfDay: 'night',
    captionZh: '西行尽头万灯照夜，流萤轻舞守望长路',
    captionEn: 'Lanterns and fireflies illuminating the western terminus overlook',
  },
]

const fallbackSequence: readonly SceneTimeOfDay[] = ['dawn', 'noon', 'dusk', 'night']

/**
 * Builds an atmospheric cinematic tour itinerary from the active scenario's landmarks.
 * Curates iconic highlights with dawn -> noon -> dusk -> night progression on large maps,
 * while gracefully supporting any multi-landmark scene.
 */
export function buildCinematicTourStops(landmarks: readonly SceneLandmark[]): CinematicTourStop[] {
  if (landmarks.length === 0) return []
  const byCanonical = new Map(landmarks.map(item => [item.canonicalId, item]))
  const curated: CinematicTourStop[] = []
  for (const spec of curatedLongRoadOrder) {
    const match = byCanonical.get(spec.canonicalId)
    if (!match) continue
    curated.push({
      landmarkId: match.id,
      canonicalId: match.canonicalId,
      name: match.name,
      timeOfDay: spec.timeOfDay,
      captionZh: spec.captionZh,
      captionEn: spec.captionEn,
      dwellSeconds: 7.5,
    })
  }
  if (curated.length >= 3) return curated

  // Generic multi-landmark scene: sample up to 8 evenly spaced stops across dawn -> noon -> dusk -> night.
  const limit = Math.min(landmarks.length, 8)
  const step = landmarks.length / limit
  const stops: CinematicTourStop[] = []
  for (let i = 0; i < limit; i += 1) {
    const item = landmarks[Math.min(landmarks.length - 1, Math.floor(i * step))]
    const tod = fallbackSequence[Math.min(fallbackSequence.length - 1, Math.floor((i / Math.max(1, limit)) * fallbackSequence.length))]
    stops.push({
      landmarkId: item.id,
      canonicalId: item.canonicalId,
      name: item.name,
      timeOfDay: tod,
      captionZh: `巡游景致 · ${item.name}`,
      captionEn: `Scenic highlight · ${item.name}`,
      dwellSeconds: 7.5,
    })
  }
  return stops
}
