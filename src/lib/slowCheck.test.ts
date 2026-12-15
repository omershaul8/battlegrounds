import { describe, expect, it } from 'vitest';
import { slowMessage, slowVerdict } from './slowCheck';

describe('slow browser check', () => {
  it('calls 24 fps slow and 60 fps fine', () => {
    expect(slowVerdict(72, 3000)).toEqual({ slow: true, fps: 24 });
    expect(slowVerdict(180, 3000)).toEqual({ slow: false, fps: 60 });
    expect(slowVerdict(105, 3000).slow).toBe(true); // 35 fps
    expect(slowVerdict(10, 200).slow).toBe(false); // too short to tell
  });

  it('says what it measured', () => {
    expect(slowMessage(24, true)).toBe('This browser draws the map slowly (about 24 fps, software graphics). Panning and pinch may lag.');
    expect(slowMessage(28, false)).toBe('This browser draws the map slowly (about 28 fps). Panning and pinch may lag.');
  });
});
