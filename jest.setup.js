jest.mock('jimp', () => ({ ...jest.requireActual('jimp'), exec: jest.fn() }));
jest.mock('@electron/remote', () => ({ exec: jest.fn() }));
// uuid only comes as an ES module, which these tests can't load.
jest.mock('uuid', () => ({ v4: () => require('crypto').randomUUID() }));

global.crypto = {
    getRandomValues: (arr) => require('crypto').randomBytes(arr.length),
};
