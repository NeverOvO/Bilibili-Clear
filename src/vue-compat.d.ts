import type { CompatVue } from 'vue'

// Webpack aliases vue to the migration runtime. Only legacy modules use its constructor.
declare module 'vue' {
  const Vue: CompatVue
  export default Vue
}
