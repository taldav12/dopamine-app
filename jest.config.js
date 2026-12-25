const { pathsToModuleNameMapper } = require('ts-jest');
const { compilerOptions } = require('./tsconfig.base');

module.exports = {
    preset: 'jest-preset-angular',
    roots: ['<rootDir>/src', '<rootDir>/main'],
    modulePathIgnorePatterns: ['<rootDir>/release/', '<rootDir>/dist/'],
    testMatch: ['<rootDir>/src/**/*(*.)+(spec).+(ts)', '<rootDir>/main/**/*(*.)+(spec).+(js)'],
    testPathIgnorePatterns: [
        '<rootDir>/src/app/data/repositories/',
        // The phone app's own tests have their own setup: jest.mobile.config.js.
        '\\.mobile\\.spec\\.ts$',
        // Jimp loads part of itself with import(), which Jest can't run here. Desktop only: the
        // phone app has its own image processor.
        '<rootDir>/src/app/common/image-processor\\.spec\\.ts$',
    ],
    setupFilesAfterEnv: ['<rootDir>/src/test.ts'],
    testEnvironmentOptions: {
        customExportConditions: ['node', 'node-addons'],
    },
    moduleNameMapper: pathsToModuleNameMapper(compilerOptions.paths || {}, {
        prefix: '<rootDir>/',
    }),
    transform: {
        '^.+\\.{ts|tsx}?$': [
            'ts-jest',
            {
                babel: true,
                tsConfig: 'tsconfig.spec.json',
            },
        ],
    },
    setupFiles: ['<rootDir>/jest.setup.js'],
};
