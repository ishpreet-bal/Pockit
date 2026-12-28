import { describe, expect, it } from 'vitest';
import { replayTurns } from './history';

const m = (role: string, body: string) => ({ role, body });

describe('replayTurns', () => {
  it('puts the newest messages back in the order they were said', () => {
    expect(replayTurns([m('assistant', 'a2'), m('user', 'q2'), m('assistant', 'a1'), m('user', 'q1')]).map((t) => t.body))
      .toEqual(['q1', 'a1', 'q2', 'a2']);
  });
  it('never opens with a reply whose question was cut off', () => {
    expect(replayTurns([m('assistant', 'a2'), m('user', 'q2'), m('assistant', 'a1')]).map((t) => t.body)).toEqual(['q2', 'a2']);
    expect(replayTurns([m('assistant', 'a1')])).toEqual([]);
  });
});
