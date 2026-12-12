import { settingsInternalState } from './internal-state'
import { Property, ValueChangeListener } from './types'
import { canPersistSettingsGroup } from './read'

export const registeredListeners = new Map<string, ValueChangeListener[]>()
let pendingGroups: Set<string> | undefined

/** Group synchronous default initialization without delaying listeners or ordinary user edits. */
export const batchSettingsWrites = (update: () => void) => {
  if (pendingGroups) {
    update()
    return
  }
  const changed = new Set<string>()
  pendingGroups = changed
  try {
    update()
  } finally {
    pendingGroups = undefined
    for (const key of changed) {
      if (canPersistSettingsGroup()) {
        try {
          GM_setValue(key, settingsInternalState.internalSettings[key])
        } catch (error) {
          console.error(`内置功能的默认设置未能写入 ${key}，仅在当前页面生效。`, error)
        }
      }
    }
  }
}

export const settingsChangedHandler = (
  value: any,
  oldValue: any,
  prop: Property,
  propPath: Property[] = [],
) => {
  if (settingsInternalState.settingsLoaded) {
    if (canPersistSettingsGroup()) {
      const key = prop.toString()
      if (pendingGroups) {
        pendingGroups.add(key)
      } else {
        GM_setValue(key, settingsInternalState.internalSettings[key])
      }
    }
    const path = propPath.join('.')
    // 如果父级是普通对象或数组也会通知, 但没有旧值
    if (propPath.length > 1) {
      const parentPath = propPath.slice(0, propPath.length - 1).join('.')
      const parent = lodash.get(settingsInternalState.internalSettings, parentPath)
      const notifyParent = Array.isArray(parent) || lodash.isPlainObject(parent)
      if (notifyParent) {
        const handlers = registeredListeners.get(parentPath)
        handlers?.forEach(h => h(parent, null, prop, propPath))
      }
    }
    const handlers = registeredListeners.get(path)
    handlers?.forEach(h => h(value, oldValue, prop, propPath))
  }
}
