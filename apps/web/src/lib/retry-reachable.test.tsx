import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REACHABLE_RETRY_MS, useRetryWhenReachable } from './retry-reachable.js';

const get = vi.hoisted(() => vi.fn());
vi.mock('../api/client.js', () => ({ api: { GET: get } }));

const answer = (ok: boolean) => Promise.resolve({ response: { ok } });

beforeEach(() => {
  vi.useFakeTimers();
  get.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('useRetryWhenReachable', () => {
  it('carries on by itself once the server answers again', async () => {
    const onBack = vi.fn();
    get.mockImplementationOnce(() => Promise.reject(new TypeError('Failed to fetch')));
    get.mockReturnValueOnce(answer(false));
    get.mockReturnValue(answer(true));
    renderHook(() => {
      useRetryWhenReachable(true, onBack);
    });
    await act(() => vi.advanceTimersByTimeAsync(REACHABLE_RETRY_MS * 2));
    expect(onBack).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(REACHABLE_RETRY_MS * 3));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('asks right away when the device is back online', async () => {
    const onBack = vi.fn();
    get.mockReturnValue(answer(true));
    renderHook(() => {
      useRetryWhenReachable(true, onBack);
    });
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      await Promise.resolve();
    });
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('does nothing for other errors', async () => {
    renderHook(() => {
      useRetryWhenReachable(false, vi.fn());
    });
    await act(() => vi.advanceTimersByTimeAsync(REACHABLE_RETRY_MS * 3));
    expect(get).not.toHaveBeenCalled();
  });
});
