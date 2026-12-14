import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react-swc'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { ldrawBinaryAssetsPlugin } from './server/ldrawBinaryAssets'
import { llmProxyPlugin } from './server/llmProxy'
import { createStructuralCachePlugin } from './server/structuralCachePackaging'
import { getConstructionPhysicsRevision } from './server/constructionPhysicsRevision'

const structuralCachePlugin = createStructuralCachePlugin()
const packageVersion = (JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }).version

/**
 * `public/ldraw` (139 MB) and `public/lego-replicas` (8.6 MB) are offline
 * authoring/verification inputs used by scripts and Node tests, never fetched
 * by the browser runtime. Emit only web runtime files into `dist/`.
 */
const webPublicAssetsPlugin = (): Plugin => ({
  name: 'web-public-assets',
  apply: 'build',
  generateBundle() {
    this.emitFile({
      type: 'asset',
      fileName: 'favicon.svg',
      source: readFileSync(new URL('./public/favicon.svg', import.meta.url)),
    })
    const sfxDir = new URL('./public/sfx/', import.meta.url)
    if (existsSync(sfxDir)) {
      for (const file of readdirSync(sfxDir)) {
        if (!/\.(json|ogg|mp3|wav|m4a)$/i.test(file)) continue
        this.emitFile({
          type: 'asset',
          fileName: `sfx/${file}`,
          source: readFileSync(new URL(`./public/sfx/${file}`, import.meta.url)),
        })
      }
    }
  },
})

// https://vite.dev/config/
export default defineConfig({
  base: '/brick-flow-agent/',
  // Large scene data stays a JSON string until runtime, keeping Rollup memory bounded.
  json: { namedExports: false, stringify: true },
  define: {
    __APP_VERSION__: JSON.stringify(packageVersion),
    __CONSTRUCTION_PHYSICS_REVISION__: JSON.stringify(getConstructionPhysicsRevision(process.cwd())),
  },
  plugins: [structuralCachePlugin(), ldrawBinaryAssetsPlugin(), webPublicAssetsPlugin(), react(), llmProxyPlugin()],
  worker: {
    format: 'es',
    plugins: () => [structuralCachePlugin()],
    // Workers have their own Rollup graph and need the same geometry bound.
    rollupOptions: { maxParallelFileOps: 8 },
  },
  build: {
    copyPublicDir: false,
    rollupOptions: {
      // Bound simultaneous geometry transforms to keep large replica builds
      // within Node's default heap rather than raising its memory limit.
      maxParallelFileOps: 8,
      output: {
        manualChunks(id) {
          // The 3.2 MB castle plan is a static dependency but changes far less
          // often than app code. Isolating it keeps the shell small and gives
          // the plan its own long-lived browser cache entry.
          if (id.includes('/src/data/legoHogwartsPlan.json')) return 'hogwarts-plan'
          if (id.includes('/src/lib/manualSerializer.ts')) return 'manual-serializer'
          if (
            id.includes('/src/data/lddCollisionBoxes.json')
            || id.includes('/src/data/lddInterfacePoints.json')
            || id.includes('/src/data/ldrawSourceFrames.json')
          ) return 'ldd-geometry-data'
          if (!id.includes('/node_modules/')) return undefined
          if (id.includes('/react/') || id.includes('/react-dom/') || id.includes('/scheduler/')) return 'react-vendor'
          if (id.includes('/three/') || id.includes('/three-bvh-csg/') || id.includes('/three-mesh-bvh/') || id.includes('/@react-three/')) return 'three-vendor'
          if (id.includes('/lucide-react/')) return 'icons-vendor'
          return undefined
        },
      },
    },
  },
})
