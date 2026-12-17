import type { Vector3, Camera } from 'three'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { WorldEntity } from '../types/world'
import type { SpeechExclusion } from './worldSpeechLayout'

type Viewport = { width: number; height: number }
type Focus = { placement: 'head' | 'fallback'; entity: WorldEntity; left: number; top: number; width: number }

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
const chipHeight = 24

/** Only solid, rendered actors reach this pass. Use a point on the actor's
 * vertical body segment rather than the cropped head to determine visibility.
 * No raycasts, DOM reads, or new textures on the camera path. */
export function firstPersonNameplate(
  entities: readonly WorldEntity[], camera: Camera, size: Viewport, hud: readonly SpeechExclusion[],
  speech: SpeechExclusion | undefined, all: boolean, selectedId: string | undefined,
  hoveredId: string | undefined, previousId: string | undefined, point: Vector3,
) {
  const { width, height } = size
  if (width < 80 || height < chipHeight + 16) return
  let best: Focus | undefined
  let bestScore = Infinity
  for (const entity of entities) {
    if (entity.kind !== 'actor' || entity.health <= 0 || !entity.name.trim()) continue
    const { x, y, z } = entity.transform
    const distance2 = (x - camera.position.x) ** 2 + (z - camera.position.z) ** 2
    if (distance2 > 64) continue
    const visual = worldEntityDefinitionById.get(entity.definitionId)?.visual
    if (!visual) continue
    const h = visual.heightStuds
    // Pick the nearest vertical point to the sightline, including when
    // looking down at a companion on a lower stair.
    const view = camera.matrixWorldInverse.elements
    const eyeLine = Math.abs(view[5]) > .01 ? -(view[1] * x + view[9] * z + view[13]) / view[5] : camera.position.y
    point.set(x, clamp(eyeLine, y + h * .15, y + h * .94), z).project(camera)
    if (point.z < -1 || point.z > 1 || Math.abs(point.x) > .78 || Math.abs(point.y) > .9) continue
    const cx = (point.x + 1) * width / 2
    const score = Math.abs(point.x) + Math.abs(point.y) * .25 + distance2 / 250
      - (entity.id === previousId ? .12 : 0)
    if (score >= bestScore) continue
    // The gaze target owns this one slot even if its ordinary label is
    // already readable. Do not switch to an unrelated cropped bystander.
    bestScore = score
    best = undefined
    point.set(x, y + h + .65, z).applyMatrix4(camera.matrixWorldInverse)
    const lift = 3 + height * camera.projectionMatrix.elements[5] * .04 / Math.max(.01, -point.z)
    point.applyMatrix4(camera.projectionMatrix)
    const headline = (1 - point.y) * height / 2 - lift - chipHeight
    const w = Math.min(156, width - 16, Math.max(52, entity.name.length * 14 + 20))
    const headX = (1 + point.x) * width / 2
    const validAnchor = point.z >= -1 && point.z <= 1 && Math.abs(point.x) <= 1
    // Watch and manual control can pitch independently. Follow the actual
    // head, not the body centre, until even the eyes leave the viewport.
    point.set(x, y + h * .88, z).project(camera)
    const head = validAnchor && point.z >= -1 && point.z <= 1 && Math.abs(point.y) <= 1
    const left = clamp((head ? headX : cx) - w / 2, 8, width - w - 8)
    const hits = (r: SpeechExclusion, top: number) =>
      left < r.right + 4 && left + w > r.left - 4 && top + chipHeight > r.top - 4 && top < r.bottom + 4
    if ((all || entity.id === selectedId || entity.id === hoveredId)
      && validAnchor && headX >= w / 2 && headX <= width - w / 2
      && headline >= 0 && headline + chipHeight <= height
      && !hud.some(rect => hits(rect, headline)) && !(speech && hits(speech, headline))) continue
    // Closest legal lane to the projected name. In particular, a dock
    // crossing the head must not send the label to the top of the screen.
    const bottom = height - chipHeight - 8
    const desired = head ? clamp(headline, 8, bottom) : 8
    let top = Infinity
    const consider = (candidate: number) => {
      if (candidate < 8 || candidate > bottom || Math.abs(candidate - desired) >= Math.abs(top - desired)) return
      if (!hud.some(rect => hits(rect, candidate)) && !(speech && hits(speech, candidate))) top = candidate
    }
    consider(desired)
    if (!Number.isFinite(top)) {
      for (const rect of hud) {
        consider(rect.top - chipHeight - 4)
        consider(rect.bottom + 4)
      }
      if (speech) {
        consider(speech.top - chipHeight - 4)
        consider(speech.bottom + 4)
      }
    }
    if (!Number.isFinite(top)) continue
    best = { placement: head ? 'head' : 'fallback', entity, left: Math.round(left), top: Math.round(top), width: w }
  }
  return best
}
