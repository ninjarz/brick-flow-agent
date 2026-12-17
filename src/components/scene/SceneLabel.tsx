import { useFrame, useThree } from '@react-three/fiber'
import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { CanvasTexture, LinearFilter, SRGBColorSpace, Vector3, type Camera, type Sprite } from 'three'

const labelFont = '700 32px "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", system-ui, sans-serif'
const pixelHeight = 46
const maxPixels = 768
type Plate = 'normal' | 'selected' | 'hovered'

function paintLabel(value: string, color: string, plate?: Plate) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const padding = plate ? 13 : 6
  ctx.font = labelFont
  canvas.width = Math.ceil(Math.min(maxPixels, ctx.measureText(value).width + 2 * padding))
  canvas.height = pixelHeight
  ctx.font = labelFont
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  if (plate) {
    // Both the line and the backing live in the original sprite. No extra plane
    // behind every actor, and no wireframe bleeding through the glyphs.
    const selected = plate === 'selected'
    ctx.beginPath()
    ctx.roundRect(1.5, 1.5, canvas.width - 3, pixelHeight - 3, 10)
    ctx.fillStyle = selected ? color : '#fffdf5'
    ctx.fill()
    ctx.lineWidth = selected ? 3 : 2
    ctx.strokeStyle = selected ? '#ffda70' : '#334155'
    ctx.stroke()
    ctx.fillStyle = selected ? '#ffffff' : color
  } else {
    ctx.lineWidth = 3
    ctx.strokeStyle = 'rgba(15, 23, 42, .8)'
    ctx.strokeText(value, canvas.width / 2, pixelHeight / 2, canvas.width - 2 * padding)
    ctx.fillStyle = color
  }
  ctx.fillText(value, canvas.width / 2, pixelHeight / 2 - (plate ? 1 : 0), canvas.width - 2 * padding)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.generateMipmaps = false
  texture.minFilter = LinearFilter
  return texture
}

// Reuse both faces when switching selection. The pool belongs to this scene;
// idle variants are bounded and all textures are released on scene teardown.
type Label = {
  sprite: Sprite; focused: boolean; aspect: number
  x: number; y: number; bar: number; width: number; height: number; dx: number; lift: number
}
const createPlates = () => ({
  textures: new Map<string, { texture: CanvasTexture; users: number }>(),
  labels: new Set<Label>(),
  visible: [] as Label[],
  point: new Vector3(),
})
type Plates = ReturnType<typeof createPlates>
const Nameplates = createContext<Plates | null>(null)

function layoutPlates({ labels, visible, point }: Plates, camera: Camera, width: number, height: number, dpr: number) {
  visible.length = 0
  const projection = camera.projectionMatrix.elements
  for (const label of labels) {
    const { sprite, focused } = label
    if (!sprite.parent) continue
    sprite.getWorldPosition(point).applyMatrix4(camera.matrixWorldInverse)
    const depth = projection[15] === 1 ? 1 : -point.z
    const pixels = height * projection[5] / (2 * depth)
    sprite.visible = depth > 0 && (focused || pixels > 8)
    if (!sprite.visible) continue
    // Mid shots get a legible minimum. At overview distances only the selected
    // or hovered unit keeps it, rather than covering the map in full-size chips.
    const font = Math.min(16, focused ? Math.max(13, pixels * .46)
      : Math.max(Math.min(12, pixels * .5), pixels * .4))
    label.x = width / 2 + point.x * pixels
    label.y = height / 2 + point.y * pixels
    label.bar = pixels * .825
    label.height = font * pixelHeight / 32
    label.width = label.height * label.aspect
    label.dx = 0
    label.lift = pixels * .08 + 3
    // Keep off-screen actors out of the overlap pass, including in All mode.
    const marginX = label.width + label.bar
    const marginY = label.height * 3 + label.lift + 4
    if (label.x < -marginX || label.x > width + marginX || label.y < -marginY || label.y > height + marginY) {
      sprite.visible = false
      continue
    }
    sprite.material.opacity = focused ? 1 : Math.min(1, (pixels - 8) / 8)
    sprite.scale.set(label.width / pixels, label.height / pixels, 1)
    visible.push(label)
  }

  // Only on-screen, mounted nameplates participate.
  // Nudge sideways first, then try one higher lane, never an unbounded stack.
  for (let i = 0; i < visible.length; i++) {
    const a = visible[i]
    const half = a.width / 2
    for (let lane = 0; lane < 2; lane++) {
      const lift = a.lift + lane * (a.height + 2)
      const bottom = a.y + lift
      const top = bottom + a.height
      let min = -Math.min(half, a.bar)
      let max = -min
      for (let j = 0; j < visible.length; j++) {
        if (i === j) continue
        const b = visible[j]
        if (bottom < b.y + b.bar * .1 + 1 && top > b.y - b.bar * .1 - 1) {
          if (b.x > a.x) max = Math.min(max, b.x - b.bar - a.x - half - 1)
          else min = Math.max(min, b.x + b.bar - a.x + half + 1)
        }
        if (j < i && bottom < b.y + b.lift + b.height + 1 && top > b.y + b.lift - 1) {
          const dx = b.x + b.dx - a.x
          const gap = half + b.width / 2 + 1
          if (dx > 0) max = Math.min(max, dx - gap)
          else min = Math.max(min, dx + gap)
        }
      }
      if (min > max) continue
      a.dx = Math.max(min, Math.min(max, 0))
      a.lift = lift
      break
    }
    // Snap the quad's corner, not the glyph centre, to physical pixels.
    const left = Math.round((a.x + a.dx - half) * dpr) / dpr
    const bottom = Math.round((a.y + a.lift) * dpr) / dpr
    a.sprite.center.set((a.x - left) / a.width, (a.y - bottom) / a.height)
  }
}

