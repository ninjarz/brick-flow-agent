import { Box3, PerspectiveCamera, Vector3 } from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AdaptiveCameraControls } from './AdaptiveCameraControls'
import { CameraKeyboardNavigation } from './CameraKeyboardNavigation'
import type { ManualCameraInput } from '../../lib/cameraNavigation'

const harness = vi.hoisted(() => ({
  frames: [] as Array<(state: object, delta: number) => void>,
  cleanup: [] as Array<() => void>,
  state: {} as object,
}))

vi.mock('react', () => ({
  useCallback: (fn: unknown) => fn,
  useRef: (current: unknown) => ({ current }),
  useEffect: (run: () => (() => void) | undefined) => {
    const cleanup = run()
    if (cleanup) harness.cleanup.push(cleanup)
  },
}))
vi.mock('@react-three/fiber', () => ({
  useThree: () => harness.state,
  useFrame: (frame: typeof harness.frames[number]) => { harness.frames.push(frame) },
}))

const dispatch = (target: EventTarget, type: string, fields: object) =>
  target.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), fields))

describe('wheel-to-keyboard camera handoff', () => {
  let now: number
  let camera: PerspectiveCamera
  let canvas: EventTarget
  let windowEvents: EventTarget
  let manualInput: ManualCameraInput
  let orbit: { target: Vector3; enabled: boolean; update: () => void; dispatchEvent: ReturnType<typeof vi.fn> }
  let requested: boolean

  beforeEach(() => {
    now = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    canvas = Object.assign(new EventTarget(), { getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 500 }) })
    windowEvents = new EventTarget()
    vi.stubGlobal('window', windowEvents)
    vi.stubGlobal('document', Object.assign(new EventTarget(), { activeElement: null, querySelectorAll: () => [] }))
    camera = new PerspectiveCamera(42, 1.6, .1, 2000)
    camera.position.set(0, 0, 90)
    orbit = {
      enabled: true,
      target: new Vector3(),
      update: () => { camera.lookAt(orbit.target); camera.updateMatrixWorld() },
      dispatchEvent: vi.fn(),
    }
    requested = false
    harness.state = { camera, controls: orbit, gl: { domElement: canvas }, invalidate: () => { requested = true } }
    manualInput = { keyboardActive: false }
    const bounds: Box3[] = []
    CameraKeyboardNavigation({ enabled: true, bounds, manualInput })
    AdaptiveCameraControls({ enabled: true, bounds, maxDistance: 500, manualInput })
  })

  afterEach(() => {
    harness.cleanup.splice(0).forEach((fn) => fn())
    harness.frames.length = 0
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  const key = (type: string) => dispatch(windowEvents, type, { code: 'KeyD', key: 'd' })
  const wheel = (deltaY: number) => dispatch(canvas, 'wheel', { clientX: 400, clientY: 250, deltaY, deltaMode: 0 })
  const frame = (ms: number) => {
    now += ms
    if (!requested) return
    requested = false
    harness.frames.forEach((run) => run({}, ms / 1000))
  }

  it('keeps requesting frames even when the first frame lands inside the prepaid tap', () => {
    key('keydown')
    const tap = camera.position.x
    frame(8)
    expect(camera.position.x).toBe(tap)
    expect(requested).toBe(true)
    for (let index = 0; index < 26; index++) frame(8)
    expect(camera.position.x).toBeGreaterThan(tap * 7)
    key('keyup')
    frame(8)
    expect(requested).toBe(false)
  })

  it('ends a pending glide before starting keyboard control and ignores residual wheel ticks while held', () => {
    wheel(120)
    frame(16)
    const radius = camera.position.distanceTo(orbit.target)
    key('keydown')
    for (let index = 0; index < 10; index++) {
      wheel(20)
      frame(16)
    }
    expect(camera.position.distanceTo(orbit.target)).toBeCloseTo(radius, 8)
    expect(camera.position.x).toBeGreaterThan(4)
    key('keyup')
    expect(orbit.dispatchEvent.mock.calls.map(([event]) => event.type)).toEqual(['start', 'change', 'end', 'start', 'end'])

    wheel(120)
    for (let index = 0; index < 50; index++) frame(16)
    expect(camera.position.distanceTo(orbit.target)).toBeCloseTo(radius * Math.exp(.11), 8)
  })

  it('does not start another wheel glide during an active left drag', () => {
    const fields = { pointerId: 1, button: 0, pointerType: 'mouse' }
    wheel(120)
    frame(16)
    dispatch(canvas, 'pointerdown', fields)
    const radius = camera.position.distanceTo(orbit.target)
    wheel(120)
    frame(120)
    expect(camera.position.distanceTo(orbit.target)).toBeCloseTo(radius, 8)
    dispatch(windowEvents, 'pointerup', fields)
    wheel(120)
    for (let index = 0; index < 50; index++) frame(16)
    expect(camera.position.distanceTo(orbit.target)).toBeCloseTo(radius * Math.exp(.11), 8)
  })

})
