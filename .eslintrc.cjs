module.exports = {
  root: true,
  env: { browser: true, es2020: true },
  extends: [
    'eslint:recommended',
    'plugin:@typescript-eslint/recommended',
    'plugin:react-hooks/recommended',
  ],
  ignorePatterns: ['dist', 'dist-electron', '.eslintrc.cjs'],
  parser: '@typescript-eslint/parser',
  plugins: ['react-refresh'],
  rules: {
    'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
    'no-restricted-globals': ['error', {
      name: 'prompt',
      message: 'Electron does not support prompt(). Use an in-app form, as NameForm in WorkspaceTopBar does.',
    }],
    'no-restricted-properties': ['error', {
      object: 'window',
      property: 'prompt',
      message: 'Electron does not support window.prompt(). Use an in-app form, as NameForm in WorkspaceTopBar does.',
    }],
  },
  overrides: [{
    files: ['src/renderer/components/workspace/*.tsx', 'src/renderer/components/cost/*.tsx'],
    rules: {
      'no-restricted-syntax': ['error', {
        selector: ":matches(Literal[value=/(^|[\\s:])(sm|md|lg|xl|2xl):\\S/], TemplateElement[value.raw=/(^|[\\s:])(sm|md|lg|xl|2xl):\\S/])",
        message: 'Panels can be narrow in a wide window, so window breakpoints break them. Use arcos-fit-grid or flex-wrap.',
      }],
    },
  }],
}
