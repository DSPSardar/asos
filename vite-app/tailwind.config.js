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
        // DSP brand palette — exact values from the digitalservicesprogram.com
        // stylesheet (:root --t-* variables). Used by the public landing and
        // legal pages only; the dashboard keeps the colours above.
        dsp: {
          ink:        '#0e1116',  // --t-ink (band-ink)
          ink2:       '#161b24',  // --t-ink-2 (dark panels)
          navy:       '#17204a',  // --t-navy
          navydeep:   '#0e2a47',  // --t-navy-deep (band-dark, hero top)
          navybase:   '#0b1f36',  // hero gradient bottom
          navysoft:   '#3a4370',  // --t-navy-soft (text on paper)
          paper:      '#faf8f5',  // --t-paper (header)
          paper2:     '#f3f0ea',  // --t-paper-2
          line:       '#e5e1da',  // --t-line (borders on paper)
          accent:     '#b0522f',  // --t-accent (primary button)
          accentdeep: '#9e4526',  // --t-accent-deep (button hover)
          accentbright:'#c15f3c', // --t-accent-bright
          tint:       '#e5a488',  // --t-accent-tint (italic emphasis)
          text:       '#e9edf8',
          soft:       '#c9d6ec',  // hero sub-copy
          muted:      '#9fb0ce',  // --t-muted-dark
          live:       '#3dbe8b',  // --t-live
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
