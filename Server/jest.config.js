/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  verbose: true,
  roots: ['<rootDir>/src', '<rootDir>/tests'],
  testMatch: ['<rootDir>/tests/**/*.test.ts'],
  setupFiles: ['<rootDir>/tests/helpers/setup-env.ts'],
  setupFilesAfterEnv: ['<rootDir>/tests/helpers/silence-console.ts'],
  collectCoverageFrom: ['src/**/*.ts', '!src/scripts/**'],
  coverageReporters: ['text', 'text-summary'],
};
