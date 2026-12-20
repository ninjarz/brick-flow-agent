import { build } from 'esbuild'
import { writeFile } from 'node:fs/promises'

const { outputFiles } = await build({
  bundle: true, format: 'esm', platform: 'node', write: false,
  stdin: { resolveDir: process.cwd(), contents: `
    import { createDefaultWorldScenarios } from './src/data/worldScenarios'
    import { sceneSummary } from './src/data/sceneSummary'
    export const catalog = Object.fromEntries(['zh-CN','en-US'].map(locale =>
      [locale, createDefaultWorldScenarios(locale).map(sceneSummary)]))
  ` },
})
const { catalog } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))
await writeFile('src/data/sceneCatalog.generated.json', JSON.stringify(catalog, null, 2) + '\n')
