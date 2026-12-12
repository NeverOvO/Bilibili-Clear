import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import webpack from 'webpack'
import { VueLoaderPlugin } from 'vue-loader'
import { cssStyleLoaders, styleLoader } from '../webpack/loaders/style-loaders'

test('real Vue compilation has no style export warnings and retains script, global, scoped and module styles', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'bilibili-clear-style-test-'))
  try {
    const filename = path.join(directory, 'Fixture.vue')
    writeFileSync(
      filename,
      `
<template><div class="ordinary scoped">style fixture</div></template>
<script>export default { name: 'StyleFixture' }</script>
<style>.ordinary { color: rgb(0, 161, 214); }</style>
<style scoped>.scoped { display: grid; }</style>
<style module>.badge { display: flex; }</style>
`,
    )
    const compiler = webpack({
      mode: 'production',
      entry: filename,
      externals: { vue: 'commonjs vue' },
      devtool: false,
      output: { path: directory, filename: 'fixture.js', library: { type: 'commonjs2' } },
      module: {
        rules: [
          {
            test: /\.css$/,
            oneOf: [
              {
                resourceQuery: /module/,
                use: [
                  styleLoader,
                  {
                    loader: 'css-loader',
                    options: {
                      esModule: false,
                      modules: { localIdentName: 'fixture-[local]-[hash:hex:8]' },
                    },
                  },
                ],
              },
              { use: [styleLoader, ...cssStyleLoaders] },
            ],
          },
          {
            test: /\.vue$/,
            use: [{ loader: require.resolve('vue-loader'), options: { hotReload: false } }],
          },
        ],
      },
      plugins: [new VueLoaderPlugin()],
    })
    const stats = await new Promise<webpack.Stats>((resolve, reject) => {
      compiler.run((error, result) => {
        compiler.close(closeError => {
          if (error || closeError) {
            reject(error || closeError)
          } else {
            resolve(result)
          }
        })
      })
    })
    assert.equal(stats.hasErrors(), false, stats.toString('errors-warnings'))
    assert.equal(stats.hasWarnings(), false, stats.toString('errors-warnings'))

    const styles: { childNodes: { textContent: string }[] }[] = []
    const document = {
      querySelector: () => ({
        appendChild: (element: (typeof styles)[number]) => styles.push(element),
      }),
      createElement: () => ({
        childNodes: [],
        setAttribute: () => undefined,
        removeAttribute: () => undefined,
        appendChild(node: { textContent: string }) {
          this.childNodes.push(node)
        },
      }),
      createTextNode: (textContent: string) => ({ textContent }),
    }
    type Fixture = {
      name: string
      __scopeId: string
      __cssModules: { $style: { badge: string } }
    }
    const module = { exports: {} as { default: Fixture } }
    vm.runInNewContext(readFileSync(path.join(directory, 'fixture.js'), 'utf8'), {
      document,
      require,
      window: {},
      module,
      exports: module.exports,
    })
    const css = styles.flatMap(style => style.childNodes.map(node => node.textContent)).join('\n')
    assert.equal(styles.length, 3)
    assert.match(css, /\.ordinary\s*\{/)
    assert.match(css, /color:\s*rgb\(0,\s*161,\s*214\)/)
    assert.match(css, /\.scoped\[data-v-[\da-f]+\]/)
    assert.match(css, /display:\s*grid/)
    const component = module.exports.default
    assert.equal(component.name, 'StyleFixture')
    assert.match(component.__scopeId, /^data-v-/)
    const { badge } = component.__cssModules.$style
    assert.ok(
      badge && css.includes(badge),
      JSON.stringify({ css, modules: component.__cssModules }),
    )
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
