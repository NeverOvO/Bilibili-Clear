import {
  addComponentListener,
  getComponentSettings,
  getGeneralSettings,
  isComponentEnabled,
} from '@/core/settings'
import { contentLoaded, fullyLoaded } from '@/core/life-cycle'
import { LoadingMode } from '@/core/loading-mode'
import { recordRuntimeDiagnostic, startRuntimeWork } from '@/core/performance/runtime-diagnostics'
import { matchUrlPattern } from '@/core/utils'
import { Widget } from '@/components/widget'
import { ComponentMetadata } from './types'
import { getBuiltInComponents, isBuiltInComponent } from './built-in-components'

/** 可根据组件名称检索对应的`ComponentMetadata` */
export const componentsMap: { [name: string]: ComponentMetadata } = {}
const getAllComponents = lodash.once(() => {
  const builtIns = getBuiltInComponents()
  builtIns.forEach(c => (componentsMap[c.name] = c))
  return builtIns
})
/** 包含所有组件的数组 */
export const components: ComponentMetadata[] = getAllComponents()

/** 载入组件的 i18n 数据 */
const loadI18n = async (component: ComponentMetadata) => {
  if (!component.i18n) {
    return
  }
  const { addI18nData } = await import('@/components/i18n/helpers')
  for (const [language, data] of Object.entries(component.i18n)) {
    const { map = [], regex = [] } = typeof data === 'function' ? await data() : data
    addI18nData(language, map, regex)
  }
}
/** 获取组件内置Widget名称 */
const getComponentWidgetName = (component: ComponentMetadata) => `${component.name}.widget`
/** 提取组件中的Widget */
const loadWidget = async (component: ComponentMetadata) => {
  if (component.widget) {
    const widget: Widget = {
      ...component.widget,
      name: getComponentWidgetName(component),
    }
    const { addData } = await import('@/plugins/data')
    const { WidgetsPlugin } = await import('./settings-panel')
    addData(WidgetsPlugin, (widgets: Widget[]) => {
      if (!isComponentEnabled(component) || widgets.some(w => w.name === widget.name)) {
        return
      }
      const { urlInclude, urlExclude } = widget
      if (component.urlInclude) {
        if (urlInclude) {
          widget.urlInclude = [...urlInclude, ...component.urlInclude]
        } else {
          widget.urlInclude = [...component.urlInclude]
        }
      }
      if (component.urlExclude) {
        if (urlExclude) {
          widget.urlExclude = [...urlExclude, ...component.urlExclude]
        } else {
          widget.urlExclude = [...component.urlExclude]
        }
      }
      widgets.push(widget)
    })
  }
}
const removeWidget = async (component: ComponentMetadata) => {
  if (!component.widget) {
    return
  }
  const { getData } = await import('@/plugins/data')
  const { WidgetsPlugin } = await import('./settings-panel')
  if (isComponentEnabled(component)) {
    return
  }
  const [widgets] = getData(WidgetsPlugin) as [Widget[]]
  if (widgets) {
    const index = widgets.findIndex(widget => widget.name === getComponentWidgetName(component))
    if (index !== -1) {
      widgets.splice(index, 1)
    }
  }
}
/** 已加载的组件可以用 name 检索其导出对象 */
const loadedComponents: Record<string, Record<string, any>> = {}
/** 获取已加载组件的导出内容
 * @param name 组件名称
 */
export const importComponent = <ComponentExportType>(
  name: string,
): Record<string, ComponentExportType> => {
  if (!(name in loadedComponents)) {
    throw new Error(`组件'${name}'未加载, 请确认拼写无误且组件已开启.`)
  }
  return loadedComponents[name]
}
/**
 * 加载单个组件
 * @param component 组件信息
 */
