/** @type {import('tailwindcss').Config} */

// Every colour is a CSS variable holding "R G B" channels (see app/globals.css),
// so `bg-ink/60`-style opacity modifiers keep working and the whole palette
// switches for dark mode without touching component classes.
const v = (name) => `rgb(var(--c-${name}) / <alpha-value>)`;

const scale = (hue) => ({
  50: v(`${hue}-50`),
  100: v(`${hue}-100`),
  200: v(`${hue}-200`),
  600: v(`${hue}-600`),
  700: v(`${hue}-700`),
  DEFAULT: v(`${hue}-600`),
});

module.exports = {
  content: ['./app/**/*.{js,jsx}', './components/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      colors: {
        ink: { DEFAULT: v('ink'), soft: v('ink-soft'), mute: v('ink-mute') },
        paper: { DEFAULT: v('paper'), card: v('paper-card'), tint: v('paper-tint'), raised: v('paper-raised') },
        edge: { DEFAULT: v('edge'), strong: v('edge-strong') },
        mint: scale('mint'),
        sky: scale('sky'),
        ember: scale('ember'),
        honey: scale('honey'),
        plum: scale('plum'),
        rose: scale('rose'),
        teal: scale('teal'),
        amber: scale('honey'),
        danger: { DEFAULT: v('danger'), soft: v('danger-soft') },
      },
      borderRadius: {
        xl: '0.75rem',
        '2xl': '1rem',
        '3xl': '1.25rem',
      },
      boxShadow: {
        card: '0 1px 2px rgb(var(--c-shadow) / 0.05), 0 1px 1px rgb(var(--c-shadow) / 0.03)',
        lift: '0 10px 30px -12px rgb(var(--c-shadow) / 0.25), 0 2px 6px rgb(var(--c-shadow) / 0.06)',
        pop: '0 24px 60px -20px rgb(var(--c-shadow) / 0.45)',
      },
      keyframes: {
        'pop-in': {
          from: { opacity: 0, transform: 'translateY(6px) scale(0.98)' },
          to: { opacity: 1, transform: 'translateY(0) scale(1)' },
        },
      },
      animation: {
        'pop-in': 'pop-in 0.18s cubic-bezier(0.2, 0.8, 0.2, 1)',
      },
    },
  },
  plugins: [],
};
