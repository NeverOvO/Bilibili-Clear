import { registerAndGetData } from '@/plugins/data'
import { categories, settingsGroups } from './categories'
import type { ComponentTag, ComponentMetadata } from '../types'

export interface SettingsTagFilterContext {
  components: ComponentMetadata[]
  renderedComponents: ComponentMetadata[]
}
export interface SettingsTag extends ComponentTag {
  count: number
  filter: (components: ComponentMetadata[]) => ComponentMetadata[]
}
export type SettingsTagFunction = (context: SettingsTagFilterContext) => SettingsTag | SettingsTag[]
export type TagFilter = SettingsTag | SettingsTagFunction
const builtInTagFilters: TagFilter[] = categories.map(({ name, displayName, icon }, order) => {
  const filter = (items: ComponentMetadata[]) =>
    settingsGroups(name, items).flatMap(group => group.items)
  return ({ renderedComponents }: SettingsTagFilterContext) => ({
    name,
    displayName,
    icon,
    order,
    color: 'inherit',
    count: filter(renderedComponents).length,
    filter,
  })
})
export const [tagFilters] = registerAndGetData('settingsPanel.tagFilters', builtInTagFilters)
