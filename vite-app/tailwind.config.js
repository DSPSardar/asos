/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'Segoe UI', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
        landing: ['Inter', 'Segoe UI', 'system-ui', 'sans-serif'],
        serif: ['Instrument Serif', 'Georgia', 'serif'],
      },
      colors: {
        // App-wide tokens, in the DSP scheme (digitalservicesprogram.com):
        // navy page, ink panels, terracotta accent.
        bg:       '#0b1f36',  // page background (DSP hero base)
        surface:  '#161b24',  // panels (--t-ink-2)
        surface2: '#1f2a3d',
        surface3: '#33415c',
        accent:   '#b0522f',  // --t-accent
        accent2:  '#c15f3c',  // --t-accent-bright

        // The app's pages are written with Tailwind's indigo / violet / slate
        // classes. Redefining those three palettes here re-skins every page
        // in one place: indigo and violet become the DSP terracotta family,
        // slate becomes the DSP navy-tinted neutrals. 300–400 are the tint
        // (#e5a488), which DSP uses for accent text on dark; 600 is the
        // button colour.
        indigo: {
          50: '#fbe9e0', 100: '#f6d5c5', 200: '#efc0aa', 300: '#ebb198', 400: '#e5a488',
          500: '#c15f3c', 600: '#b0522f', 700: '#9e4526', 800: '#8c3a28', 900: '#6f2d1f', 950: '#4a1d14',
        },
        violet: {
          50: '#fbe9e0', 100: '#f6d5c5', 200: '#efc0aa', 300: '#ebb198', 400: '#e5a488',
          500: '#c15f3c', 600: '#b0522f', 700: '#9e4526', 800: '#8c3a28', 900: '#6f2d1f', 950: '#4a1d14',
        },
        slate: {
          50: '#f4f7fc', 100: '#e9edf8', 200: '#dde6f5', 300: '#c9d6ec', 400: '#9fb0ce',
          500: '#7f93b5', 600: '#5a6b8c', 700: '#33415c', 800: '#1f2a3d', 900: '#161b24', 950: '#0e1116',
        },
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
