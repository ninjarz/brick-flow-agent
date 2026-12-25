import { expect, it } from 'vitest'
import { ShaderChunk, ShaderLib, type WebGLProgramParametersWithUniforms } from 'three'
import { applyBuildingShadow } from './buildingShadow'
import { applyCameraPeekToStandardShader } from './cameraPeekShader'

it('corrects all sixteen PCFSoft taps on brick materials without changing other shaders or adding samples', () => {
  const original = ShaderChunk.shadowmap_pars_fragment
  const shader = { fragmentShader: ShaderLib.standard.fragmentShader, vertexShader: ShaderLib.standard.vertexShader,
    uniforms: {} } as WebGLProgramParametersWithUniforms
  applyCameraPeekToStandardShader(shader)
  const vertex = shader.vertexShader
  applyBuildingShadow(shader)
  const fragment = shader.fragmentShader
  expect(shader.vertexShader).toBe(vertex)
  expect(ShaderChunk.shadowmap_pars_fragment).toBe(original)
  expect(fragment).toContain('uniform mat4 directionalShadowMatrix')
  expect(fragment).toContain('buildingShadowPlaneGradient( buildingShadowNormal )')
  expect(fragment).not.toContain('dFdx(vViewPosition)')
  expect(fragment).toContain('shadowCoord.z += shadowBias;')
  expect(fragment.match(/texture2DCompare\(/g)).toHaveLength(original.match(/texture2DCompare\(/g)!.length)
  const taps = [...fragment.matchAll(/texture2DCompare\( shadowMap, (uv.*?), shadowCoord\.z \+ dot\(dz, (.*?) - shadowCoord\.xy\)/g)]
  expect(taps).toHaveLength(16)
  for (const [, uv, offset] of taps) expect(offset).toBe(uv)
})
