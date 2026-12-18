import { Box3, PerspectiveCamera, Vector3 } from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LocalOrbitTarget } from './LocalOrbitTarget'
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
  let orbit: { target: Vector3; enabled: boolean; enablePan: boolean; update: () => void; dispatchEvent: ReturnType<typeof vi.fn> }
  let requested: boolean
  let bounds: Box3[]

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
      enabled: true, enablePan: true,
      target: new Vector3(),
      update: () => { camera.lookAt(orbit.target); camera.updateMatrixWorld() },
      dispatchEvent: vi.fn(),
    }
    requested = false
    harness.state = { camera, controls: orbit, gl: { domElement: canvas }, invalidate: () => { requested = true } }
    manualInput = { keyboardActive: false }
    bounds = []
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

  it('keeps the keyboard translation while zooming and after release', () => {
    wheel(-120)
    frame(16)
    key('keydown')
    wheel(-120)
    for (let i = 0; i < 10; i++) frame(16)
    key('keyup')
    const x = camera.position.x
    expect(x).toBeGreaterThan(3)
    for (let i = 0; i < 60; i++) frame(16)
    expect(camera.position.x).toBeCloseTo(x)
    expect(orbit.target.x).toBeCloseTo(x)
    expect(camera.position.z).toBeCloseTo(90 * Math.exp(-.22))
  })

  it('keeps a right drag and a wheel glide active together', () => {
    const fields = { pointerId: 1, button: 2, pointerType: 'mouse', clientX: 400, clientY: 250 }
    dispatch(canvas, 'pointerdown', fields)
    wheel(-120)
    frame(16)
    dispatch(windowEvents, 'pointermove', { ...fields, clientX: 450 })
    dispatch(windowEvents, 'pointerup', fields)
    const x = camera.position.x
    expect(x).toBeLessThan(-1)
    for (let i = 0; i < 60; i++) frame(16)
    expect(camera.position.x).toBeCloseTo(x)
    expect(camera.position.z).toBeCloseTo(90 * Math.exp(-.11))
  })

  it('zooms during rotation without retaining an absolute glide', () => {
    dispatch(canvas, 'pointerdown', { pointerId: 1, button: 0, pointerType: 'mouse' })
    wheel(-120)
    expect(camera.position.z).toBeCloseTo(90 * Math.exp(-.11))
    dispatch(windowEvents, 'pointerup', { pointerId: 1 })
  })

  it('recovers a four-stud pivot when the left edge building is 300 studs away', () => {
    orbit.target.z = 86
    const x = -.75 * 300 * camera.aspect * Math.tan(camera.fov * Math.PI / 360)
    bounds.push(new Box3(new Vector3(x - 5, -5, -220), new Vector3(x + 5, 5, -210)))
    dispatch(canvas, 'wheel', { clientX: 100, clientY: 250, deltaY: -120, deltaMode: 0 })
    for (let i = 0; i < 60; i++) frame(16)
    expect(90 - camera.position.z).toBeCloseTo(300 * (1 - Math.exp(-.11)))
    expect(new Vector3(x, 0, -210).project(camera).x).toBeCloseTo(-.75)
  })

  it('locks the centre hit across a drag and samples again on the next drag', () => {
    LocalOrbitTarget({ enabled: true, bounds, maxDistance: 500 })
    bounds.push(new Box3(new Vector3(-1, -1, 10), new Vector3(1, 1, 15)))
    const fields = { pointerId: 1, button: 0, pointerType: 'mouse', clientX: 100, clientY: 250 }
    const start = () => dispatch(canvas, 'pointerdown', fields)
    const drag = (clientX: number) => dispatch(windowEvents, 'pointermove', { ...fields, clientX })
    start()
    expect(orbit.target.z).toBe(0)
    drag(101)
    expect(orbit.target.z).toBeCloseTo(15)
    bounds[0].translate(new Vector3(0, 0, 20))
    drag(240)
    expect(orbit.target.z).toBeCloseTo(15)
    dispatch(windowEvents, 'pointerup', fields)
    start()
    drag(101)
    expect(orbit.target.z).toBeCloseTo(35)
  })
  it('clears held movement on blur and accepts a fresh press even if key-up was lost', () => {
    wheel(-120)
    frame(16)
    key('keydown')
    frame(40)
    expect(manualInput.keyboardActive).toBe(true)
    const position = camera.position.clone(), target = orbit.target.clone()
    dispatch(windowEvents, 'blur', {})
    expect(manualInput.keyboardActive).toBe(false)
    for (let i = 0; i < 60; i++) frame(16)
    expect(camera.position).toEqual(position)
    expect(orbit.target).toEqual(target)
    key('keydown')
    frame(50)
    key('keyup')
    expect(camera.position.x).toBeGreaterThan(position.x)
    expect(manualInput.keyboardActive).toBe(false)
  })

  it('drops held movement when a text field takes focus without a key-up', () => {
    key('keydown')
    Object.assign(document, { activeElement: { tagName: 'INPUT' } })
    const position = camera.position.clone()
    frame(40)
    expect(camera.position).toEqual(position)
    expect(manualInput.keyboardActive).toBe(false)
    key('keydown') // Typing must never revive the camera.
    frame(40)
    expect(camera.position).toEqual(position)
    Object.assign(document, { activeElement: null })
    key('keydown')
    frame(40)
    key('keyup')
    expect(camera.position.x).toBeGreaterThan(position.x)
  })

  it.each(['pointerup', 'pointercancel'])('does not lose the left pivot when %s ends another pointer', release => {
    LocalOrbitTarget({ enabled: true, bounds, maxDistance: 500 })
    bounds.push(new Box3(new Vector3(-1, -1, 10), new Vector3(1, 1, 15)))
    const left = { pointerId: 1, button: 0, pointerType: 'mouse', clientX: 100, clientY: 250, buttons: 1 }
    const right = { pointerId: 2, button: 2, pointerType: 'mouse', clientX: 400, clientY: 250, buttons: 2 }
    dispatch(canvas, 'pointerdown', left)
    dispatch(canvas, 'pointerdown', right)
    dispatch(windowEvents, 'pointermove', { ...right, clientX: 404 })
    const translated = camera.position.x
    expect(translated).toBeLessThan(0)
    dispatch(windowEvents, release, right)
    dispatch(windowEvents, 'pointermove', { ...right, clientX: 550 })
    expect(camera.position.x).toBe(translated)
    dispatch(windowEvents, 'pointermove', { ...left, clientX: 110 })
    expect(orbit.target.z).toBeCloseTo(15)
  })

  it('does not retarget on movement from a left press that lost capture', () => {
    LocalOrbitTarget({ enabled: true, bounds, maxDistance: 500 })
    bounds.push(new Box3(new Vector3(-1, -1, 10), new Vector3(1, 1, 15)))
    const left = { pointerId: 1, button: 0, pointerType: 'mouse', clientX: 100, clientY: 250, buttons: 1 }
    dispatch(canvas, 'pointerdown', left)
    dispatch(canvas, 'lostpointercapture', { pointerId: 1 })
    dispatch(windowEvents, 'pointermove', { ...left, clientX: 110 })
    expect(orbit.target.z).toBe(0)
    dispatch(canvas, 'pointerdown', left)
    dispatch(windowEvents, 'pointermove', { ...left, clientX: 110 })
    expect(orbit.target.z).toBeCloseTo(15)
  })

  it('ends a wheel gesture exactly once when the native orbit is disabled before effect cleanup', () => {
    wheel(-120)
    frame(16)
    const position = camera.position.clone(), target = orbit.target.clone()
    orbit.enabled = false
    frame(16)
    harness.cleanup.splice(0).forEach((fn) => fn())
    expect(orbit.dispatchEvent.mock.calls.map(([event])=>event.type).filter(type=>type==='start'||type==='end')).toEqual(['start','end'])
    expect(camera.position).toEqual(position)
    expect(orbit.target).toEqual(target)
  })

})
