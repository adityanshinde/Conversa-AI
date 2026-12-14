import { describe, expect, it } from 'vitest';
import { SseParser } from './sse-parser';
import {
  applyDraftEvent,
  createDraftState,
  finalizeDraftStream,
  parseDraftEvent,
} from './draft-state';

const encoder = new TextEncoder();

function bytesOf(value: string): Uint8Array {
  return encoder.encode(value);
}

function frame(payload: unknown): Uint8Array {
  return bytesOf(`data: ${JSON.stringify(payload)}\n\n`);
}

describe('SseParser', () => {
  it('splits a multibyte character across two network reads without corrupting it', () => {
    const payload = 'cost — 15 days 😀';
    const raw = frame({ type: 'delta', requestId: 'r1', revision: 1, text: payload });
    const full = new TextDecoder().decode(raw);
    const characterIndex = full.indexOf('—');
    const cut = encoder.encode(full.slice(0, characterIndex)).length + 1; // inside the em dash

    const parser = new SseParser();
    const first = parser.push(raw.slice(0, cut));
    const second = parser.push(raw.slice(cut));

    expect(first).toEqual([]);
    expect(second).toHaveLength(1);
    expect(JSON.parse(second[0].data).text).toBe(payload);
  });

  it('returns several events when one read contains multiple frames', () => {
    const parser = new SseParser();
    const combined = new Uint8Array([
      ...frame({ type: 'delta', requestId: 'r1', revision: 3, text: 'Hello ' }),
      ...frame({ type: 'delta', requestId: 'r1', revision: 3, text: 'there' }),
    ]);

    const events = parser.push(combined);

    expect(events).toHaveLength(2);
    expect(JSON.parse(events[0].data).text).toBe('Hello ');
    expect(JSON.parse(events[1].data).text).toBe('there');
  });

  it('handles CRLF framing and joins multi-line data fields', () => {
    const parser = new SseParser();
    const events = parser.push(bytesOf('data: first\ndata: second\r\n\r\n'));

    expect(events).toHaveLength(1);
    expect(events[0].data).toBe('first\nsecond');
  });
});

describe('draft stream state', () => {
  it('preserves partial text and reports interruption when the stream ends before done', () => {
    const parser = new SseParser();
    let state = createDraftState('refund-r104', 'req-1', 2);

    const events = parser.push(
      frame({ type: 'delta', requestId: 'req-1', revision: 2, text: 'Hi Maya, ' }),
    );
    for (const event of events) {
      const parsed = parseDraftEvent(event.data);
      if (parsed) {
        state = applyDraftEvent(state, parsed);
      }
    }

    state = finalizeDraftStream(state);

    expect(state.status).toBe('interrupted');
    expect(state.text).toBe('Hi Maya, ');
    expect(state.error).toContain('connection closed');
  });

  it('ignores delayed chunks that belong to a different request or revision', () => {
    let state = createDraftState('billing-b302', 'new-request', 3);
    state = applyDraftEvent(state, {
      type: 'delta',
      requestId: 'old-request',
      revision: 2,
      text: 'Refund text from the previous conversation',
    });

    expect(state.text).toBe('');

    state = applyDraftEvent(state, {
      type: 'delta',
      requestId: 'new-request',
      revision: 2,
      text: 'stale revision',
    });

    expect(state.text).toBe('');
  });

  it('records first chunk and completion timing on done', () => {
    let state = createDraftState('refund-r104', 'req-1', 1);
    state = applyDraftEvent(state, {
      type: 'delta',
      requestId: 'req-1',
      revision: 1,
      text: 'Hi ',
    });
    state = applyDraftEvent(state, {
      type: 'done',
      requestId: 'req-1',
      revision: 1,
      firstChunkMs: 180,
      durationMs: 1450,
    });

    expect(state.status).toBe('complete');
    expect(state.firstChunkMs).toBe(180);
    expect(state.durationMs).toBe(1450);
    expect(state.text).toBe('Hi ');
  });
});
