import postcssPresetEnv from 'postcss-preset-env'
import autoPrefixer from 'autoprefixer'
import { RuleSetUseItem } from 'webpack'

// Keep style injection and css-loader on the same CommonJS interop convention.
export const styleLoader: RuleSetUseItem = {
  loader: 'style-loader',
  options: { esModule: false },
}
export const cssLoader: RuleSetUseItem = {
  loader: 'css-loader',
  options: {
    esModule: false,
  },
}
export const postCssLoader: RuleSetUseItem = {
  loader: 'postcss-loader',
  options: {
    postcssOptions: {
      plugins: [postcssPresetEnv(), autoPrefixer()],
    },
  },
}
export const sassLoader: RuleSetUseItem = {
  loader: 'fast-sass-loader',
  options: {
    includePaths: ['src/ui/'],
  },
}

export const styleLoaders = (inlineMaps = true) => {
  // css-loader otherwise embeds another copy of every style in the shipped script.
  // Keep the standalone userscript map and the development loader defaults.
  const css = inlineMaps
    ? cssLoader
    : { loader: 'css-loader', options: { esModule: false, sourceMap: false } }
  const cssStyleLoaders = [css, postCssLoader]
  return { cssStyleLoaders, sassStyleLoaders: [...cssStyleLoaders, sassLoader] }
}
export const { cssStyleLoaders, sassStyleLoaders } = styleLoaders()
