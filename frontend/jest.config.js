export default {
  // jest-fixed-jsdom = jest-environment-jsdom plus Node's fetch/Response/streams, which MSW 2 needs.
  testEnvironment: 'jest-fixed-jsdom',
  roots: ['<rootDir>/src'],
  // Native ESM (MSW 3 is ESM-only); babel-jest only compiles JSX and keeps import/export.
  extensionsToTreatAsEsm: ['.jsx'],
  setupFilesAfterEnv: ['<rootDir>/src/test/setupTests.js'],
  transform: { '^.+\\.[jc]sx?$': 'babel-jest' },
  moduleNameMapper: {
    // import.meta.env does not exist under Jest: swap the env module for a test one.
    '^(\\.{1,2}/)+config/env(\\.js)?$': '<rootDir>/src/test/env.mock.js',
    '\\.(css|less|scss)$': 'identity-obj-proxy',
    '\\.(png|jpe?g|gif|webp|svg|ico)$': '<rootDir>/src/test/fileMock.js',
  },
  testEnvironmentOptions: { url: 'http://localhost/' },
};
