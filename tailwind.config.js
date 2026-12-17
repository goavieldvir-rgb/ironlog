const v = (name) => `rgb(var(--c-${name}) / <alpha-value>)`

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        // Every color is a CSS variable (index.css), so the light and dark
        // themes change the whole app from one place. Dark is the original.
        // One neutral ladder, separated by lightness instead of borders.
        ink: v('ink'),
        surface: v('surface'),
        surface2: v('surface2'),
        // A content card: a thin see-through material (solid when the phone
        // asks for less transparency). See the glass tokens in index.css.
        card: 'rgb(var(--c-card) / calc(<alpha-value> * var(--card-k)))',
        chalk: v('chalk'),
        chalkdim: v('chalkdim'),
        // Small secondary text that is a touch fainter than chalkdim in the dark
        // theme and the same as chalkdim in light (--dim-k), where fading it drops it
        // under 4.5:1.
        chalkfade: 'rgb(var(--c-chalkdim) / var(--dim-k))',
        line: v('line'),
        // Floating things (menus, toasts, the rest timer), a picked segment,
        // a button on a floating thing, and the blurred tab bar.
        raised: v('raised'),
        raised2: v('raised2'),
        raised3: v('raised3'),
        bar: v('bar'),
        track: v('track'),
        rowhover: v('rowhover'),
        // Quiet greys: labels, chevrons, resting chart bars.
        muted: v('muted'),
        muted2: v('muted2'),
        tablabel: v('tablabel'),
        faint: v('faint'),
        mutedbar: v('mutedbar'),
        off: v('off'),
        switchoff: v('switchoff'),
        // Behind a dialog: the page dimmed. Lighter in the light theme.
        veil: 'rgb(var(--c-veil) / calc(<alpha-value> * var(--veil-k)))',
        // A wash over whatever is underneath: white in dark, ink in light
        // (a little stronger there, where the same share reads fainter).
        overlay: 'rgb(var(--overlay) / calc(<alpha-value> * var(--overlay-k)))',
        // Text on a green or red fill, and a switch's knob: light in both.
        onfill: v('onfill'),
        knob: v('knob'),
        // The single accent. It lives in index.css as --accent so the whole
        // app changes colour from one place (src/theme.js mirrors it for charts).
        accent: 'rgb(var(--accent) / <alpha-value>)',
        accentsoft: 'rgb(var(--accent) / 0.14)',
        // brass was the old gold call-to-action colour; it now means "accent".
        brass: 'rgb(var(--accent) / <alpha-value>)',
        brasssoft: 'rgb(var(--accent) / 0.14)',
        // Text on an accent fill: dark, or white on a dark coach color.
        onaccent: 'rgb(var(--accent-fg) / <alpha-value>)',
        // iron is now strictly "danger": errors, delete, discard.
        iron: v('iron'),
        irontext: v('irontext'),
        ironbtn: v('ironbtn'),
        ironsoft: v('ironsoft'),
        // Categories are told apart by their words, not by colour.
        cardio: v('muted'),
        cardiotext: v('chalkdim'),
        cardiosoft: v('surface2'),
        good: v('good'),
        // good is too light for a light label (2.3:1); this one is 4.8:1.
        goodbtn: v('goodbtn'),
      },
      // Accent-colored words sit on the page background, so they use a shade
      // lifted to 4.5:1 (the same as the fill for the usual orange).
      textColor: {
        accent: 'rgb(var(--accent-text) / <alpha-value>)',
        brass: 'rgb(var(--accent-text) / <alpha-value>)',
      },
      fontFamily: {
        // One family. Geist for Latin and numbers, Plex Sans Hebrew for Hebrew.
        display: ['Geist', '"IBM Plex Sans Hebrew"', 'system-ui', 'sans-serif'],
        body: ['Geist', '"IBM Plex Sans Hebrew"', 'system-ui', 'sans-serif'],
        mono: ['Geist', '"IBM Plex Sans Hebrew"', 'system-ui', 'sans-serif'],
      },
      letterSpacing: {
        widest2: '0',
      },
      keyframes: {
        sheet: { from: { transform: 'translateY(16px)', opacity: '0' }, to: { transform: 'none', opacity: '1' } },
        toast: { from: { transform: 'translateY(-12px) scale(0.98)', opacity: '0' }, to: { transform: 'none', opacity: '1' } },
      },
      animation: {
        sheet: 'sheet 500ms cubic-bezier(0.32, 0.72, 0, 1)',
        toast: 'toast 260ms cubic-bezier(0.23, 1, 0.32, 1)',
      },
    },
  },
  plugins: [],
}
