import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

/** Consistency rules shared by every JavaScript/TypeScript file. */
const consistencyRules = {
  eqeqeq: ['error', 'always'],
  curly: ['error', 'all'],
  'no-console': 'error',
  'no-var': 'error',
  'object-shorthand': 'error',
  'prefer-const': 'error',
  'prefer-template': 'error',
  'no-else-return': 'error',
  'no-nested-ternary': 'error',
};

/** Size and complexity limits for application code (src/, public/js/). */
const sizeRules = {
  complexity: ['error', 8],
  'max-depth': ['error', 3],
  'max-params': ['error', 5],
  'max-statements': ['error', 20],
  'max-nested-callbacks': ['error', 3],
  'max-lines': ['error', { max: 300, skipBlankLines: true, skipComments: true }],
  'max-lines-per-function': ['error', { max: 50, skipBlankLines: true, skipComments: true }],
};

/** Numbers must be named constants, except the obvious ones. */
const magicNumberOptions = { ignore: [-1, 0, 1, 2], ignoreArrayIndexes: true, ignoreDefaultValues: true };

export default tseslint.config(
  { ignores: ['dist/**', 'coverage/**', 'node_modules/**', '.wrangler/**'] },
  js.configs.recommended,
  {
    // TypeScript: type-aware strict + stylistic presets.
    files: ['src/**/*.ts', 'tests/**/*.ts'],
    extends: [...tseslint.configs.strictTypeChecked, ...tseslint.configs.stylisticTypeChecked],
    languageOptions: {
      globals: globals.node,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      ...consistencyRules,
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
    },
  },
  {
    files: ['src/**/*.ts'],
    rules: {
      ...sizeRules,
      '@typescript-eslint/explicit-module-boundary-types': 'error',
      '@typescript-eslint/no-magic-numbers': [
        'error',
        {
          ...magicNumberOptions,
          ignoreEnums: true,
          ignoreNumericLiteralTypes: true,
          ignoreReadonlyClassProperties: true,
        },
      ],
    },
  },
  {
    // Tests: literal expected values and long describe blocks are clearer than constants and splits.
    files: ['tests/**/*.ts'],
    rules: {
      complexity: ['error', 8],
      'max-depth': ['error', 3],
      'max-lines': ['error', { max: 500, skipBlankLines: true, skipComments: true }],
    },
  },
  {
    // Browser modules: plain JavaScript, type-checked through JSDoc (tsconfig.frontend.json).
    files: ['public/js/**/*.js'],
    languageOptions: { globals: globals.browser, sourceType: 'module' },
    rules: {
      ...consistencyRules,
      ...sizeRules,
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-magic-numbers': ['error', magicNumberOptions],
    },
  },
  {
    // Tool configuration files are plain modules outside both TypeScript projects.
    files: ['*.config.js', '*.config.ts'],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { globals: globals.node },
  },
);
