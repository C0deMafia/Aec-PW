// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_RECORDING_MS, isRecordingSupported, startRecording } from '../../public/js/app/recorder.js';
import { audioExtension, clock } from '../../public/js/app/voice.js';
import { FakeMediaRecorder, cleanNavigator, installFakeMic } from './fakes.js';

describe('recorder.js', () => {
  beforeEach(() => FakeMediaRecorder.reset());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    cleanNavigator();
  });

  it('detects support', () => {
    expect(isRecordingSupported(window)).toBe(false);
    installFakeMic();
    expect(isRecordingSupported(window)).toBe(true);
  });

  it('records, reports elapsed time and releases the microphone on stop', async () => {
    vi.useFakeTimers();
    const { track } = installFakeMic();
    const onTick = vi.fn();
    const session = await startRecording(window, { onTick });
    expect(FakeMediaRecorder.instances[0]?.mimeType).toBe('audio/webm');
    vi.advanceTimersByTime(1000);
    expect(onTick).toHaveBeenCalled();
    const blob = await session.stop();
    expect(blob.type).toBe('audio/webm');
    expect(blob.size).toBeGreaterThan(0);
    expect(track.stop).toHaveBeenCalled();
    await expect(session.stop()).resolves.toBe(blob);
  });

  it('stops automatically at the maximum duration', async () => {
    vi.useFakeTimers();
    const { track } = installFakeMic();
    const session = await startRecording(window, { maxMs: 1000 });
    vi.advanceTimersByTime(1000);
    await expect(session.done).resolves.toBeInstanceOf(Blob);
    expect(track.stop).toHaveBeenCalled();
    expect(MAX_RECORDING_MS).toBe(120_000);
  });

  it.each(['construct', 'start'] as const)('releases the microphone when MediaRecorder fails to %s', async (step) => {
    const { track } = installFakeMic();
    FakeMediaRecorder.failOn = step;
    await expect(startRecording(window)).rejects.toThrow(`${step} failed`);
    expect(track.stop).toHaveBeenCalled();
  });

  it('rejects and releases the microphone on recorder errors', async () => {
    const { track } = installFakeMic();
    const session = await startRecording(window);
    FakeMediaRecorder.instances[0]?.onerror?.({ error: new Error('device lost') });
    await expect(session.done).rejects.toThrow('device lost');
    expect(track.stop).toHaveBeenCalled();
  });

  it('lets the browser pick the format and names unlabelled audio audio/webm', async () => {
    installFakeMic();
    FakeMediaRecorder.supported = [];
    const session = await startRecording(window);
    expect(FakeMediaRecorder.instances[0]?.mimeType).toBe('');
    await expect(session.stop()).resolves.toMatchObject({ type: 'audio/webm' });
  });

  it('keeps the requested format, without codecs, when the browser reports none', async () => {
    installFakeMic();
    FakeMediaRecorder.supported = ['audio/ogg;codecs=opus'];
    FakeMediaRecorder.reportedType = '';
    const session = await startRecording(window);
    await expect(session.stop()).resolves.toMatchObject({ type: 'audio/ogg' });
  });

  it('skips empty chunks', async () => {
    installFakeMic();
    const session = await startRecording(window);
    FakeMediaRecorder.instances[0]?.ondataavailable?.({ data: new Blob([]) });
    const blob = await session.stop();
    expect(blob.size).toBe('voice'.length);
  });

  it('rejects with a generic error when the recorder fails without one', async () => {
    const { track } = installFakeMic();
    const session = await startRecording(window);
    FakeMediaRecorder.instances[0]?.onerror?.({});
    await expect(session.done).rejects.toThrow('Recording failed');
    expect(track.stop).toHaveBeenCalled();
  });

  it('uses the timers of the window it is given', async () => {
    installFakeMic();
    const win = {
      navigator,
      setInterval: vi.fn(() => 1),
      setTimeout: vi.fn(() => 2),
      clearInterval: vi.fn(),
      clearTimeout: vi.fn(),
    };
    const session = await startRecording(win as unknown as Window, { maxMs: 5000 });
    expect(win.setTimeout).toHaveBeenCalledWith(expect.any(Function), 5000);
    await session.stop();
    expect(win.clearInterval).toHaveBeenCalledWith(1);
    expect(win.clearTimeout).toHaveBeenCalledWith(2);
  });

  it('propagates permission denial', async () => {
    installFakeMic(async () => {
      throw Object.assign(new Error('denied'), { name: 'NotAllowedError' });
    });
    await expect(startRecording(window)).rejects.toMatchObject({ name: 'NotAllowedError' });
  });
});

describe('voice note helpers', () => {
  it('formats elapsed time as m:ss', () => {
    expect(clock(0)).toBe('0:00');
    expect(clock(65_400)).toBe('1:05');
    expect(clock(MAX_RECORDING_MS)).toBe('2:00');
  });

  it('names the file after the recorded audio type', () => {
    expect(audioExtension('audio/mp4')).toBe('m4a');
    expect(audioExtension('audio/ogg')).toBe('ogg');
    expect(audioExtension('audio/webm')).toBe('webm');
    expect(audioExtension('')).toBe('webm');
  });
});
