import { defineConfig, globalIgnores } from 'eslint/config'
import js from '@eslint/js'
import ts from '@typescript-eslint/eslint-plugin'
import tsParser from '@typescript-eslint/parser'
import { importX } from 'eslint-plugin-import-x'
import prettier from 'eslint-plugin-prettier/recommended'
import vue from 'eslint-plugin-vue'
import globals from 'globals'
import vueParser from 'vue-eslint-parser'

const migrated = [
  'registry/lib/components/style/clear-home/**/*.vue',
  'src/components/settings-panel/WidgetBoundary.vue',
  'registry/lib/components/style/custom-font-family/extra-options/SwitchOptionsMin.vue',
  'registry/lib/components/utils/comments/content-replace/settings/ExtraOptions.vue',
]

export default defineConfig([
  globalIgnores(['**/dist/**', '**/packages/**', '**/typings/**', 'dev/**']),
  js.configs.recommended,
  {
    files: ['**/*.{ts,vue}'],
    extends: [ts.configs['flat/recommended']],
  },
  {
    files: ['**/*.vue'],
    ignores: migrated,
    extends: [vue.configs['flat/vue2-recommended']],
  },
  {
    files: migrated,
    extends: [vue.configs['flat/recommended']],
  },
  {
    files: ['**/*.vue'],
    languageOptions: { parser: vueParser, parserOptions: { parser: tsParser } },
    rules: {
      'vue/multi-word-component-names': 'off',
      'vue/no-v-html': 'off',
      'vue/require-prop-types': 'off',
      'vue/one-component-per-file': 'off',
    },
  },
  {
    files: ['**/*.{ts,vue}'],
    rules: {
      'no-unused-vars': 'off',
      'no-undef': 'off',
      'no-redeclare': 'off',
      '@typescript-eslint/no-unused-vars': 'error',
      '@typescript-eslint/no-shadow': ['error', { builtinGlobals: false }],
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-use-before-define': 'error',
      '@typescript-eslint/no-redeclare': 'error',
      '@typescript-eslint/naming-convention': [
        'error',
        { selector: 'enumMember', format: ['PascalCase'] },
      ],
    },
  },
  {
    plugins: { import: importX },
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    rules: {
      'import/no-default-export': 'error',
      'import/no-duplicates': 'error',
      'import/first': 'error',
      'import/no-self-import': 'error',
      'import/no-dynamic-require': 'error',
      'no-useless-escape': 'off',
      'no-empty-function': ['error', { allow: ['constructors'] }],
      'no-return-assign': ['error', 'except-parens'],
      radix: ['error', 'always'],
      // Mutually dependent cleanup callbacks read these bindings before initialization.
      'prefer-const': ['error', { ignoreReadBeforeAssign: true }],
      'prefer-destructuring': [
        'error',
        {
          VariableDeclarator: { array: false, object: true },
          AssignmentExpression: { array: false, object: false },
        },
      ],
      curly: ['error', 'all'],
    },
  },
  {
    files: ['**/*.vue', '**/*.d.ts', 'webpack/**/*.ts', 'registry/webpack/**/*.ts', '*.config.mjs'],
    rules: { 'import/no-default-export': 'off' },
  },
  prettier,
])
