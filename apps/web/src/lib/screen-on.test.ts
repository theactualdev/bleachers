import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepScreenOn, UNTOUCHED_MS } from './screen-on';

/** A phone: whether the page is in front, whether it agrees to stay on, and what's holding it on. */
function phone() {
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const locks: { released: boolean; release: () => Promise<void> }[] = [];
  const state = { refuses: false };
  const request = vi.fn(async () => {
    if (state.refuses) throw new DOMException('Permission was denied', 'NotAllowedError');
    const lock = {
      released: false,
      release: async () => {
        lock.released = true;
      },
    };
    locks.push(lock);
    return lock;
  });
  const settle = () => vi.advanceTimersByTimeAsync(0);
  return {
    state,
    request,
    start: () =>
      keepScreenOn({ wakeLock: { request } } as unknown as Navigator, doc as unknown as Document),
    held: () => locks.filter((l) => !l.released).length,
    settle,
    tap: () => {
      doc.dispatchEvent(new Event('click'));
      return settle();
    },
    /** Another app, or the power button. The phone lets go of the screen by itself. */
    putAway: () => {
      doc.visibilityState = 'hidden';
      locks.forEach((l) => (l.released = true));
      doc.dispatchEvent(new Event('visibilitychange'));
      return settle();
    },
    bringBack: () => {
      doc.visibilityState = 'visible';
      doc.dispatchEvent(new Event('visibilitychange'));
      return settle();
    },
  };
}

describe('keepScreenOn', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('holds the screen on until it is told to stop', async () => {
    const p = phone();
    const stop = p.start();
    await p.settle();
    expect(p.held()).toBe(1);
    await p.tap();
    expect(p.held()).toBe(1);

    stop();
    expect(p.held()).toBe(0);
    await p.tap();
    await p.bringBack();
    expect(p.held()).toBe(0);
  });

  it('holds it again when the scorer comes back to the app', async () => {
    const p = phone();
    p.start();
    await p.settle();
    await p.putAway();
    expect(p.held()).toBe(0);
    await p.bringBack();
    expect(p.held()).toBe(1);
  });

  it('asks again at the next tap when the phone says no', async () => {
    const p = phone();
    p.state.refuses = true;
    p.start();
    await p.settle();
    await p.tap();
    expect(p.held()).toBe(0);

    p.state.refuses = false;
    await p.tap();
    expect(p.held()).toBe(1);
  });

  it('lets go when stopped before the phone has answered', async () => {
    const p = phone();
    const stop = p.start();
    stop();
    await p.settle();
    expect(p.request).toHaveBeenCalledOnce();
    expect(p.held()).toBe(0);
  });

  it('lets a phone nobody has touched for an hour go to sleep, until it is', async () => {
    const p = phone();
    p.start();
    await vi.advanceTimersByTimeAsync(UNTOUCHED_MS - 1);
    await p.tap();
    await vi.advanceTimersByTimeAsync(UNTOUCHED_MS - 1);
    expect(p.held()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(p.held()).toBe(0);
    await p.tap();
    expect(p.held()).toBe(1);
  });

  it('does nothing on a phone that can’t', () => {
    const doc = new EventTarget() as unknown as Document;
    expect(() => keepScreenOn({} as Navigator, doc)()).not.toThrow();
  });
});
