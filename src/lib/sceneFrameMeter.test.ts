import { describe, expect, it } from 'vitest'
import { createSceneFrameMeter } from './sceneFrameMeter'

describe('main view telemetry', () => {
  it('counts actual frames over elapsed time including stalls, retaining the last draw counters', () => {
    const meter = createSceneFrameMeter()
    meter.reset(100)
    meter.record(5, 150)
    meter.record(6, 155)
    meter.record(7, 160)
    expect(meter.sample(1600)).toEqual({ idle: false, fps: 2, interval: 500, calls: 7, triangles: 160 })
    for (let i = 0; i < 50; i++) meter.record(4, 10)
    expect(meter.sample(2600)).toMatchObject({ fps: 50, interval: 20 })
  })
  it('distinguishes idle demand rendering from loading and excludes idle windows on resume', () => {
    const meter = createSceneFrameMeter()
    expect(meter.sample(1000)).toMatchObject({ idle: false, fps: undefined, calls: undefined })
    meter.record(9, 317)
    expect(meter.sample(2000)).toMatchObject({ fps: 1, calls: 9 })
    expect(meter.sample(8000)).toMatchObject({ idle: true, fps: undefined, triangles: 317 })
    meter.record(80, 820)
    meter.record(90, 920)
    expect(meter.sample(8050).fps).toBe(40)
  })
  it('drops stale data on tab switches and renderer replacement', () => {
    const meter = createSceneFrameMeter()
    meter.record(5, 150)
    meter.reset(8000)
    expect(meter.sample(8100).calls).toBeUndefined()
    meter.record(5, 150)
    expect(meter.sample(8200).fps).toBe(10)
  })
})
