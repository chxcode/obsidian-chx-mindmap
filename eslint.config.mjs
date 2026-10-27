import obsidianmd from 'eslint-plugin-obsidianmd';

// Mirror the directory's distinction between blocking security rules and
// advisory findings. Keep static style assignments blocking as reported for
// this plugin. No source-file suppressions or sanitizer allowlists are used.
// https://github.com/obsidianmd/eslint-plugin/blob/master/docs/configuration.md#community-plugin-scanner-configuration
const blocking = new Set([
  'no-eval', 'no-implied-eval', 'no-new-func',
  'no-unsanitized/method', 'no-unsanitized/property',
  'obsidianmd/regex-lookbehind', 'obsidianmd/no-forbidden-elements',
  'obsidianmd/no-static-styles-assignment',
]);
const scannerConfigs = obsidianmd.configs.recommended.map(config => ({
  ...config,
  ...(config.rules ? {rules: Object.fromEntries(Object.entries(config.rules).map(([rule, value]) => {
    const [severity, ...options] = Array.isArray(value) ? value : [value];
    return [rule, [severity === 'off' || severity === 0 ? 'off' : blocking.has(rule) ? 'error' : 'warn', ...options]];
  }))} : {}),
}));
export default [
  {ignores: ['dist/**', 'tests/**', 'scripts/**', 'node_modules/**']},
  ...scannerConfigs,
  {
    files: ['src/**/*.ts'],
    languageOptions: {parserOptions: {projectService: true, tsconfigRootDir: import.meta.dirname}},
    rules: {
      'no-undef': 'off', // TypeScript checks names; the community scanner also disables this rule.
      ...Object.fromEntries([...blocking].map(rule => [rule, 'error'])),
    },
  },
];
