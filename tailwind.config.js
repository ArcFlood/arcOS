// Tailwind cannot add opacity to a plain CSS variable: it silently drops classes such as bg-danger/10.
const themeColor = (name) =>
  `color-mix(in srgb, var(${name}) calc(<alpha-value> * 100%), transparent)`

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/renderer/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        background: themeColor('--arcos-bg-0'),
        surface: themeColor('--arcos-bg-2'),
        'surface-elevated': themeColor('--arcos-bg-3'),
        border: themeColor('--arcos-line'),
        text: themeColor('--arcos-text'),
        'text-muted': themeColor('--arcos-text-muted'),
        accent: themeColor('--arcos-accent'),
        'accent-hover': themeColor('--arcos-accent-strong'),
        'arc-accent': themeColor('--arcos-accent-strong'),
        'arc-hover': themeColor('--arcos-accent-strong'),
        'haiku-accent': themeColor('--arcos-accent-secondary'),
        success: themeColor('--arcos-success'),
        warning: themeColor('--arcos-warning'),
        danger: themeColor('--arcos-danger'),
        busy: themeColor('--arcos-busy'),
      },
      fontFamily: {
        sans: ['var(--arcos-font-sans)'],
        mono: ['JetBrains Mono', 'Fira Code', 'monospace'],
      },
    },
  },
  plugins: [],
}
