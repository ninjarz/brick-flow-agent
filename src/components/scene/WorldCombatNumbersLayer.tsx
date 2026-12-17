import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef } from 'react'
import {
  CanvasTexture, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry,
  LinearFilter, Mesh, PlaneGeometry, ShaderMaterial, SRGBColorSpace, type Group,
} from 'three'
import { worldEntityDefinitionById } from '../../data/worldEntityDefinitions'
import { useCombatNumberPlayback } from '../../hooks/useCombatNumberPlayback'
import { getVisibleWorldCombatNumbers } from '../../lib/worldCombatPresentation'
import { markInstancePrefix } from '../../lib/worldInstanceUpload'
import type { WorldCombatNumber, WorldEntity } from '../../types/world'

const numberDuration = .95
const labelWidth = 160
const labelHeight = 72
const columns = 8
const rows = 8
const slotCount = columns * rows
const numberLimit = 512

type Slot = { page: AtlasPage; column: number; row: number }
type AtlasPage = {
  ctx: CanvasRenderingContext2D
  texture: CanvasTexture
  mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>
  centers: InstancedBufferAttribute
  labels: InstancedBufferAttribute
  count: number
}

function createAtlasPage(): AtlasPage | undefined {
  const canvas = document.createElement('canvas')
  canvas.width = columns * labelWidth
  canvas.height = rows * labelHeight
  const ctx = canvas.getContext('2d')
  if (!ctx) return undefined
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.generateMipmaps = false
  texture.minFilter = LinearFilter
  // Keep glyphs in pixel space with no atlas bleeding.
  ctx.font = '800 44px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  ctx.lineWidth = 9
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.92)'

  const plane = new PlaneGeometry()
  const geometry = new InstancedBufferGeometry()
  geometry.index = plane.index
  geometry.attributes = plane.attributes
  const centers = new InstancedBufferAttribute(new Float32Array(numberLimit * 4), 4).setUsage(DynamicDrawUsage)
  const labels = new InstancedBufferAttribute(new Float32Array(numberLimit * 3), 3).setUsage(DynamicDrawUsage)
  geometry.setAttribute('centerHeight', centers)
  geometry.setAttribute('labelCellOpacity', labels)
  const material = new ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false,
    uniforms: { atlas: { value: texture } },
    vertexShader: `
      attribute vec4 centerHeight;
      attribute vec3 labelCellOpacity;
      varying vec2 vUv;
      varying float vOpacity;
      void main() {
        vUv = (labelCellOpacity.xy + uv) / vec2(8.0, 8.0);
        vOpacity = labelCellOpacity.z;
        vec4 center = modelViewMatrix * vec4(centerHeight.xyz, 1.0);
        center.xy += position.xy * vec2(160.0 / 72.0, 1.0) * centerHeight.w;
        gl_Position = projectionMatrix * center;
      }
    `,
    fragmentShader: `
      uniform sampler2D atlas;
      varying vec2 vUv;
      varying float vOpacity;
      void main() {
        vec4 label = texture2D(atlas, vUv);
        gl_FragColor = vec4(label.rgb, label.a * vOpacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const mesh = new Mesh(geometry, material)
  mesh.name = 'world-combat-number-page'
  mesh.renderOrder = 15
  mesh.frustumCulled = false
  mesh.raycast = () => {}
  mesh.visible = false
  return { ctx, texture, mesh, centers, labels, count: 0 }
}

function getLabelSlot(kind: WorldCombatNumber['kind'], amount: number, slots: Map<string, Slot>, pages: AtlasPage[], root: Group) {
  const key = `${kind}:${amount}`
  const cached = slots.get(key)
  if (cached) return cached
  const index = slots.size % slotCount
  if (index === 0) {
    const page = createAtlasPage()
    if (!page) return undefined
    pages.push(page)
    root.add(page.mesh)
  }
  const page = pages[pages.length - 1]
  const column = index % columns
  const row = Math.floor(index / columns)
  const x = (column + .5) * labelWidth
  const y = (row + .5) * labelHeight + 2
  const label = `${kind === 'heal' ? '+' : '-'}${amount}`
  page.ctx.strokeText(label, x, y, labelWidth - 12)
  page.ctx.fillStyle = kind === 'heal' ? '#4ade80' : '#ff4d4f'
  page.ctx.fillText(label, x, y, labelWidth - 12)
  page.texture.needsUpdate = true
  const slot = { page, column, row: rows - 1 - row }
  slots.set(key, slot)
  return slot
}

export function WorldCombatNumbersLayer({ entities, selectedId, elapsedSeconds, paused }: {
  entities: WorldEntity[]
  selectedId?: string
  elapsedSeconds: number
  paused: boolean
}) {
  const root = useRef<Group>(null)
  const pagesRef = useRef<AtlasPage[]>([])
  const slotsRef = useRef(new Map<string, Slot>())
  const agesRef = useRef(new Map<string, number>())
  const lastTime = useRef(elapsedSeconds)

  const candidates = useMemo(() => entities.flatMap(entity => {
    const entries = getVisibleWorldCombatNumbers(entity.combat, elapsedSeconds)
    const definition = entries.length && worldEntityDefinitionById.get(entity.definitionId)
    if (!definition) return []
    const { x, y, z } = entity.transform
    const position = { x, y: y + definition.visual.heightStuds + .95, z }
    return entries.map(entry => ({ key: `${entity.id}:${entry.sequence}`, entityId: entity.id, entry, position }))
  }).sort((left, right) => Number(right.entityId === selectedId) - Number(left.entityId === selectedId)
    || right.entry.timeSeconds - left.entry.timeSeconds), [entities, elapsedSeconds, selectedId])
  const { active: numbers, finish } = useCombatNumberPlayback(candidates, elapsedSeconds, numberLimit)

  useLayoutEffect(() => {
    const pages = pagesRef.current
    const slots = slotsRef.current
    return () => {
      for (const { texture, mesh } of pages) {
        mesh.removeFromParent()
        mesh.geometry.dispose()
        mesh.material.dispose()
        texture.dispose()
      }
      pages.length = 0
      slots.clear()
    }
  }, [])

  useLayoutEffect(() => {
    const active = new Set(numbers.map(({ key }) => key))
    for (const key of agesRef.current.keys()) {
      if (!active.has(key)) agesRef.current.delete(key)
    }
  }, [numbers])

  useFrame(({ camera }, deltaSeconds) => {
    if (!root.current) return
    if (elapsedSeconds < lastTime.current) agesRef.current.clear()
    lastTime.current = elapsedSeconds
    const pages = pagesRef.current
    for (const page of pages) page.count = 0
    const finished = new Set<string>()
    const delta = paused ? 0 : Math.min(deltaSeconds, .05)
    for (const { key, entry, position } of numbers) {
      const previousAge = agesRef.current.get(key) ?? 0
      if (previousAge >= numberDuration) continue
      const age = previousAge + delta
      if (age >= numberDuration) {
        finished.add(key)
        agesRef.current.set(key, numberDuration)
        continue
      }
      agesRef.current.set(key, age)
      const slot = getLabelSlot(entry.kind, entry.amount, slotsRef.current, pages, root.current)
      if (!slot) continue
      const progress = age / numberDuration
      const x = position.x + ((entry.sequence % 3) - 1) * .28
      const y = position.y + (1 - (1 - progress) ** 2) * 1.25
      const z = position.z + (((entry.sequence >> 1) % 3) - 1) * .16
      const distance = Math.hypot(x - camera.position.x, y - camera.position.y, z - camera.position.z)
      const pop = progress < .15 ? 1 + (1 - progress / .15) * .22 : 1
      const height = Math.max(.75, Math.min(1.85, distance * .028)) * pop
      const opacity = progress < .65 ? 1 : Math.max(0, 1 - (progress - .65) / .35)
      const { page, column, row } = slot
      page.centers.setXYZW(page.count, x, y, z, height)
      page.labels.setXYZ(page.count, column, row, opacity)
      page.count += 1
    }
    for (const { mesh, count, centers, labels } of pages) {
      mesh.visible = count > 0
      mesh.geometry.instanceCount = count
      markInstancePrefix(centers, count)
      markInstancePrefix(labels, count)
    }
    if (finished.size) finish(finished)
  })

  return <group ref={root} name="world-combat-numbers" userData={{ ignoreFirstPersonRaycast: true }} />
}
