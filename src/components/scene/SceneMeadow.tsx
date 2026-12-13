import { memo, useLayoutEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import type { Group } from 'three'
import type { OrbitControls } from 'three-stdlib'
import { buildSceneMeadow, type SceneMeadowProps } from '../../lib/sceneMeadow'

export const SceneMeadow = memo(function SceneMeadow({ fade, bricks, detail, meadowShadows }: SceneMeadowProps) {
  const group = useRef<Group>(null)
  const focus = useRef<ReturnType<typeof buildSceneMeadow>['focus']>()
  const invalidate = useThree(state => state.invalidate)
  const { centerX, centerZ, start, end } = fade
  useLayoutEffect(() => {
    if (!group.current) return
    const meadow = buildSceneMeadow({ fade: { centerX, centerZ, start, end }, bricks, detail, meadowShadows })
    group.current.add(meadow.grass, meadow.flowers)
    focus.current = meadow.focus
    invalidate()
    return () => {
      focus.current = undefined
      meadow.dispose()
    }
  }, [centerX, centerZ, start, end, bricks, detail, meadowShadows, invalidate])
  // Observe already scheduled draws only; never animate or invalidate here.
  useFrame(({ controls, camera }) => {
    if (!focus.current) return
    const orbit = controls as OrbitControls | undefined
    const center = orbit?.enabled ? orbit.target : camera.position
    focus.current(center.x, center.z)
  })
  return <group ref={group} name="scene-meadow" />
})
