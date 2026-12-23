import type { WorldEntity } from '../types/world'

export type WorldSpeechLayoutInput = {
  id: string
  anchorX: number
  anchorY: number
  width: number
  height: number
}

export type WorldSpeechLayoutItem = {
  id: string
  offsetX: number
  offsetY: number
  tailOffsetX: number
  tailSide: 'top' | 'bottom'
  rect: { left: number; top: number; right: number; bottom: number }
}

type Viewport = { width: number; height: number }
type PreviousLayout = ReadonlyMap<string, Pick<WorldSpeechLayoutItem, 'offsetX' | 'offsetY' | 'tailSide'>>

const viewportMargin = 10
const bubbleGap = 9
const anchorGap = 15
const slotContinuityTolerance = 2
const slotReturnHysteresis = 24
const horizontalSlots = [0, -1, 1, -2, 2]

const clamp = (value: number, minimum: number, maximum: number) => Math.max(minimum, Math.min(maximum, value))

export type SpeechExclusion = WorldSpeechLayoutItem['rect'] & { dock?: boolean }

// A first-person speaker can be the camera itself, behind it, or too close
// for a readable head anchor. Cache a fixed, tailless HUD slot when panels
// change rather than measuring DOM or searching the viewport every frame.
export type StorySpeechSize = { width: number; height: number }

export function layoutFirstPersonSpeech(viewport: Viewport, hud: readonly SpeechExclusion[], measured?: StorySpeechSize) {
  const gap = 6
  const height = measured?.height ?? 44
  const maxWidth = Math.min(measured?.width ?? 280, viewport.width - 20)
  const bottom = viewport.height - height - gap
  if (maxWidth <= 0 || bottom < gap) return
  const preferred = clamp(viewport.height * .23, gap, bottom)
  const rows = [preferred, gap, bottom, ...hud.flatMap(rect => [rect.bottom + gap, rect.top - gap - height])]
  let best
  let bestScore = Infinity
  for (const top of rows) {
    if (top < gap || top > bottom) continue
    const row = hud.filter(rect => rect.top < top + height + gap && rect.bottom > top - gap)
      .sort((a, b) => a.left - b.left)
    let start = viewportMargin
    for (let i = 0; i <= row.length; i++) {
      const end = i === row.length ? viewport.width - viewportMargin : Math.min(viewport.width - viewportMargin, row[i].left - gap)
      const width = Math.min(maxWidth, end - start)
      if (width >= (measured ? measured.width : Math.min(100, maxWidth))) {
        const left = clamp((viewport.width - width) / 2, start, end - width)
        const score = Math.abs(top - preferred) + Math.abs(left + width / 2 - viewport.width / 2) * .35
          + (maxWidth - width) * 2
        if (score < bestScore) {
          best = { top, left, width, tail: 'none', pointer: 0 }
          bestScore = score
        }
      }
      if (i < row.length) start = Math.max(start, row[i].right + gap)
    }
  }
  return best
}

// Reserve the actual wrapped box over the actor; when
// the camera crops the space above a nameplate, point in from the nearer side
// instead of flipping a full-size card down over the speaker's face.
export function layoutStorySpeech(
  x: number, y: number, viewport: Viewport, blocked: readonly SpeechExclusion[], measured?: StorySpeechSize,
) {
  const gap = 12
  const height = measured?.height ?? 44
  const right = viewport.width - viewportMargin
  const width = Math.min(measured?.width ?? 256, right - viewportMargin)
  // In a 320/390px portrait viewport the last unobstructed strip can be
  // only 50–83px wide. Keep a short line there rather than losing the turn.
  const minimum = measured?.width ?? Math.max(48, Math.min(84, Math.floor(viewport.width * .17)))
  if (width < minimum || x < 0 || x > viewport.width || y < -height || y > viewport.height) return
  // Without follow, an overview can put the entire party behind the dock.
  // Keep the speaker's X and point down from the visible edge of that panel.
  const dock = blocked.find(rect => rect.dock && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom)
  if (dock) y = dock.top
  const left = clamp(x - width / 2, viewportMargin, right - width)
  let bottom = y - gap
  // Lift over nearby displaced labels, not a distant row of actors.
  for (let step = 0; step < 3 && bottom >= height + viewportMargin && bottom >= y - 104; step++) {
    let next = bottom
    for (const rect of blocked) {
      if (rect.left < left + width && rect.right > left && rect.bottom > bottom - height && rect.top < bottom + gap)
        next = Math.min(next, rect.top - gap)
    }
    if (next === bottom) {
      return { left, top: bottom - height, width, tail: 'bottom', pointer: clamp(x - left, 14, width - 14) }
    }
    bottom = next
  }

  // Look for a free run beside the cast, keeping the tail close to its speaker.
  const sideY = clamp(y, viewportMargin + height / 2, viewport.height - viewportMargin - height / 2)
  for (const offset of [0, 28, 56, -28, 84, -56]) {
    const top = sideY + offset - height / 2
    if (top < viewportMargin || top + height > viewport.height - viewportMargin) continue
    const row = blocked.filter(rect => rect.bottom > top - 3 && rect.top < top + height + 3)
    row.push({ left: x, right: x, top, bottom: top + height })
    row.sort((a, b) => a.left - b.left)
    let start = viewportMargin
    let best
    for (let i = 0; i <= row.length; i++) {
      const end = i === row.length ? right : Math.min(right, row[i].left - gap)
      const available = Math.min(width, end - start)
      if (available >= minimum && (start >= x || end <= x)) {
        const onLeft = end <= x
        const distance = onLeft ? x - end : start - x
        const score = distance + (width - available) * .45
        if (distance <= 240 && (!best || score < best.score)) {
          best = { score, left: onLeft ? end - available : start, top, width: available,
            tail: onLeft ? 'right' : 'left', pointer: clamp(y - top, 11, height - 11) }
        }
      }
      if (i < row.length) start = Math.max(start, row[i].right + gap)
    }
    if (best) return best
  }
}

