import js from '@eslint/js';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig([
  globalIgnores([
    '**/dist/',
    '**/.next/',
    '**/.pnpm-store/',
    '**/next-env.d.ts',
    'apps/api/src/generated/',
    'coverage/',
    'work/',
    'outputs/',
  ]),
  {
    files: ['**/*.{js,mjs,cjs,ts,tsx}'],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.recommended],
  },
  {
    files: ['apps/web/**/*.{js,mjs,ts,tsx}'],
    extends: [nextVitals, nextTypescript],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    settings: { next: { rootDir: 'apps/web/' } },
  },
]);
