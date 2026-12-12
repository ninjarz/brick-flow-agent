import { useThree } from '@react-three/fiber'
import { useLayoutEffect, useRef } from 'react'
import { CanvasTexture, LinearFilter, SRGBColorSpace, type Sprite } from 'three'

const labelFont = '700 32px system-ui, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif'
const pixelHeight = 46
const maxPixels = 768
const padding = 6

/** Small nameplates render with the browser's installed fonts. A static sprite
 * follows the camera without remote fallback font requests or a DOM overlay. */
export function SceneLabel({ text, color, position, size, name = 'scene-label' }: {
  text: string; color: string; position: [number, number, number]; size: number; name?: string
}) {
  const sprite = useRef<Sprite>(null)
  const invalidate = useThree(state => state.invalidate)
  useLayoutEffect(() => {
    const object = sprite.current
    if (!object || !text.trim()) return
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const characters = Array.from(text)
    const value = characters.length > 64 ? `${characters.slice(0, 63).join('')}…` : text
    ctx.font = labelFont
    canvas.width = Math.ceil(Math.min(maxPixels, ctx.measureText(value).width + 2 * padding))
    canvas.height = pixelHeight
    ctx.font = labelFont
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    ctx.lineWidth = 3
    ctx.strokeStyle = 'rgba(15, 23, 42, .8)'
    ctx.strokeText(value, canvas.width / 2, pixelHeight / 2, canvas.width - 2 * padding)
    ctx.fillStyle = color
    ctx.fillText(value, canvas.width / 2, pixelHeight / 2, canvas.width - 2 * padding)

    const texture = new CanvasTexture(canvas)
    texture.colorSpace = SRGBColorSpace
    texture.generateMipmaps = false
    texture.minFilter = LinearFilter
    object.center.set(.5, 0)
    const height = size * pixelHeight / 32
    object.scale.set(height * canvas.width / pixelHeight, height, 1)
    object.material.map = texture
    object.material.needsUpdate = true
    object.visible = true
    invalidate()
    return () => {
      object.visible = false
      object.material.map = null
      texture.dispose()
    }
  }, [color, invalidate, size, text])
  return <sprite ref={sprite} name={name} position={position} visible={false} raycast={() => null}
    userData={{ ignoreFirstPersonRaycast: true }}>
    <spriteMaterial transparent depthWrite={false} alphaTest={.025} toneMapped={false} />
  </sprite>
}
