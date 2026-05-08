/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      typography: {
        DEFAULT: {
          css: {
            maxWidth: 'none',
            color: 'inherit',
            a:    { color: '#60a5fa' },
            code: { color: '#e879f9', backgroundColor: '#1e1e2e', padding: '0.1em 0.3em', borderRadius: '0.25em' },
            'code::before': { content: '""' },
            'code::after':  { content: '""' },
          },
        },
      },
    },
  },
  plugins: [],
};
