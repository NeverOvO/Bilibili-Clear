import { settingsInternalState } from './internal-state'
import { Property, ValueChangeListener } from './types'
import { canPersistSettingsGroup, persistSettingsEdits, type SettingsEdit } from './read'

export const registeredListeners = new Map<string, ValueChangeListener[]>()
let pendingGroups: Map<string, SettingsEdit[]> | undefined

/** Group synchronous default initialization without delaying listeners or ordinary user edits. */
export const batchSettingsWrites = (update: () => void) => {
  if (pendingGroups) {
    update()
    return
  }
  const changed = new Map<string, SettingsEdit[]>()
  pendingGroups = changed
  try {
    update()
  } finally {
    pendingGroups = undefined
    for (const [key, edits] of changed) {
      if (canPersistSettingsGroup()) {
        try {
          persistSettingsEdits(key, settingsInternalState.internalSettings[key], edits, true)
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
      const edit = { path: propPath.slice(1), previous: oldValue }
      if (pendingGroups) {
        const edits = pendingGroups.get(key) ?? []
        edits.push(edit)
        pendingGroups.set(key, edits)
      } else {
        persistSettingsEdits(key, settingsInternalState.internalSettings[key], [edit])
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
