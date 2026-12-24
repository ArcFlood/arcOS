const noWindowBreakpoints = {
  selector: ":matches(Literal[value=/(^|[\\s:])(sm|md|lg|xl|2xl):\\S/], TemplateElement[value.raw=/(^|[\\s:])(sm|md|lg|xl|2xl):\\S/])",
  message: 'Panels can be narrow in a wide window, so window breakpoints break them. Use arcrelay-fit-grid or flex-wrap.',
}
const iconsFromOneFile = { name: 'lucide-react', message: 'Export the icon from components/visual/icons.ts and import it from there.' }
const noTitleAttribute = {
  selector: 'JSXOpeningElement[name.name=/^[a-z]/] > JSXAttribute[name.name="title"]',
  message: 'A title never opens by keyboard. Use Tooltip or IconButton from components/visual.',
}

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
    // Every screen is converted to visuals: no title attributes and no window breakpoints anywhere in the renderer.
    files: ['src/renderer/**/*.tsx'],
    rules: {
      'no-restricted-syntax': ['error', noWindowBreakpoints, noTitleAttribute],
    },
  }, {
    files: ['src/**/*.{ts,tsx}'],
    excludedFiles: ['src/renderer/components/visual/icons.ts'],
    rules: {
      'no-restricted-imports': ['error', { paths: [iconsFromOneFile] }],
    },
  }, {
    // Services and stores stay free of React components. Rule options do not merge across overrides, so the icon ban is repeated.
    files: ['src/renderer/{services,stores}/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        paths: [iconsFromOneFile],
        patterns: [{ group: ['**/visual/StatusMark'], message: 'Import StatusState from components/visual/statusState.' }],
      }],
    },
  }],
}
