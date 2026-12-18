import type { Locale } from '../types/locale'
import { LEGACY_JOURNEY_WEST_ID, LONG_ROAD_ID } from './worldScenarioIds'

// The localized plan title (not the scenario card's title) is a legacy key.
// The existing full-catalog parity test validates these headers in both locales.
export const builtInScenarioHeaders = [
  ['scenario-border-tavern', '灰鸦边境酒馆', 'Gray Raven Frontier Tavern'],
  [LONG_ROAD_ID, '西游记：长路西行', 'Journey to the West: The Long Road'],
  ['scenario-arthur-holy-grail', '亚瑟王：卡美洛与圣杯之路', 'King Arthur: Camelot & the Grail Quest'],
  ['scenario-odyssey-nostos', '奥德赛：归乡群岛', 'The Odyssey: Aegean Archipelago'],
  ['scenario-harry-potter-philosophers-stone', '哈利·波特：霍格沃茨与魔法石', 'Harry Potter: Hogwarts & the Philosopher’s Stone'],
  ['scenario-siege-team-battle', '红蓝要塞团战 (5v5)', 'Red vs Blue Fortress Siege (5v5)'],
  ['scenario-castle-siege', '大型城堡攻防战 (200人)', 'Grand Castle Siege (200 Units)'],
] as const

export const canonicalBuiltInScenarioId = (assetId?: string | null) => {
  const id = assetId === LEGACY_JOURNEY_WEST_ID ? LONG_ROAD_ID : assetId
  return builtInScenarioHeaders.find(([key]) => key === id)?.[0]
}

// Keep the original catalog's order and its per-row OR, even for an
// inconsistent legacy record whose ID and title match two different rows.
export const findResettableScenarioId = (locale: Locale, planId: string, title: string, assetId?: string) =>
  canonicalBuiltInScenarioId(assetId) ?? builtInScenarioHeaders.find(row =>
    row[0] + '-plan' === planId || row[locale === 'zh-CN' ? 1 : 2] === title)?.[0]
