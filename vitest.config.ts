import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

export default mergeConfig(viteConfig, defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{ts,tsx}', 'src/**/*.test.{ts,tsx}'],
    clearMocks: true,
    restoreMocks: true,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'json-summary'],
      include: ['server/**/*.ts', 'api/**/*.ts', 'src/**/*.{ts,tsx}'],
      exclude: ['src/components/ui/**', 'src/db/schema.ts', 'src/vite-env.d.ts', 'src/main.tsx', '**/*.test.{ts,tsx}'],
    },
  },
}));
