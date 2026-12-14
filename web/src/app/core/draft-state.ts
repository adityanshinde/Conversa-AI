import { DraftState } from './models';

export interface DraftDeltaEvent {
  type: 'delta';
  requestId: string;
  revision: number;
  text: string;
}

export interface DraftDoneEvent {
  type: 'done';
  requestId: string;
  revision: number;
  firstChunkMs: number | null;
  durationMs: number;
}

export interface DraftErrorEvent {
  type: 'error';
  requestId: string;
  revision: number;
  code: string;
  message: string;
}

export type DraftEvent = DraftDeltaEvent | DraftDoneEvent | DraftErrorEvent;

export function parseDraftEvent(raw: string): DraftEvent | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }

  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const record = value as Record<string, unknown>;
  if (typeof record['requestId'] !== 'string' || typeof record['revision'] !== 'number') {
    return null;
  }

  if (record['type'] === 'delta' && typeof record['text'] === 'string') {
    return {
      type: 'delta',
      requestId: record['requestId'],
      revision: record['revision'],
      text: record['text'],
    };
  }

  if (record['type'] === 'done') {
    return {
      type: 'done',
      requestId: record['requestId'],
      revision: record['revision'],
      firstChunkMs: typeof record['firstChunkMs'] === 'number' ? record['firstChunkMs'] : null,
      durationMs: typeof record['durationMs'] === 'number' ? record['durationMs'] : 0,
    };
  }

  if (record['type'] === 'error') {
    return {
      type: 'error',
      requestId: record['requestId'],
      revision: record['revision'],
      code: typeof record['code'] === 'string' ? record['code'] : 'provider_error',
      message: typeof record['message'] === 'string' ? record['message'] : 'The copilot stream failed.',
    };
  }

  return null;
}

export function matchesDraft(state: DraftState, requestId: string, revision: number): boolean {
  return state.requestId === requestId && state.revision === revision;
}

export function applyDraftEvent(state: DraftState, event: DraftEvent): DraftState {
  if (!matchesDraft(state, event.requestId, event.revision)) {
    return state;
  }

  switch (event.type) {
    case 'delta':
      return { ...state, status: 'streaming', text: state.text + event.text };
    case 'done':
      return {
        ...state,
        status: 'complete',
        firstChunkMs: event.firstChunkMs,
        durationMs: event.durationMs,
      };
    case 'error':
      return { ...state, status: 'failed', error: event.message };
  }
}

/** EOF before a done event keeps the partial text and flags the stream as interrupted. */
export function finalizeDraftStream(state: DraftState): DraftState {
  if (state.status !== 'streaming') {
    return state;
  }

  return {
    ...state,
    status: 'interrupted',
    error: 'The connection closed before the suggestion finished. The partial text was kept.',
  };
}

export function createDraftState(conversationId: string, requestId: string, revision: number): DraftState {
  return {
    conversationId,
    requestId,
    revision,
    status: 'streaming',
    text: '',
    firstChunkMs: null,
    durationMs: null,
    provider: null,
    error: null,
  };
}