const makeRect = (centerX: number, centerY: number, width: number, height: number) => ({
  left: centerX - width / 2,
  top: centerY - height / 2,
  right: centerX + width / 2,
  bottom: centerY + height / 2,
})

const overlapArea = (
  left: WorldSpeechLayoutItem['rect'],
  right: WorldSpeechLayoutItem['rect'],
) => Math.max(0, Math.min(left.right, right.right) - Math.max(left.left, right.left) + bubbleGap)
  * Math.max(0, Math.min(left.bottom, right.bottom) - Math.max(left.top, right.top) + bubbleGap)

const actualOverlapArea = (
  left: WorldSpeechLayoutItem['rect'],
  right: WorldSpeechLayoutItem['rect'],
) => Math.max(0, Math.min(left.right, right.right) - Math.max(left.left, right.left))
  * Math.max(0, Math.min(left.bottom, right.bottom) - Math.max(left.top, right.top))

export const layoutWorldSpeechBubbles = (
  inputs: WorldSpeechLayoutInput[],
  viewport: Viewport,
  previousLayout?: PreviousLayout,
): WorldSpeechLayoutItem[] => {
  const placed: WorldSpeechLayoutItem[] = []
  // Keep placement priority stable while characters move. Sorting by screen Y made
  // nearby speakers continuously exchange slots whenever their anchors crossed.
  const orderedInputs = [...inputs].sort((left, right) => left.id.localeCompare(right.id))

  for (const input of orderedInputs) {
    const previous = previousLayout?.get(input.id)
    const width = Math.max(80, Math.min(input.width, Math.max(80, viewport.width - viewportMargin * 2)))
    const height = Math.max(34, Math.min(input.height, Math.max(34, viewport.height - viewportMargin * 2)))
    const halfWidth = width / 2
    const halfHeight = height / 2
    const preferredCenterY = input.anchorY - halfHeight - anchorGap
    const candidates: Array<{
      centerX: number
      centerY: number
      tailSide: 'top' | 'bottom'
      rect: WorldSpeechLayoutItem['rect']
      overlap: number
      actualOverlap: number
      preferenceCost: number
      continuityDistance: number
      score: number
    }> = []
    for (const tailSide of ['bottom', 'top'] as const) {
      for (let tier = 0; tier < Math.max(4, inputs.length); tier += 1) {
        for (const slot of horizontalSlots) {
          const centerX = clamp(
            input.anchorX + slot * (width + bubbleGap),
            viewportMargin + halfWidth,
            viewport.width - viewportMargin - halfWidth,
          )
          const requestedCenterY = tailSide === 'bottom'
            ? preferredCenterY - tier * (height + bubbleGap)
            : input.anchorY + halfHeight + anchorGap + tier * (height + bubbleGap)
          const centerY = clamp(
            requestedCenterY,
            viewportMargin + halfHeight,
            viewport.height - viewportMargin - halfHeight,
          )
          const rect = makeRect(centerX, centerY, width, height)
          const pointsTowardAnchor = tailSide === 'bottom'
            ? rect.bottom <= input.anchorY - 3
            : rect.top >= input.anchorY + 3
          if (!pointsTowardAnchor) continue
          const overlap = placed.reduce((total, item) => total + overlapArea(rect, item.rect), 0)
          const actualOverlap = placed.reduce((total, item) => total + actualOverlapArea(rect, item.rect), 0)
          const distance = Math.abs(centerX - input.anchorX) + Math.abs(centerY - preferredCenterY) * 0.8
          const sidePenalty = tailSide === 'top' ? 80 : 0
          const continuityDistance = previous
            ? Math.abs(centerX - input.anchorX - previous.offsetX)
              + Math.abs(centerY - input.anchorY - previous.offsetY)
              + (tailSide === previous.tailSide ? 0 : 40)
            : Number.POSITIVE_INFINITY
          const preferenceCost = distance + sidePenalty
          candidates.push({
            centerX,
            centerY,
            tailSide,
            rect,
            overlap,
            actualOverlap,
            preferenceCost,
            continuityDistance,
            score: overlap * 1_000 + preferenceCost,
          })
        }
      }
    }
    const sortedCandidates = candidates.sort((left, right) => left.score - right.score)
    const bestCandidate = sortedCandidates[0]
    const previousCandidate = previous
      ? candidates
        .filter((candidate) => candidate.actualOverlap === 0)
        .sort((left, right) => left.continuityDistance - right.continuityDistance)[0]
      : undefined
    const bestClearCandidate = candidates
      .filter((candidate) => candidate.overlap === 0)
      .sort((left, right) => left.preferenceCost - right.preferenceCost)[0]
    // A sub-pixel anchor movement must not force a whole discrete row jump merely
    // because the preferred 9px gap briefly shrank. Keep the current slot while
    // the actual bubble rectangles remain disjoint; return toward the speaker
    // once a clearly better fully-spaced slot becomes available.
    const keepPreviousSlot = previousCandidate
      && previousCandidate.continuityDistance <= slotContinuityTolerance
      && (
        !bestClearCandidate
        || previousCandidate.preferenceCost <= bestClearCandidate.preferenceCost + slotReturnHysteresis
      )
    const selected = (keepPreviousSlot ? previousCandidate : bestCandidate) ?? {
      centerX: clamp(input.anchorX, viewportMargin + halfWidth, viewport.width - viewportMargin - halfWidth),
      centerY: clamp(preferredCenterY, viewportMargin + halfHeight, viewport.height - viewportMargin - halfHeight),
      tailSide: 'bottom' as const,
      rect: makeRect(
        clamp(input.anchorX, viewportMargin + halfWidth, viewport.width - viewportMargin - halfWidth),
        clamp(preferredCenterY, viewportMargin + halfHeight, viewport.height - viewportMargin - halfHeight),
        width,
        height,
      ),
    }
    const tailOffsetX = clamp(
      input.anchorX - selected.centerX,
      -halfWidth + 16,
      halfWidth - 16,
    )
    placed.push({
      id: input.id,
      offsetX: selected.centerX - input.anchorX,
      offsetY: selected.centerY - input.anchorY,
      tailOffsetX,
      tailSide: selected.tailSide,
      rect: selected.rect,
    })
  }

  return placed
}

