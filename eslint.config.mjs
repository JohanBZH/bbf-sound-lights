import { defineConfig } from 'eslint/config'
import tseslint from '@electron-toolkit/eslint-config-ts'
import eslintConfigPrettier from '@electron-toolkit/eslint-config-prettier'
import eslintPluginReact from 'eslint-plugin-react'
import eslintPluginReactHooks from 'eslint-plugin-react-hooks'
import eslintPluginReactRefresh from 'eslint-plugin-react-refresh'

export default defineConfig(
  {
    ignores: [
      'audio-input',
      '**/node_modules',
      '**/dist',
      '**/out',
      '.claude',
      '_bmad',
      '_bmad-output',
      'design-artifacts',
      'docs',
      // The web vote service: Go, and a few plain scripts with no build step.
      'polling-app',
      // Generated from the service's interface document (npm run gen:api).
      'src/shared/webVote/api.gen.ts'
    ]
  },
  tseslint.configs.recommended,
  eslintPluginReact.configs.flat.recommended,
  eslintPluginReact.configs.flat['jsx-runtime'],
  {
    settings: {
      react: {
        version: 'detect'
      }
    }
  },
  {
    files: ['**/*.{ts,tsx}'],
    plugins: {
      'react-hooks': eslintPluginReactHooks,
      'react-refresh': eslintPluginReactRefresh
    },
    rules: {
      ...eslintPluginReactHooks.configs.recommended.rules,
      ...eslintPluginReactRefresh.configs.vite.rules
    }
  },
  {
    // shadcn/ui-generated primitives (via `npx shadcn add ...`) -- left as the CLI produces
    // them so future `add`/upgrade re-runs stay a clean diff, rather than hand-polished to
    // this app's stricter rules (explicit return types, one-component-per-file for fast
    // refresh) the way the rest of the codebase is.
    files: ['src/renderer/src/components/ui/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/no-unused-vars': 'off',
      'react-refresh/only-export-components': 'off'
    }
  },
  eslintConfigPrettier
)
