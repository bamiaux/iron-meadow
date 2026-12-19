import { defineConfig } from '@playwright/test';

const webGpuArgs = process.env.IRON_WEBGPU === 'swiftshader'
  ? ['--enable-unsafe-webgpu', '--use-angle=swiftshader', '--enable-features=Vulkan,WebGPUDeveloperFeatures']
  : [];

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.mjs',
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:4173',
    viewport: { width: 1280, height: 720 },
    launchOptions: { executablePath: process.env.IRON_CHROMIUM, headless: process.env.IRON_HEADLESS !== '0', args: webGpuArgs },
  },
  webServer: {
    command: 'npm run dev -- --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
  },
});
