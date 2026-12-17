/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'Geist', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      colors: {
        nexus: {
          bg: '#FFFFFF',
          surface: '#F8F9FC',
          subtle: '#F3F4F6',
          card: '#FFFFFF',
          border: '#E5E7EB',
          text: '#111827',
          muted: '#6B7280',
          violet: '#7C3AED',
          violetHover: '#6D28D9',
          violetSoft: '#F5F3FF',
        },
      },
      boxShadow: {
        'nexus-xs': '0 1px 2px rgba(17, 24, 39, 0.04)',
        'nexus-sm': '0 1px 3px rgba(17, 24, 39, 0.06), 0 1px 2px rgba(17, 24, 39, 0.04)',
        'nexus-md': '0 4px 16px rgba(17, 24, 39, 0.06), 0 1px 3px rgba(17, 24, 39, 0.04)',
        'nexus-lg': '0 12px 32px rgba(17, 24, 39, 0.08), 0 2px 6px rgba(17, 24, 39, 0.04)',
      },
    },
  },
  plugins: [],
};
