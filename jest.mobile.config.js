// Tests for the Android additions (play counting, statistics, lookups). Plain TypeScript,
// no Angular test setup needed.
module.exports = {
    testEnvironment: 'node',
    transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: { target: 'es2022', module: 'commonjs', esModuleInterop: true, strict: true, skipLibCheck: true } }] },
    testMatch: ['<rootDir>/src/**/*.mobile.spec.ts'],
};
