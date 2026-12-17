import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { expect, it } from 'vitest'

// Only eager, relative ES module edges in application TS/TSX. Lazy import() and
// type references must not couple the runtime layers at module initialization.
const runtimeImports = (file: string, source: string) => {
  const imports: string[] = []
  for (const statement of ts.createSourceFile(file, source, ts.ScriptTarget.Latest).statements) {
    if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue
    const specifier = statement.moduleSpecifier
    if (!specifier || !ts.isStringLiteral(specifier) || !specifier.text.startsWith('.')) continue
    const clause = ts.isImportDeclaration(statement) ? statement.importClause : statement
    if (clause?.isTypeOnly) continue
    const bindings = ts.isImportDeclaration(statement)
      ? !statement.importClause?.name && statement.importClause?.namedBindings
      : statement.exportClause
    if (bindings && 'elements' in bindings && bindings.elements.length && bindings.elements.every(item => item.isTypeOnly)) continue
    imports.push(specifier.text)
  }
  return imports
}

const checkImports = (sources: Map<string, string>) => {
  const options = { moduleResolution: ts.ModuleResolutionKind.Bundler }
  const host = { fileExists: (name: string) => sources.has(name), readFile: (name: string) => sources.get(name) }
  const done = new Set<string>()
  const path: string[] = []
  const visit = (file: string) => {
    if (done.has(file)) return
    const start = path.indexOf(file)
    if (start !== -1) throw Error(`Static import cycle: ${[...path.slice(start), file].join(' -> ')}`)
    path.push(file)
    for (const name of runtimeImports(file, sources.get(file)!)) {
      const target = ts.resolveModuleName(name, file, options, host).resolvedModule
      if (target) visit(target.resolvedFileName)
    }
    path.pop()
    done.add(file)
  }
  for (const file of sources.keys()) visit(file)
}

it('distinguishes runtime re-exports and side effects from types and lazy imports', () => {
  const sources = new Map([
    ['src/a.ts', "import { type T, b } from './b'"],
    ['src/b/index.tsx', "export * from '../c'"],
    ['src/c.ts', "import type { T } from './a'; export { type T } from './a'; const load = () => import('./a')"],
  ])
  checkImports(sources)
  sources.set('src/c.ts', "import './a'")
  expect(() => checkImports(sources)).toThrow('src/a.ts -> src/b/index.tsx -> src/c.ts -> src/a.ts')
})

it('keeps static application imports acyclic', () => {
  const files = ts.sys.readDirectory('src', ['.ts', '.tsx'], ['**/*.d.ts', '**/*.test.*', '**/*.spec.*', '**/__tests__/**'])
  expect(files).toContain('src/App.tsx')
  checkImports(new Map(files.map(file => [file, readFileSync(file, 'utf8')])))
}, 20_000)
