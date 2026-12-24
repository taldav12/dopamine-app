import { afterPaint } from './after-paint';

describe('afterPaint', () => {
    let frames: FrameRequestCallback[];

    beforeEach(() => {
        jest.useFakeTimers();
        frames = [];
        (global as any).document = { hidden: false };
        (global as any).requestAnimationFrame = (f: FrameRequestCallback) => frames.push(f);
    });

    afterEach(() => {
        jest.useRealTimers();
        delete (global as any).document;
        delete (global as any).requestAnimationFrame;
    });

    it('waits for the next frame, and runs once', () => {
        const work = jest.fn();
        afterPaint(work);
        jest.advanceTimersByTime(10);
        expect(work).not.toHaveBeenCalled();
        frames[0](0);
        jest.advanceTimersByTime(1);
        expect(work).toHaveBeenCalledTimes(1);
        jest.advanceTimersByTime(1000);
        expect(work).toHaveBeenCalledTimes(1);
    });

    it('still runs when no frame comes', () => {
        const work = jest.fn();
        afterPaint(work);
        jest.advanceTimersByTime(200);
        expect(work).toHaveBeenCalledTimes(1);
    });

    it('runs right away when the app is not on screen', () => {
        (global as any).document = { hidden: true };
        const work = jest.fn();
        afterPaint(work);
        expect(work).toHaveBeenCalledTimes(1);
    });
});
