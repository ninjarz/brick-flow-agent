import { afterSeconds, enters, hasClue, passedAtLeast, scenarioGraph } from '../lib/worldScenarioGraphBuilder'
import type { Locale } from '../types/locale'
import type { WorldScenarioArea, WorldScenarioCondition, WorldScenarioConditionGroup, WorldScenarioRuntime } from '../types/world'
import { LONG_ROAD_ID, type LongRoadDistrict } from './journeyWestLongRoad'
import { JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'

/** Optional post-fire relay. The split is about what Wukong can verify,
 * not about a door or lock on a physical route. These positions come
 * directly from the walked district routes, including both valley turns. */
export function buildJourneyWestHighPassStory(
  locale: Locale,
  mounted: Pick<LongRoadDistrict, 'anchors' | 'routes'>,
): WorldScenarioRuntime {
  const t = (zh: string, en: string) => locale === 'zh-CN' ? zh : en
  const points = new Map([...mounted.routes.flat(), ...mounted.anchors].map(p => [p.id, p] as const))
  function at(key: string) {
    const point = points.get('xy-pass-' + key)
    if (point?.y === undefined) throw new Error('Missing High Pass landing: ' + key)
    return { ...point, y: point.y }
  }
  function area(key: string, zh: string, en: string): WorldScenarioArea {
    const { x, y, z } = at(key)
    return {
      id: 'xy-pass-story-' + key, name: t(zh, en), waypointY: y,
      shape: { kind: 'box', minX: x - 1, maxX: x + 1, minZ: z - 1, maxZ: z + 1, minY: y - .16, maxY: y + .16 },
    }
  }
  const entrance = at('entry')
  const ending = at('exit')
  const district: WorldScenarioArea = {
    id: 'xy-pass-story-district', name: t('高岭驿道', 'High Pass Relay'),
    shape: { kind: 'box', minX: ending.x - 1, maxX: entrance.x, minZ: entrance.z - 48, maxZ: entrance.z + 48 },
  }
  const fork = area('east-fork', '高低路牌', 'High and low fork')
  const saddle = area('saddle', '卧风垭口', 'Wind saddle')
  const beacon = area('beacon', '风讯灯', 'Weather beacon')
  const crest = area('crest', '望崖石', 'Crag overlook')
  const gorge = area('east-gorge', '东峡口', 'East gorge')
  const bridge = area('lower-bridge', '一线峡桥', 'Gorge bridge')
  const lowerWest = area('west-gorge', '西峡口', 'West gorge')
  const west = area('west-fork', '西坡合路', 'West junction')
  const exit = area('exit', '云门西路', 'West cloud road')

  const guards: WorldScenarioCondition[] = [
    hasClue(E.tang, 'xy-clue-true-fan'),
    passedAtLeast('xy-main-journey', 'xy-m12-hide-fire', 1),
    { type: 'visibility', visible: false, target: { kind: 'structure', id: 'struct-fire-wall' } },
  ]
  const inside: WorldScenarioCondition = { type: 'in-area', entityId: E.wukong, areaId: district.id }
  const visit = (place: WorldScenarioArea) => {
    const here: WorldScenarioCondition = { type: 'in-area', entityId: E.wukong, areaId: place.id }
    const ready: WorldScenarioConditionGroup = { mode: 'all', conditions: [...guards, here] }
    return enters(E.wukong, place.id, {
      conditions: { mode: 'all', conditions: guards },
      readyWhen: ready,
      cancelWhen: { ...ready, negate: true },
    })
  }

  const g = scenarioGraph()
  const wait = (id: string, zh: string, en: string, place: WorldScenarioArea) =>
    g.wait('pass-' + id, { walk: { label: t(zh, en), value: visit(place) } })
  const did = (id: string) => g.port(id, 'walk')
  const note = (id: string, zh: string, en: string, bodyZh: string, bodyEn: string) =>
    g.act('pass-' + id, { type: 'add-story', title: t(zh, en), body: t(bodyZh, bodyEn), characterIds: [E.wukong] })
  const windClue = 'xy-clue-high-pass-wind'
  const waterClue = 'xy-clue-high-pass-water'
  const relayClue = 'xy-clue-high-pass-relay'
  const record = (id: string, clueId: string, zh: string, en: string) =>
    g.act('pass-' + id, {
      type: 'grant-clue', entityId: E.wukong,
      clue: { id: clueId, kind: 'fact', confidence: 1, tags: ['xy-pass'], text: t(zh, en) },
    })

  // Arm locally, using an untimed condition wait. A lone in-area condition
  // on a click-to-walk prompt would send the player to the district centre
  // at ground level instead of to the paved trailhead.
  const arm = g.wait('pass-enter-district', {
    enter: { ...afterSeconds(0), readyWhen: { mode: 'all', conditions: [...guards, inside] } },
  })
  const meet = wait('meet', '支线 · 看岔路木牌', 'Optional · Read the fork sign', fork)
  const context = g.check('pass-recognise-stone', { known: [hasClue(E.wukong, 'xy-clue-stone-weights')] })
  const forkChoice = g.wait('pass-choice', {
    ridge: { label: t('走高路，登垭口看风灯', 'High road · Climb the saddle to the wind lantern'), value: visit(saddle) },
    gorge: { label: t('走低路，先到东峡口', 'Low road · Walk to the east gorge'), value: visit(gorge) },
  }, { title: t('验哪一条路？', 'Which road will you check?') })
  g.chain(g.start('pass-start'), arm)
  g.chain(g.port(arm, 'enter'), meet)
  g.chain(did(meet), context)
  g.chain(g.port(context, 'known'), note(
    'notice-stone', '高岭驿道 · 路牌半湿', 'High Pass Relay · The damp sign',
    '木牌背面有石桥义仓的印，和过桥的车板上一样。送粮的挑夫想知道：高处风转没转，或低处水退没退。两件里，劳驾验一件就好。',
    'The sign bears the Stone Bridge storehouse seal, just like the cart board. The porters ask you to verify one thing: whether the wind has shifted above, or the water has fallen below.',
  ), forkChoice)
  g.chain(g.port(context, 'else'), note(
    'notice', '高岭驿道 · 路牌半湿', 'High Pass Relay · The damp sign',
    '雨停了，两条路都能走，送粮的挑夫却不敢赌。木牌写着：验高处的风灯，或读低处的水痕，把亲眼见的事留在西口。',
    'The rain has passed, but the relief porters cannot gamble on the road. The sign asks you to read either the wind lantern above or the water marks below, then leave your own observation at the west exit.',
  ), forkChoice)

  const wind = wait('read-wind', '沿脊往北读风灯', 'Follow the ridge north to read the lantern', beacon)
  const back = wait('saddle-return', '从风灯回到垭口', 'Return from the lantern to the saddle', saddle)
  const rim = wait('rim', '沿脊到望崖石', 'Follow the ridge to the overlook', crest)
  const downhill = wait('high-down', '下石阶，到西坡合路', 'Descend the stone steps to the junction', west)
  g.chain(g.port(forkChoice, 'ridge'), wind)
  g.chain(did(wind), record(
    'wind-record', windClue,
    '风灯的穗子伏向东边。垭口的横风已经缓了，浪头还在崖下拍石。',
    'The lantern tassel lies toward the east. The crosswind has let up at the saddle, but water still beats against rocks below.',
  ), back)
  g.chain(did(back), rim)
  g.chain(did(rim), downhill)

  const gauge = wait('read-water', '上峡桥看墩上的水痕', 'Step onto the bridge to read the flood marks', bridge)
  const across = wait('lower-cross', '过窄桥，走到西峡口', 'Cross the narrow bridge to the west gorge', lowerWest)
  const uphill = wait('low-return', '沿西峡道回合路处', 'Follow the west gorge to the junction', west)
  g.chain(g.port(forkChoice, 'gorge'), gauge)
  g.chain(did(gauge), record(
    'water-record', waterClue,
    '桥墩最深的水痕已经露出，三道桥孔都在过水。沿谷走的人不必翻去风口。',
    'The deepest flood mark is exposed and water flows through all three openings. Travellers in the gorge need not climb into the wind.',
  ), across)
  g.chain(did(across), uphill)

  const board = wait('deliver', '到云门西路留一张实况', 'Leave your observation at the west post road', exit)
  const remembered = g.check('pass-read-evidence', { ridge: [hasClue(E.wukong, windClue)] })
  g.link(did(downhill), board)
  g.link(did(uphill), board)
  g.chain(did(board), remembered)
  g.chain(g.port(remembered, 'ridge'), note(
    'wind-journal', '高岭驿道 · 高路风缓', 'High Pass Relay · The wind has eased',
    '悟空在西口的路牌上只写了亲眼所见：“高路风缓，低路未查。”再向西，落日前去看看云门外的路。',
    'Wukong writes only what he saw: “High road: the wind has eased. Low road: not checked.” Beyond the pass, there is still time to see what lies west before sunset.',
  ), record('ridge-slip', relayClue, '西口路引：高路风缓，待日落前继续西行。', 'West road slip: The wind has eased on the high road. Continue west before sunset.'),
  g.outcome('pass-ridge-done', 'xy-high-pass-ridge-checked', { lock: true }))
  g.chain(g.port(remembered, 'else'), note(
    'water-journal', '高岭驿道 · 低路水退', 'High Pass Relay · The water has fallen',
    '悟空在西口的路牌上只写了亲眼所见：“水退，峡桥可走，高路未查。”再向西，落日前去看看云门外的路。',
    'Wukong writes only what he saw: “Water falling; gorge bridge clear. High road: not checked.” Beyond the pass, there is still time to see what lies west before sunset.',
  ), record('gorge-slip', relayClue, '西口路引：低路水退，待日落前继续西行。', 'West road slip: The water has fallen in the gorge. Continue west before sunset.'),
  g.outcome('pass-gorge-done', 'xy-high-pass-gorge-checked', { lock: true }))

  return {
    id: 'xy-side-high-pass', assetId: LONG_ROAD_ID, enabled: true, priority: 16,
    title: t('高岭驿道 · 给送粮人探一程', 'High Pass Relay · A road for the porters'),
    description: t('火后再上路。在高岭任选一条路，核对风势或水痕，把实情留在西口。',
      'Once the fire pass is open, take one of the two High Pass routes, read the wind or the flood marks, and leave a note at the west exit.'),
    castEntityIds: [E.wukong], areas: [district, fork, saddle, beacon, crest, gorge, bridge, lowerWest, west, exit],
    graph: g.build(), processedEventIds: [],
  }
}
