const noWindowBreakpoints = {
  selector: ":matches(Literal[value=/(^|[\\s:])(sm|md|lg|xl|2xl):\\S/], TemplateElement[value.raw=/(^|[\\s:])(sm|md|lg|xl|2xl):\\S/])",
  message: 'Panels can be narrow in a wide window, so window breakpoints break them. Use arcos-fit-grid or flex-wrap.',
}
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
    files: ['src/renderer/components/workspace/*.tsx', 'src/renderer/components/cost/*.tsx'],
    rules: {
      'no-restricted-syntax': ['error', noWindowBreakpoints],
    },
  }, {
    // Screens already converted to visuals. Add each one here as it is converted.
    files: ['src/renderer/components/visual/*.tsx', 'src/renderer/components/services/*.tsx', 'src/renderer/components/workspace/ServicePanel.tsx',
      'src/renderer/components/workspace/{HealthStrip,WorkspaceTopBar,DetachedPanelWindow,RoutingPanel,TracePanel}.tsx',
      'src/renderer/components/{ChatArea,MessageInput}.tsx', 'src/renderer/components/messages/*.tsx', 'src/renderer/utils/routing.ts'],
    rules: {
      'no-restricted-syntax': ['error', noWindowBreakpoints, noTitleAttribute],
    },
  }, {
    files: ['src/**/*.{ts,tsx}'],
    excludedFiles: ['src/renderer/components/visual/icons.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        paths: [{ name: 'lucide-react', message: 'Export the icon from components/visual/icons.ts and import it from there.' }],
      }],
    },
  }],
}
