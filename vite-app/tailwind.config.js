/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Space Grotesk', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
        landing: ['Inter', 'Segoe UI', 'system-ui', 'sans-serif'],
        serif: ['Instrument Serif', 'Georgia', 'serif'],
      },
      colors: {
        bg:       '#030712',
        surface:  '#0f172a',
        surface2: '#1e293b',
        surface3: '#334155',
        accent:   '#6366f1',
        accent2:  '#8b5cf6',
        // DSP brand palette (digitalservicesprogram.com) — used by the public
        // landing page only; the dashboard keeps the colours above.
        dsp: {
          ink:     '#0e1116',
          ink1:    '#0f1528',
          panel:   '#141b33',
          panel2:  '#1a2240',
          navy:    '#17204a',
          text:    '#e9edf8',
          soft:    '#c9d6ec',
          muted:   '#969fbb',
          gold:    '#ffc34d',
          golddeep:'#e5a12c',
          accent:  '#c15f3c',
          tint:    '#e5a488',
          mint:    '#54e6c0',
        },
      },
      animation: {
        'fade-in':    'fadeIn 0.3s ease both',
        'slide-in':   'slideIn 0.3s ease both',
        'pulse-slow': 'pulse 3s infinite',
      },
      keyframes: {
        fadeIn:  { from: { opacity: '0', transform: 'translateY(8px)' }, to: { opacity: '1', transform: 'translateY(0)' } },
        slideIn: { from: { opacity: '0', transform: 'translateX(-12px)' }, to: { opacity: '1', transform: 'translateX(0)' } },
      },
    },
  },
  plugins: [],
};
