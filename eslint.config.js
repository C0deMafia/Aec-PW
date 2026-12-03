import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

/** Size and complexity limits shared by server and browser code. */
const qualityRules = {
  eqeqeq: ['error', 'always'],
  'no-console': 'error',
  complexity: ['error', 12],
  'max-depth': ['error', 3],
  'max-params': ['error', 5],
  'max-lines': ['error', { max: 300, skipBlankLines: true, skipComments: true }],
  'prefer-const': 'error',
  'no-else-return': 'error',
};

export default tseslint.config(
  { ignores: ['dist/**', 'coverage/**', 'node_modules/**', '.wrangler/**'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    files: ['src/**/*.ts', 'tests/**/*.ts'],
    languageOptions: { globals: globals.node },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      eqeqeq: ['error', 'always'],
      'no-console': 'error',
      ...qualityRules,
    },
  },
  {
    // Tests are allowed to be long: one file per module under test.
    files: ['tests/**/*.ts'],
    rules: { 'max-lines': 'off' },
  },
  {
    // Browser modules: plain JavaScript, type-checked through JSDoc (tsconfig.frontend.json).
    files: ['public/js/**/*.js'],
    languageOptions: { globals: globals.browser, sourceType: 'module' },
    rules: {
      eqeqeq: ['error', 'always'],
      'no-console': 'error',
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      complexity: ['error', 12],
      'max-depth': ['error', 3],
      'max-params': ['error', 5],
      'max-lines': ['error', { max: 300, skipBlankLines: true, skipComments: true }],
      'prefer-const': 'error',
      'no-else-return': 'error',
      'no-var': 'error',
      'object-shorthand': 'error',
    },
  },
);
