import { registerAndGetData } from '@/plugins/data'
import { getExportSettingsFilename } from '../utils'

export interface AboutPageAction {
  icon: string
  iconSize?: number
  disabled?: boolean
  name: string
  displayName: string
  actionName?: string
  run: (event?: MouseEvent) => void | Promise<void>
}

export const builtInActions: AboutPageAction[] = [
  {
    icon: 'mdi-inbox-arrow-up-outline',
    name: 'exportSettings',
    displayName: '导出设置',
    actionName: 'Export Settings',
    run: async () => {
      const { settings } = await import('@/core/settings')
      const { DownloadPackage } = await import('@/core/download')
      const fileName = await getExportSettingsFilename()
      DownloadPackage.single(`${fileName}.json`, JSON.stringify(settings, undefined, 2))
    },
  },
  {
    icon: 'mdi-inbox-arrow-down-outline',
    name: 'importSettings',
    displayName: '导入设置',
    actionName: 'Import Settings',
    run: async () => {
      const { logError } = await import('@/core/utils/log')
      const { pickFile } = await import('@/core/file-picker')
      const { Toast } = await import('@/core/toast')
      const files = await pickFile({
        accept: '*.json',
      })
      if (files.length === 0) {
        return
      }
      const [file] = files
      try {
        const { stageSettingsImport } = await import('@/core/settings/read')
        if (file.size > 64 * 1024 * 1024) {
          throw new Error('设置文件超过 64 MiB，请使用设置面板导出的文件。')
        }
        let importedSettings: unknown
        try {
          importedSettings = JSON.parse((await file.text()).replace(/^\uFEFF/, ''))
        } catch {
          throw new Error('设置文件不是有效的 JSON，现有配置未改动。')
        }
        stageSettingsImport(importedSettings)
        Toast.success('设置已接收，正在刷新页面应用...', '导入设置')
        window.location.reload()
      } catch (error) {
        logError(error)
      }
    },
  },
  {
    name: 'restoreBundledSwitches',
    displayName: '恢复默认开关',
    icon: 'mdi-restore',
    run: async () => {
      const { distributionComponents } = await import('@/components/distribution-components')
      const { defaultSettings, getComponentSettings } = await import('@/core/settings')
      const { canPersistSettingsGroup } = await import('@/core/settings/read')
      const { Toast } = await import('@/core/toast')
      if (!canPersistSettingsGroup()) {
        Toast.error('当前设置无法保存，请先检查存储状态。', '恢复默认开关')
        return
      }
      const changes = distributionComponents.filter(
        component =>
          component.configurable !== false &&
          getComponentSettings(component).enabled !==
            defaultSettings.components[component.name].enabled,
      )
      if (!changes.length) {
        Toast.info('内置开关已是默认状态。', '恢复默认开关', 3000)
        return
      }
      if (
        !window.confirm(
          '恢复 ' +
            changes.length +
            ' 项内置功能开关并刷新页面？将保留首页模式、详细选项、扩展和观看记录。',
        )
      ) {
        return
      }
      const { settings } = await import('@/core/settings')
      const { stageSettingsImport } = await import('@/core/settings/read')
      try {
        const next = lodash.cloneDeep(settings)
        changes.forEach(({ name }) => {
          next.components[name].enabled = defaultSettings.components[name].enabled
        })
        stageSettingsImport(next)
        window.location.reload()
      } catch {
        Toast.error('未能保存，请检查脚本管理器的存储权限后重试。', '恢复默认开关')
      }
    },
  },
]
export const [aboutPageActions] = registerAndGetData('settingsPanel.about.actions', builtInActions)
