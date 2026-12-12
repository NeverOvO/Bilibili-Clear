import type { CompatVue, Component } from 'vue'

export type Executable<ReturnType = void> = () => ReturnType | Promise<ReturnType>
export type ExecutableWithParameter<Parameters extends any[] = never[], ReturnType = void> = (
  ...args: Parameters
) => ReturnType | Promise<ReturnType>

export type TestPattern = (string | RegExp)[]
export type ArrayContent<T> = T extends Array<infer R> ? R : T
export type VueComponent = Component | CompatVue
export type VueModule = VueComponent | { default: VueComponent }

type DescriptionInput = string | Executable<string>
export type I18nDescription =
  | DescriptionInput
  | { 'zh-CN': DescriptionInput; [key: string]: DescriptionInput }
export type WithName = {
  name: string
  displayName: string
}
