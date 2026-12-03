// Sigmere Tailwind preset v1.0. Usage: presets: [require('./tailwind.preset.js')]
module.exports = {
  theme: {
    extend: {
      colors: {
        sg: {
          ink: '#0F1A1C', 'ink-2': '#2E3A40', muted: '#55606A',
          paper: '#F5F6F3', surface: '#FFFFFF', line: '#E2E5E1', 'line-soft': '#EEF0EC',
          signal: '#0B6B58', 'signal-deep': '#084C3F', 'signal-tint': '#E3F2EE', glow: '#3FBF9B',
          'reflection-1': '#7FB8A9', 'reflection-2': '#C3DDD6',
          leak: '#D9822B', 'leak-text': '#8A4A0B', 'leak-tint': '#FDF3E7', danger: '#B42318',
        },
      },
      fontFamily: {
        display: ['"Space Grotesk"', 'system-ui', 'sans-serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      borderRadius: { control: '8px', button: '10px', card: '14px' },
      fontSize: { hero: ['88px', { lineHeight: '1', letterSpacing: '-2px' }] },
    },
  },
};
