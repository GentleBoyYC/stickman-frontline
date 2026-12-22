import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5195,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
