import type { WorldEntity, WorldScenarioDialogueLine, WorldState } from '../types/world'

export const FIRST_PERSON_VERTICAL_FOV = 76
// Keep the upper 18% of the viewport clear for the label and speech UI.
const nameAngle = Math.atan(.64 * Math.tan(FIRST_PERSON_VERTICAL_FOV * Math.PI / 360))

// On (re)lock Chromium can report a reset to (0, 0) as motion while
// clientX/Y remain frozen over the clicked button. Ignore only that exact
// first jump, not intentional large movements or small trackpad deltas.
export const isPointerLockOriginReset = (
  { clientX, clientY, movementX, movementY }: Pick<MouseEvent, 'clientX' | 'clientY' | 'movementX' | 'movementY'>,
) => Math.hypot(movementX, movementY) > 32 && Math.abs(clientX + movementX) <= 1 && Math.abs(clientY + movementY) <= 1

/** Watching does not claim a controller, but must not reveal hidden cast members. */
export const getFirstPersonActor = (
  world: Pick<WorldState, 'entities' | 'hiddenTargets'>,
  id: string,
) => !id || world.hiddenTargets.some(target => target.kind === 'entity' && target.id === id)
  ? undefined
  : world.entities.find(entity => entity.id === id && entity.health > 0)

export const getWatchLookTarget = (
  actorId: string,
  line: WorldScenarioDialogueLine | undefined,
  entities: WorldEntity[],
  hiddenIds: ReadonlySet<string>,
) => {
  const targetId = line?.speakerId === actorId ? line.listenerId : line?.speakerId
  if (!targetId || actorId === targetId || hiddenIds.has(targetId)) return undefined
  return entities.find(entity => entity.id === targetId && entity.health > 0)
}

const towards = (current: number, target: number, dt: number, maxSpeed: number) => {
  const difference = Math.atan2(Math.sin(target - current), Math.cos(target - current))
  const step = difference * (1 - Math.exp(-dt * 5))
  return current + Math.max(-maxSpeed * dt, Math.min(maxSpeed * dt, step))
}

/** Yaw is a camera angle (-Z forward), not a unit angle (+Z forward). */
export const getWatchOrientation = (
  yaw: number,
  pitch: number,
  actor: WorldEntity['transform'],
  eyeHeight: number,
  target: { x: number; y: number; z: number; nameY?: number } | undefined,
  delta: number,
) => {
  const dt = Math.min(.05, delta)
  const distance = target ? Math.hypot(target.x - actor.x, target.z - actor.z) : 0
  const facing = target && distance > .2 ? Math.atan2(actor.x - target.x, actor.z - target.z) : actor.rotationRadians + Math.PI
  // Keep the other face slightly above centre, leaving room for subtitles
  // and branch choices below it. A free look still takes precedence.
  let elevation = -.06
  if (target && distance > .2) {
    const eyeY = actor.y + eyeHeight
    const face = Math.atan2(target.y - eyeY, distance)
    elevation = face - .14
    // Lift only when needed. At touching distance let the HUD handle overflow
    // rather than pushing the face down behind the dialogue controls.
    if (target.nameY !== undefined) {
      const frameName = Math.atan2(target.nameY - eyeY, distance) - nameAngle
      elevation = Math.max(elevation, Math.min(face + .22, frameName))
    }
  }
  return {
    yaw: towards(yaw, facing, dt, 2.5),
    pitch: towards(pitch, Math.max(-.55, Math.min(.55, elevation)), dt, 1.35),
  }
}
