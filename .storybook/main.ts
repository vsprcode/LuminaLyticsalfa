import type { StorybookConfig } from '@storybook/html-vite';

export default {
  framework: '@storybook/html-vite',
  stories: ['../src/dashboard/ui/**/*.stories.ts'],
  core: { builder: { name: '@storybook/builder-vite', options: { viteConfigPath: '.storybook/vite.config.ts' } } },
} satisfies StorybookConfig;