const battleMilestonePriority: Partial<Record<NonNullable<WorldEntity['speech']>['message'], number>> = {
  'revive-success': 2, revived: 2, 'combat-victory': 1,
}

export const getWorldBattleSpeechPriority = (speech: WorldEntity['speech']) =>
  speech ? battleMilestonePriority[speech.message] ?? 0 : 0

export type VisibleBattleSpeaker = { id: string; priority: number; viewDistance: number; expiresAt: number }

/** Stay with a visible line until it expires. Prefer revivals when choosing the next one. */
export const chooseCrowdedBattleSpeaker = (speakers: readonly VisibleBattleSpeaker[], previousId: string | undefined) => {
  let best: VisibleBattleSpeaker | undefined
  for (const speaker of speakers) {
    if (speaker.id === previousId) return speaker.id
    if (!best || speaker.priority > best.priority || (
      speaker.priority === best.priority && (speaker.viewDistance < best.viewDistance || (
        speaker.viewDistance === best.viewDistance && speaker.expiresAt > best.expiresAt
      ))
    )) best = speaker
  }
  return best?.id
}

export const isWorldActionSpeech = (speech: WorldEntity['speech']) => Boolean(speech && (
  speech.message !== 'scenario-dialogue' && !speech.message.startsWith('chat-')
))

// Use separate thresholds so camera drift at the edge of a close-up won't flash bubbles.
export const isWorldActionSpeechClose = (projectedHeight: number, wasClose: boolean) =>
  projectedHeight >= (wasClose ? 64 : 76)

/** Keep dense crowds readable while preserving the selected actor and authored/AI dialogue. */
export const selectWorldSpeechEntities = (
  entities: WorldEntity[],
  selectedId?: string,
  limit = 8,
  ambientLimit = limit,
  closeActionSpeakers?: ReadonlySet<string>,
) => {
  const candidates = entities
    .filter((entity) => entity.speech && entity.health > 0 && (
      entity.id === selectedId || !closeActionSpeakers || !isWorldActionSpeech(entity.speech) || closeActionSpeakers.has(entity.id)
    ))
    .map((entity, index) => {
      const message = entity.speech?.message
      const priority = entity.id === selectedId ? 0
        : message === 'scenario-dialogue' ? 1
          : getWorldBattleSpeechPriority(entity.speech) > 0 ? 2 : 3
      return { entity, index, priority }
    })
    .sort((left, right) => left.priority - right.priority || left.index - right.index)
  const selected: WorldEntity[] = []
  let ambientCount = 0
  for (const { entity, priority } of candidates) {
    if (selected.length >= limit) break
    if (priority >= 2) {
      if (ambientCount >= ambientLimit) continue
      ambientCount += 1
    }
    selected.push(entity)
  }
  return selected
}
