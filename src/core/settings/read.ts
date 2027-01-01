import manifest from '@/core/distribution-manifest.json'
import {
  mergeSettingsDefaults,
  migrateSettings,
  settingsStorageKeys,
  validateSettingsExport,
} from './transfer.mjs'
import type { Property, Settings } from './types'

/** Import is staged in one storage write, and consumed before any feature code is loaded. */
export const pendingSettingsImportKey = 'clearPendingSettingsImport'
const invalidStoredGroups = new Set<string>()
let consumingImport = false
let needsMigrationJournal = false
let persistenceFailed = false
let changedGroups: Set<string> | undefined

// Migration moves records between groups, so partial persistence could otherwise lose data.
export const canPersistSettingsGroup = () => !persistenceFailed && invalidStoredGroups.size === 0

export interface SettingsEdit {
  path: Property[]
  previous: unknown
}

// Object replacements (e.g. a complete options object) can carry stale sibling values.
// Only replay the local changes. A list is an ordered choice, not a map of independent keys.
const mergeEdit = (latest: any, previous: any, next: any): any => {
  if (![latest, previous, next].every(value => lodash.isPlainObject(value))) {
    return next
  }
  const result = { ...latest }
  for (const name of new Set([...Object.keys(previous), ...Object.keys(next)])) {
    if (!Object.prototype.hasOwnProperty.call(next, name)) {
      delete result[name]
    } else if (!lodash.isEqual(previous[name], next[name])) {
      result[name] = mergeEdit(latest[name], previous[name], next[name])
    }
  }
  return result
}

export const persistSettingsEdits = (
  key: string,
  local: any,
  edits: SettingsEdit[],
  defaultsOnly = false,
) => {
  if (
    !canPersistSettingsGroup() ||
    GM_getValue(pendingSettingsImportKey, undefined) !== undefined
  ) {
    return
  }
  if (GM_getValue('schemaVersion', 0) > manifest.schemaVersion) {
    return
  }
  let latest = GM_getValue<any>(key, undefined)
  if (latest === undefined) {
    GM_setValue(key, local)
    return
  }
  try {
    validateSettingsExport({ [key]: latest }, { partial: true })
  } catch (error) {
    invalidStoredGroups.add(key)
    console.error(`已暂用 ${key} 的默认设置，原存储未改写。`, error)
    return
  }
  for (const { path, previous } of edits) {
    if (path.some(name => ['__proto__', 'prototype', 'constructor'].includes(String(name)))) {
      continue
    }
    if (!path.length) {
      latest = defaultsOnly
        ? mergeSettingsDefaults(latest, local)
        : mergeEdit(latest, previous, local)
      continue
    }
    const arrayIndex = path.findIndex((_, i) =>
      Array.isArray(i ? lodash.get(local, path.slice(0, i)) : local),
    )
    const target = arrayIndex < 0 ? path : path.slice(0, arrayIndex)
    if (defaultsOnly && previous === undefined && lodash.has(latest, target)) {
      continue
    }
    // Do not re-create a component removed in a different tab from a stale nested edit.
    if (target.length > 1 && !lodash.has(latest, target.slice(0, -1))) {
      continue
    }
    if (!lodash.has(local, target)) {
      lodash.unset(latest, target)
    } else {
      const next = lodash.get(local, target)
      lodash.set(latest, target, mergeEdit(lodash.get(latest, target), previous, next))
    }
  }
  GM_setValue(key, latest)
}

export const mergeValue = (gmValue: any, currentValue: any) =>
  mergeSettingsDefaults(gmValue, currentValue)

export const readSettings = (defaults: Settings): Settings => {
  const pendingImport = GM_getValue(pendingSettingsImportKey, undefined)
  let saved: Partial<Settings> = {}
  if (pendingImport !== undefined) {
    try {
      validateSettingsExport(pendingImport)
      saved = migrateSettings(pendingImport, manifest)
      consumingImport = true
    } catch (error) {
      console.error('未应用无效的设置导入，现有配置保持不变。', error)
      GM_deleteValue(pendingSettingsImportKey)
    }
  }
  if (!consumingImport) {
    for (const key of settingsStorageKeys) {
      const value = GM_getValue(key, undefined)
      if (value === undefined) {
        continue
      }
      try {
        validateSettingsExport({ [key]: value }, { partial: true })
        saved[key] = value
      } catch (error) {
        // Keep invalid persisted data intact; use defaults for this session so the settings UI works.
        invalidStoredGroups.add(key)
        console.error(`已暂用 ${key} 的默认设置，原存储未改写。`, error)
      }
    }
    if ((saved.schemaVersion ?? 0) > manifest.schemaVersion) {
      settingsStorageKeys.forEach(key => invalidStoredGroups.add(key))
      console.error('已有设置来自更新版本；本次使用默认设置，原存储未改写。请更新 Bilibili Clear。')
      return mergeSettingsDefaults(undefined, defaults)
    }
    const migrated = migrateSettings(saved, manifest)
    // Ignore object key order. Don't serialize entire user scripts and styles again on startup.
    needsMigrationJournal = !lodash.isEqual(saved, migrated)
    saved = migrated
  }
  const merged = mergeSettingsDefaults(saved, defaults)
  // Staged imports and cross-group migrations must still write the complete snapshot.
  changedGroups =
    consumingImport || needsMigrationJournal
      ? undefined
      : new Set(settingsStorageKeys.filter(key => !lodash.isEqual(saved[key], merged[key])))
  return merged
}

export const persistInitialSettings = (settings: Settings) => {
  if (persistenceFailed) {
    return
  }
  if (invalidStoredGroups.size > 0) {
    import('@/core/toast')
      .then(({ Toast }) => {
        Toast.error(
          '旧配置格式异常，当前设置仅在本页临时生效，原数据未改写。请在关于面板导入有效的设置文件。',
          '设置恢复',
        )
      })
      .catch(error => console.error('设置恢复提示加载失败', error))
    return
  }
  try {
    if (needsMigrationJournal) {
      // Normal upgrades can move user features into built-in groups too. Journal
      // the complete result before removing their old records, just like an import.
      const snapshot = Object.fromEntries(settingsStorageKeys.map(key => [key, settings[key]]))
      GM_setValue(pendingSettingsImportKey, snapshot)
    }
    for (const key of settingsStorageKeys) {
      if (!canPersistSettingsGroup() || (changedGroups && !changedGroups.has(key))) {
        continue
      }
      if (consumingImport || needsMigrationJournal) {
        GM_setValue(key, settings[key])
      } else {
        // Another tab may have saved an explicit choice during initialization.
        persistSettingsEdits(key, settings[key], [{ path: [], previous: undefined }], true)
      }
    }
    if (consumingImport || needsMigrationJournal) {
      GM_deleteValue(pendingSettingsImportKey)
    }
  } catch (error) {
    // Do not allow later reactive writes to overwrite an interrupted migration.
    // The pending snapshot remains authoritative on the next startup.
    persistenceFailed = true
    console.error('设置存储未完成，请检查脚本管理器的存储权限。', error)
  }
}

export const stageSettingsImport = (input: unknown) => {
  validateSettingsExport(input)
  const migrated = migrateSettings(input as Settings, manifest)
  GM_setValue(pendingSettingsImportKey, migrated)
}
