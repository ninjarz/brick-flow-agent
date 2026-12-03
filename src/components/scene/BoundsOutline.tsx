import { Edges } from '@react-three/drei'
import { DoubleSide } from 'three'

export const BoundsOutline = ({ position, size, color }: {
  position: [number, number, number]
  size: [number, number, number]
  color: string
}) => (
  <mesh position={position} raycast={() => null}>
    <boxGeometry args={size} />
    <meshBasicMaterial transparent opacity={0} depthWrite={false} />
    <Edges raycast={() => null} color={color} threshold={15} side={DoubleSide} />
  </mesh>
)