export function WorldNameplates({ children }: { children: ReactNode }) {
  const [plates] = useState(createPlates)
  useFrame(({ camera, size, viewport }) => layoutPlates(plates, camera, size.width, size.height, viewport.dpr))
  useLayoutEffect(() => () => {
    for (const { texture } of plates.textures.values()) texture.dispose()
    plates.textures.clear()
  }, [plates])
  return <Nameplates.Provider value={plates}>{children}</Nameplates.Provider>
}

/** Local font sprites: no remote fallback font requests or DOM overlay. */
export function SceneLabel({ text, color, position, size, name = 'scene-label', plate, entityId, sprites }: {
  text: string; color: string; position: [number, number, number]; size: number; name?: string; plate?: Plate; entityId?: string; sprites?: Map<string, Sprite>
}) {
  const sprite = useRef<Sprite>(null)
  const plates = useContext(Nameplates)
  const invalidate = useThree(state => state.invalidate)
  useLayoutEffect(() => {
    const object = sprite.current
    if (!object || !text.trim()) return
    const characters = Array.from(text)
    const value = characters.length > 64 ? `${characters.slice(0, 63).join('')}…` : text
    const key = `${plate === 'selected'}:${color}:${value}`
    const cache = plate && plates ? plates.textures : undefined
    const existing = cache?.get(key)
    const texture = existing?.texture ?? paintLabel(value, color, plate)
    if (!texture) return
    const entry = existing ?? { texture, users: 0 }
    entry.users++
    cache?.set(key, entry)
    if (cache && cache.size > 32) {
      for (const [id, item] of cache) {
        if (item.users) continue
        item.texture.dispose()
        cache.delete(id)
        break
      }
    }
    const aspect = texture.image.width / pixelHeight
    const label = { sprite: object, focused: plate !== 'normal', aspect, x: 0, y: 0, bar: 0, width: 0, height: 0, dx: 0, lift: 0 }
    if (plate) plates?.labels.add(label)
    if (entityId) sprites?.set(entityId, object)
    object.center.set(.5, 0)
    const height = size * pixelHeight / 32
    object.scale.set(height * aspect, height, 1)
    object.material.map = texture
    object.material.needsUpdate = true
    object.visible = true
    invalidate()
    return () => {
      object.visible = false
      object.material.map = null
      plates?.labels.delete(label)
      if (entityId) sprites?.delete(entityId)
      entry.users--
      if (!cache) texture.dispose()
    }
  }, [color, invalidate, plate, plates, size, text, entityId, sprites])
  return <sprite ref={sprite} name={name} position={position} visible={false} raycast={() => null}
    renderOrder={plate === 'selected' ? 13 : plate ? 12 : 0}
    userData={{ ignoreFirstPersonRaycast: true }}>
    {/* Like the HP bars, unit names stay intact over cutaway edges. */}
    <spriteMaterial transparent depthTest={!plate} depthWrite={false} alphaTest={.025} toneMapped={false} />
  </sprite>
}