export const loadComponent = async (component: ComponentMetadata) => {
  let loading: Promise<void> | undefined
  const start = async () => {
    const { coreApis } = await import('@/core/core-apis')
    if (getGeneralSettings().devMode) {
      const { componentLoadTrace } = await import('@/core/performance/component-trace')
      await componentLoadTrace(component)
    }
    if (!isComponentEnabled(component)) {
      return
    }
    const context = {
      settings: getComponentSettings(component),
      metadata: component,
      coreApis,
    }
    const finish = startRuntimeWork('component-entry', component.name)
    let result: ReturnType<typeof component.entry>
    try {
      result = component.entry(context)
    } finally {
      finish()
    }
    const data = await result
    loadedComponents[component.name] = (data as any) || {}
    // A user can turn a feature off while its asynchronous entry is still loading.
    if (component.reload && component.unload && !isComponentEnabled(component)) {
      await component.unload()
      await removeWidget(component)
    } else if (component.widget) {
      await loadWidget(component)
    }
  }
  const load = () => {
    loading ??= start().finally(() => {
      loading = undefined
    })
    return loading
  }
  if (component.reload && component.unload) {
    addComponentListener(component.name, async (enable: boolean) => {
      if (component.configurable === false) {
        return
      }
      if (component.urlExclude && component.urlExclude.some(matchUrlPattern)) {
        return
      }
      if (component.urlInclude && component.urlInclude.every(lodash.negate(matchUrlPattern))) {
        return
      }
      try {
        if (component.name in loadedComponents) {
          if (enable && component.reload) {
            await component.reload()
            if (component.widget) {
              await loadWidget(component)
            }
          }
          if (!enable && component.unload) {
            try {
              await component.unload()
            } finally {
              await removeWidget(component)
            }
          }
        } else if (enable) {
          await load()
        }
      } catch (error) {
        recordRuntimeDiagnostic('component-failed', { phase: enable ? 'enable' : 'disable' }, true)
        console.error('功能切换失败', component.name, error)
      }
    })
  }
  if (isComponentEnabled(component)) {
    await load()
  }
}

const loadComponentStage = async (
  loader: (component: ComponentMetadata) => Promise<unknown>,
  message: string,
) => {
  const results = await Promise.allSettled(components.map(loader))
  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      const component = components[index]
      recordRuntimeDiagnostic(
        'component-failed',
        {
          phase: 'startup',
          ...(isBuiltInComponent(component.name) ? { feature: component.name } : {}),
        },
        true,
      )
      console.error(message, {
        componentName: components[index].name,
        error: result.reason,
      })
    }
  })
}

/** 加载所有用户组件的定义 (不运行) */
export const loadAllUserComponents = async () => {
  const { settings } = await import('@/core/settings')
  const { loadFeatureCode } = await import('@/core/external-input/load-feature-code')

  const loadUserComponent = (component: ComponentMetadata) => {
    components.push(component)
    componentsMap[component.name] = component
  }

  for (const [name, setting] of Object.entries(settings.userComponents)) {
    if (isBuiltInComponent(name)) {
      continue
    }
    const { code } = setting
    let metadata: ComponentMetadata
    try {
      metadata = loadFeatureCode(code) as ComponentMetadata
    } catch (e) {
      console.error('从代码加载用户组件失败。代码可能有语法错误或代码执行时有抛出值。', {
        componentName: name,
        error: e,
      })
      continue
    }
    if (!metadata || isBuiltInComponent(metadata.name) || metadata.name !== name) {
      console.warn(`[Bilibili Clear] 忽略名称不匹配或覆盖内置功能的组件: ${name}`)
      continue
    }
    loadUserComponent(metadata)
  }
}
/** 载入所有组件 */
export const loadAllComponents = async () => {
  const generalSettings = getGeneralSettings()
  const { loadAllPlugins } = await import('@/plugins/plugin')
  const loadComponents = () =>
    loadAllPlugins(components)
      .then(() => loadComponentStage(loadI18n, '加载组件 i18n 失败。'))
      .then(() => loadComponentStage(loadComponent, '加载组件失败。'))
      .then(async () => {
        if (generalSettings.devMode) {
          const { componentLoadTime, componentResolveTime } =
            await import('@/core/performance/component-trace')
          const { logStats } = await import('@/core/performance/stats')
          logStats('components block', componentLoadTime)
          logStats('components resolve', componentResolveTime)
        }
      })
  return new Promise((resolve, reject) => {
    if (generalSettings.scriptLoadingMode === LoadingMode.Delay) {
      fullyLoaded(() => loadComponents().then(resolve).catch(reject))
    } else if (generalSettings.scriptLoadingMode === LoadingMode.Race) {
      contentLoaded(() => loadComponents().then(resolve).catch(reject))
    }
  })
}

export * from './types'
export * from './define'
