import { memo, useLayoutEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Vector3, type Group } from 'three'
import type { OrbitControls } from 'three-stdlib'
import { buildSceneMeadow, isMeadowCloseView, type SceneMeadowProps } from '../../lib/sceneMeadow'

export const SceneMeadow = memo(function SceneMeadow({ fade, bricks, detail, meadowShadows, openWater }: SceneMeadowProps) {
  const group = useRef<Group>(null)
  const focus = useRef<ReturnType<typeof buildSceneMeadow>['focus']>()
  const forward = useRef(new Vector3())
  const close = useRef(false)
  const invalidate = useThree(state => state.invalidate)
  const { centerX, centerZ, start, end } = fade
  // Depend on the actual channel, never a freshly copied simulation frame.
  const { minX, maxX, minZ, maxZ } = openWater ?? { minX: 0, maxX: 0, minZ: 0, maxZ: 0 }
  useLayoutEffect(() => {
    if (!group.current) return
    const meadow = buildSceneMeadow({ fade: { centerX, centerZ, start, end }, bricks, detail, meadowShadows,
      openWater: maxX > minX ? { minX, maxX, minZ, maxZ } : undefined })
    group.current.add(meadow.grass, meadow.flowers)
    focus.current = meadow.focus
    invalidate()
    return () => {
      focus.current = undefined
      meadow.dispose()
    }
  }, [centerX, centerZ, start, end, bricks, detail, meadowShadows, invalidate, minX, maxX, minZ, maxZ])
  // Observe already scheduled draws only; never animate or invalidate here.
  useFrame(({ controls, camera }) => {
    if (!focus.current) return
    const orbit = controls as OrbitControls | undefined
    if (orbit?.enabled) {
      close.current = isMeadowCloseView(camera.position.distanceTo(orbit.target), close.current)
      focus.current(orbit.target.x, orbit.target.z, close.current)
      return
    }
    // In player view plant ahead of the eye, not under the camera or behind it.
    camera.getWorldDirection(forward.current)
    const { x, z } = camera.position
    close.current = isMeadowCloseView(Math.abs(camera.position.y), close.current)
    focus.current(x + forward.current.x * 8, z + forward.current.z * 8, close.current)
  })
  return <group ref={group} name="scene-meadow" />
})
