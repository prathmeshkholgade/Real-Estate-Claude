export default {
  testEnvironment: 'node',
  transform: {},
  roots: ['<rootDir>/src'],
  globalSetup: '<rootDir>/src/test/globalSetup.js',
  setupFiles: ['<rootDir>/src/test/testEnv.js', '<rootDir>/src/test/guardTestDb.js'],
};
