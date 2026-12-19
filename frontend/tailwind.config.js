/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'Geist', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      colors: {
        nexus: {
          bg: '#050507',
          sidebar: '#101014',
          surface: '#121218',
          subtle: '#17171F',
          card: '#1B1B24',
          border: 'rgba(255, 255, 255, 0.08)',
          text: '#F4F4F8',
          muted: '#9393A8',
          violet: '#9D5CFF',
          violetHover: '#8A44F5',
          indigo: '#5367FF',
          ice: '#42D9FF',
          violetSoft: 'rgba(157, 92, 255, 0.14)',
        },
      },
      boxShadow: {
        'nexus-xs': '0 1px 2px rgba(0, 0, 0, 0.45)',
        'nexus-sm': '0 2px 8px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.04)',
        'nexus-md': '0 8px 28px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.05)',
        'nexus-lg': '0 20px 56px rgba(0, 0, 0, 0.65), inset 0 1px 0 rgba(255, 255, 255, 0.06)',
        'aurora-sm': '0 0 24px -6px rgba(157, 92, 255, 0.35), 0 0 12px -4px rgba(83, 103, 255, 0.25)',
        'aurora-md': '0 0 42px -10px rgba(157, 92, 255, 0.32), 0 0 28px -8px rgba(66, 217, 255, 0.16)',
      },
    },
  },
  plugins: [],
};
