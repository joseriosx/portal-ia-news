module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testEnvironment: 'node',
  testRegex: '.e2e-spec.ts$',
  transform: {
    '^.+\.ts$': 'ts-jest',
  },
  transformIgnorePatterns: ['node_modules/(?!(better-sqlite3|@nestjs)/)'],
  moduleNameMapper: {
    '^src/(.*)$': '<rootDir>/src/',
  },
};
