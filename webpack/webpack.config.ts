import { VueLoaderPlugin } from 'vue-loader'
import TerserPlugin from 'terser-webpack-plugin'
import webpack, { Configuration } from 'webpack'
import path from 'path'
import get from 'lodash/get'
import { styleLoaders, styleLoader } from './loaders/style-loaders'
import { tsLoaders } from './loaders/ts-loader'
import { altCdn } from './cdn'
import { runtimeInfo } from './compilation-info/runtime'
import { InlineAssetBufferPlugin } from './inline-asset-buffer'
import commonMeta from '../src/client/common.meta.json'
import * as gitInfo from './compilation-info/git'

const relativePath = (p: string) => path.join(process.cwd(), p)
export const getDefaultConfig = (
  src = relativePath('src'),
  inlineStyleMaps = true,
): Configuration => {
  const { cssStyleLoaders, sassStyleLoaders } = styleLoaders(inlineStyleMaps)
  const sourceRoots = [src, relativePath('registry/lib')]
  return {
    mode: 'development',
    // devtool: 'eval-source-map',
    watchOptions: {
      ignored: /node_modules/,
    },
    externals: [
      {
        lodash: 'lodash',
      },
    ],
    resolve: {
      extensions: ['.tsx', '.ts', '.js', '.vue', '.json'],
      alias: {
        '@': relativePath('src'),
        // The registry consumes the same runtime from window.Vue. Templates compile at build time.
        vue$: '@vue/compat/dist/vue.runtime.esm-bundler.js',
        'fuse.js$': 'fuse.js/dist/fuse.basic.esm.min.js',
      },
    },
    performance: {
      hints: false,
    },
    optimization: {
      minimizer: [
        new TerserPlugin({
          terserOptions: {
            output: {
              comments: /==\/?UserScript==|^[ ]?@|eslint-disable|spell-checker/i,
            },
          },
          extractComments: false,
        }),
      ],
    },
    module: {
      rules: [
        {
          test: /\.(woff2|jpg|png|gif)$/,
          type: 'asset/inline',
          include: sourceRoots,
        },
        {
          test: /\.(svg|md)$/,
          oneOf: [
            {
              resource: /\.svg$/,
              resourceQuery: /inline/,
              type: 'asset/inline',
            },
            {
              type: 'asset/source',
            },
          ],
          include: sourceRoots,
        },
        {
          test: /\.css$/,
          use: [styleLoader, ...cssStyleLoaders],
          include: /node_modules/,
        },
        {
          test: /\.css$/,
          oneOf: [
            {
              resourceQuery: /vue/,
              use: [styleLoader, ...cssStyleLoaders],
            },
            {
              use: ['to-string-loader', ...cssStyleLoaders],
            },
          ],
          include: sourceRoots,
        },
        {
          test: /\.scss$/,
          oneOf: [
            {
              resourceQuery: /vue/,
              use: [styleLoader, ...sassStyleLoaders],
            },
            {
              use: ['to-string-loader', ...sassStyleLoaders],
            },
          ],
          include: sourceRoots,
        },
        {
          test: /\.tsx?$/,
          use: [...tsLoaders],
          include: [...sourceRoots, relativePath('tests'), relativePath('webpack')],
        },
        {
          test: /\.vue$/,
          loader: 'vue-loader',
          options: {
            hotReload: false,
            compilerOptions: { compatConfig: { MODE: 2 } },
          },
          include: sourceRoots,
        },
      ],
    },
    plugins: [
      new VueLoaderPlugin(),
      new InlineAssetBufferPlugin(),
      new webpack.ProvidePlugin({
        webpackCompilationInfo: [relativePath('webpack/compilation-info'), 'compilationInfo'],
      }),
      new webpack.DefinePlugin({
        webpackGitInfo: JSON.stringify(gitInfo),
        __VUE_OPTIONS_API__: true,
        __VUE_PROD_DEVTOOLS__: false,
        __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: false,
      }),
      new webpack.optimize.LimitChunkCountPlugin({
        maxChunks: 1,
      }),
    ],
    cache: {
      type: 'filesystem',
      version: 'vue3-compat-v1',
      buildDependencies: {
        config: [__filename],
      },
    },
  }
}

export const enableProductionSourceMap = (config: Configuration, cdnPath: string) => {
  config.devtool = false
  config.plugins ??= []
  config.plugins.push(
    new webpack.SourceMapDevToolPlugin({
      filename: '[file].map',
      publicPath: altCdn.root(gitInfo.branch, altCdn.owner) + cdnPath,
      append: '\n//# sourceMappingURL=[url]',
    }),
  )
  return config
}

const replaceVariables = (text: string) => {
  return text.replace(/\[([^\[\]]+)\]/g, match => {
    const value = get(runtimeInfo, match)
    if (value !== undefined) {
      return value
    }
    return match
  })
}
export const getBanner = (
  meta: Record<string, string | string[]>,
) => `// ==UserScript==\n${Object.entries(Object.assign(meta, commonMeta))
  .map(([key, value]) => {
    if (Array.isArray(value)) {
      const lines = [
        ...new Set(value.map(item => `// @${key.padEnd(16, ' ')}${replaceVariables(item)}`)),
      ]
      return lines.join('\n')
    }
    return `// @${key.padEnd(16, ' ')}${replaceVariables(value)}`
  })
  .join('\n')}
// ==/UserScript==
/* eslint-disable */ /* spell-checker: disable */
// @[ You can find all source codes in GitHub repo ]`
