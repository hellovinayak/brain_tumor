/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      },
      colors: {
        brand: {
          50: '#effaf8', 100: '#d7f2ee', 200: '#b0e4dd', 300: '#7fcfc6', 400: '#4bb3aa',
          500: '#2a978f', 600: '#1e7a74', 700: '#1b625e', 800: '#1a4f4c', 900: '#183f3d',
        },
        canvas: '#f4f8fa',
        region: { ncr: '#ef4444', ed: '#22c55e', et: '#facc15' },
      },
      boxShadow: {
        card: '0 1px 2px rgba(16, 42, 67, 0.04), 0 1px 3px rgba(16, 42, 67, 0.06)',
      },
    },
  },
  plugins: [],
};
