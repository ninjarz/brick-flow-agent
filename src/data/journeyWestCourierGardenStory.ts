import type { SceneCheckpoint } from '../lib/sceneArchitectureRoutes'
import { enters, hasClue, scenarioGraph, story } from '../lib/worldScenarioGraphBuilder'
import type { Locale } from '../types/locale'
import type { WorldScenarioArea, WorldScenarioConditionGroup, WorldScenarioRuntime } from '../types/world'
import { LONG_ROAD_ID } from './journeyWestLongRoad'
import { JOURNEY_WEST_CAMPAIGN_ID, JOURNEY_WEST_ENTITY_IDS as E } from './worldScenarioJourneyWest'

/** Both errands end on real floors. The audience checkpoint precedes the
 * raised stage so the navigation query tackles the four risers locally. */
export function buildJourneyWestCourierGardenStory(
  locale: Locale, anchors: readonly SceneCheckpoint[],
): WorldScenarioRuntime {
  const t = (zh: string, en: string) => locale === 'zh-CN' ? zh : en
  const at = (key: string) => {
    const point = anchors.find(item => item.id === 'xy-courier-' + key)
    if (point?.y === undefined) throw new Error('Missing Courier Garden landing: ' + key)
    return { ...point, y: point.y }
  }
  const entry = at('entry'), exit = at('exit')
  const district: WorldScenarioArea = {
    id: 'xy-courier-story-district', name: t('东行驿园', 'Courier Garden'),
    shape: { kind: 'box', minX: entry.x + .5, maxX: exit.x, minZ: entry.z - 37, maxZ: entry.z + 37 },
  }
  const site = (key: string, cn: string, en: string): WorldScenarioArea => {
    const { x, y, z } = at(key)
    return {
      id: 'xy-courier-story-' + key, name: t(cn, en), waypointY: y,
      shape: { kind: 'box', minX: x - 1.1, maxX: x + 1.1, minZ: z - 1.1, maxZ: z + 1.1, minY: y - .16, maxY: y + .16 },
    }
  }
  const sign = site('guest-turn', '客馆路牌', 'Guesthouse sign')
  const stock = site('stockyard', '果园扎货场', 'Orchard packing court')
  const guest = site('guest', '客馆荫席', 'Shaded guesthouse')
  const seats = site('audience', '听书席', 'Storytellers’ benches')
  const stage = site('stage', '说书台', 'Narrators’ Stage')
  const visit = (area: WorldScenarioArea) => {
    const here: WorldScenarioConditionGroup = {
      mode: 'all', conditions: [{ type: 'in-area', entityId: E.wukong, areaId: area.id }],
    }
    return enters(E.wukong, area.id, {
      conditions: { mode: 'any', conditions: [{ type: 'in-area', entityId: E.wukong, areaId: district.id }] },
      readyWhen: here, cancelWhen: { ...here, negate: true },
    })
  }
  const g = scenarioGraph()
  const notice = g.wait('courier-notice', {
    walk: { label: t('支线 · 看客馆路牌', 'Optional · Read the guesthouse sign'), value: visit(sign) },
  })
  const context = g.check('courier-reads-eastern-slip', {
    known: { mode: 'any', conditions: [hasClue(E.wukong, 'xy-clue-script-archive'), hasClue(E.wukong, 'xy-clue-script-print')] },
  })
  const choice = g.wait('courier-choice', {
    deliver: { label: t('到扎货场取送山帖', 'Collect the delivery pouch in the packing court'), value: visit(stock) },
    tea: { label: t('到听书席等茶', 'Wait for tea at the benches'), value: visit(seats) },
  })
  const shaded = g.wait('courier-shaded-delivery', {
    walk: { label: t('把送山帖送到荫席', 'Deliver the pouch to the shaded guesthouse'), value: visit(guest) },
  })
  const climb = g.wait('courier-stage-stairs', {
    walk: { label: t('循台阶上台喝茶', 'Take the steps to tea on the stage'), value: visit(stage) },
  })
  g.chain(g.start('courier-start'), notice)
  g.link(g.port(notice, 'walk'), context)
  function remember(port: string, cn: string, en: string) {
    g.chain(g.port(context, port), g.act('courier-sign-' + port, story(t('东行驿园 · 送山帖', 'Courier Garden · Mountain dispatch'), t(cn, en))), choice)
  }
  remember('known', '路牌上盖的是抄经院的旧印。果园还有一封送山帖没交，茶台上也留着老驿卒口述的走山法。',
    'The sign bears the old scriptorium seal. An undelivered pouch waits in the orchard, and tea on the stage comes with an old courier’s trail advice.')
  remember('else', '“山讯两记：一藏封帖，一传茶席。”果园有急帖要送进客馆，想听口信就沿南道去听书席。',
    '“Mountain news, written and spoken.” The orchard has a pouch for the guesthouse; follow the south path to the benches for the spoken account.')
  g.chain(g.port(choice, 'deliver'), g.act('courier-collect', story(
    t('东行驿园 · 装货簿', 'Courier Garden · Packing list'),
    t('最上面的柳筐绑着一只干燥的油纸封套。签上写“送荫席”，里面另附一张给行脚僧的路条。',
      'An oiled-paper pouch is tied to the upper basket. Its label says “shaded tables”; a spare trail slip is tucked in for travellers.'),
  )), shaded)
  g.chain(g.port(choice, 'tea'), g.act('courier-tea-tray', story(
    t('东行驿园 · 头一道茶', 'Courier Garden · First tea'),
    t('茶盘搁在台阶顶上，从听书席中间走过去。壶下压着一折旧戏词，写的是这条山路。',
      'The tray is at the head of the steps. Under the kettle lies a page from an old play about this very road.'),
  )), climb)
  function finish(from: ReturnType<typeof g.port>, id: string, cn: string, en: string, note: string) {
    g.chain(from, g.act('courier-clue-' + id, {
      type: 'grant-clue', entityId: E.wukong,
      clue: { id: 'xy-clue-courier-' + id, text: note, kind: 'fact', confidence: 1, tags: ['xy-courier'] },
    }), g.act('courier-note-' + id, story(t(cn, en), note)),
    g.outcome('courier-end-' + id, 'xy-courier-' + id, { lock: true }))
  }
  finish(g.port(shaded, 'walk'), 'dispatch', '东行驿园 · 垭口风讯', 'Courier Garden · Saddle dispatch',
    t('送山帖压进荫席木匣，路条留给师徒：山驿先添水。垭口横风紧时别上裸脊，循下峡木板走，到了风讯台再看西坡。',
      'The dispatch goes in the shaded box. The spare slip says to fill water at the mountain relay, take the lower gorge boards in crosswinds, and check the west slope from the beacon.'))
  finish(g.port(climb, 'walk'), 'tea', '东行驿园 · 茶台口传', 'Courier Garden · The tea-table account',
    t('旧戏词里有句“松梢低，取峡底”。意思是风压松梢时走峡谷木板，不登垭口石阶；要等同行的人，就在背风的过崖亭等。',
      'A verse reads, “Pines bent low, take the gorge below.” In strong wind, use the timber walk instead of the saddle stairs; wait for companions in the sheltered cliff pavilion.'))
  return {
    id: 'xy-side-courier-garden', assetId: LONG_ROAD_ID, campaignId: JOURNEY_WEST_CAMPAIGN_ID,
    title: t('东行驿园 · 一帖一盏茶', 'Courier Garden · A dispatch and a cup of tea'),
    description: t('去果园取封帖送进荫席，或上说书台读前路的口传。', 'Deliver a sealed pouch from the orchard, or learn the road from a verse over tea on the stage.'),
    priority: 15, enabled: true, castEntityIds: [E.wukong], processedEventIds: [], claimedEventIds: [],
    areas: [district, sign, stock, guest, seats, stage], graph: g.build(),
  }
}
