import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5195,
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('extendedDialogueBank') || id.includes('dialogueBank')) {
            return 'dialogue-pack';
          }
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
