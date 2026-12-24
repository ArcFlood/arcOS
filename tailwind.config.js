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
        background: themeColor('--arcrelay-bg-0'),
        surface: themeColor('--arcrelay-bg-2'),
        'surface-elevated': themeColor('--arcrelay-bg-3'),
        border: themeColor('--arcrelay-line'),
        text: themeColor('--arcrelay-text'),
        'text-muted': themeColor('--arcrelay-text-muted'),
        accent: themeColor('--arcrelay-accent'),
        'accent-hover': themeColor('--arcrelay-accent-strong'),
        'arc-accent': themeColor('--arcrelay-accent-strong'),
        'arc-hover': themeColor('--arcrelay-accent-strong'),
        'haiku-accent': themeColor('--arcrelay-accent-secondary'),
        success: themeColor('--arcrelay-success'),
        warning: themeColor('--arcrelay-warning'),
        danger: themeColor('--arcrelay-danger'),
        busy: themeColor('--arcrelay-busy'),
      },
      fontFamily: {
        sans: ['var(--arcrelay-font-sans)'],
        mono: ['JetBrains Mono', 'Fira Code', 'monospace'],
      },
    },
  },
  plugins: [],
}
