import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import { applyDraftEvent, createDraftState, finalizeDraftStream, parseDraftEvent } from './draft-state';
import { AnalysisState, DraftState, Role } from './models';
import { SseParser } from './sse-parser';

export interface DraftMetric {
  conversationId: string;
  requestId: string;
  firstChunkMs: number | null;
  durationMs: number;
  recordedAt: string;
}

interface CopilotProblem {
  code?: string;
  message: string;
}

@Injectable({ providedIn: 'root' })
export class CopilotService {
  private readonly api = inject(ApiService);

  readonly drafts = signal<Record<string, DraftState>>({});
  readonly analyses = signal<Record<string, AnalysisState>>({});
  readonly metrics = signal<DraftMetric[]>([]);

  private readonly controllers = new Map<string, AbortController>();
  private readonly analysisTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly draftTimers = new Map<string, ReturnType<typeof setTimeout>>();

  observeRevision(conversationId: string, revision: number, lastRole: Role): void {
    this.scheduleAnalysis(conversationId, revision);
    if (lastRole === 'customer') {
      this.scheduleDraft(conversationId, revision);
    }
  }

  private scheduleAnalysis(conversationId: string, revision: number): void {
    const existing = this.analyses()[conversationId];
    if (
      existing &&
      existing.forRevision === revision &&
      (existing.status === 'ready' || existing.status === 'loading')
    ) {
      return;
    }

    const timer = this.analysisTimers.get(conversationId);
    if (timer) {
      clearTimeout(timer);
    }

    this.analysisTimers.set(
      conversationId,
      setTimeout(() => {
        void this.analyze(conversationId, revision);
      }, 300),
    );
  }

  private scheduleDraft(conversationId: string, revision: number): void {
    const existing = this.drafts()[conversationId];
    if (existing && existing.revision === revision && existing.status !== 'idle') {
      return;
    }

    const timer = this.draftTimers.get(conversationId);
    if (timer) {
      clearTimeout(timer);
    }

    this.draftTimers.set(
      conversationId,
      setTimeout(() => {
        void this.startDraft(conversationId, revision, true);
      }, 450),
    );
  }

  async analyze(conversationId: string, revision: number, force = false): Promise<void> {
    const existing = this.analyses()[conversationId];
    if (
      !force &&
      existing &&
      existing.forRevision === revision &&
      (existing.status === 'ready' || existing.status === 'loading')
    ) {
      return;
    }

    this.analyses.update((analyses) => ({
      ...analyses,
      [conversationId]: {
        conversationId,
        status: 'loading',
        forRevision: revision,
        latest: existing && existing.forRevision === revision ? existing.latest : null,
        history: existing?.history ?? [],
        error: null,
      },
    }));

    try {
      const response = await firstValueFrom(this.api.analyze(conversationId, revision));
      const current = this.analyses()[conversationId];
      if (!current || current.forRevision !== revision) {
        return;
      }
      if (response.latest.sourceRevision !== revision) {
        return;
      }

      this.analyses.update((analyses) => ({
        ...analyses,
        [conversationId]: {
          ...current,
          status: 'ready',
          latest: response.latest,
          history: response.history,
          error: null,
        },
      }));
    } catch (error) {
      const current = this.analyses()[conversationId];
      if (!current || current.forRevision !== revision) {
        return;
      }

      const problem = this.readHttpProblem(error);
      if (problem.code === 'stale_revision') {
        this.analyses.update((analyses) => ({
          ...analyses,
          [conversationId]: { ...current, status: 'idle', error: null },
        }));
        return;
      }

      this.analyses.update((analyses) => ({
        ...analyses,
        [conversationId]: {
          ...current,
          status: 'error',
          error: problem.message,
        },
      }));
    }
  }

  async startDraft(conversationId: string, revision: number, automatic = false): Promise<void> {
    const existing = this.drafts()[conversationId];
    if (automatic && existing && existing.revision === revision && existing.status !== 'idle') {
      return;
    }

    const previous = this.controllers.get(conversationId);
    if (previous) {
      this.controllers.delete(conversationId);
      previous.abort();
    }

    const controller = new AbortController();
    this.controllers.set(conversationId, controller);
    const requestId = crypto.randomUUID();

    this.drafts.update((drafts) => ({
      ...drafts,
      [conversationId]: createDraftState(conversationId, requestId, revision),
    }));

    let sawTerminal = false;
    let sawError = false;

    try {
      const response = await fetch(`/api/conversations/${conversationId}/copilot/draft`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId, revision }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const problem = await this.readResponseProblem(response);
        this.setDraftStatus(
          conversationId,
          requestId,
          revision,
          'failed',
          problem.code === 'stale_revision'
            ? 'The conversation changed. Regenerate to use the latest messages.'
            : problem.message,
        );
        return;
      }

      const reader = response.body?.getReader();
      if (!reader) {
        this.setDraftStatus(
          conversationId,
          requestId,
          revision,
          'failed',
          'This browser did not expose a readable stream.',
        );
        return;
      }

      const parser = new SseParser();

      for (;;) {
        const read = await reader.read();
        const events = read.done || !read.value ? parser.finish() : parser.push(read.value);

        for (const event of events) {
          const parsed = parseDraftEvent(event.data);
          if (!parsed) {
            continue;
          }

          const current = this.drafts()[conversationId];
          if (!current || current.requestId !== requestId || current.revision !== revision) {
            continue;
          }

          const next = applyDraftEvent(current, parsed);
          this.drafts.update((drafts) => ({ ...drafts, [conversationId]: next }));

          if (parsed.type === 'done') {
            sawTerminal = true;
            this.recordMetric(next);
          } else if (parsed.type === 'error') {
            sawTerminal = true;
            sawError = true;
          }
        }

        if (read.done) {
          break;
        }
      }

      if (!sawTerminal && !sawError) {
        this.drafts.update((drafts) => {
          const current = drafts[conversationId];
          if (!current || current.requestId !== requestId) {
            return drafts;
          }
          return { ...drafts, [conversationId]: finalizeDraftStream(current) };
        });
      }
    } catch {
      if (controller.signal.aborted) {
        this.setDraftStatus(
          conversationId,
          requestId,
          revision,
          'stopped',
          'Stopped before completion. Partial text was kept.',
        );
      } else {
        this.setDraftStatus(
          conversationId,
          requestId,
          revision,
          'failed',
          'The suggestion stream failed. Your reply is untouched.',
        );
      }
    } finally {
      if (this.controllers.get(conversationId) === controller) {
        this.controllers.delete(conversationId);
      }
    }
  }

  stop(conversationId: string): void {
    const controller = this.controllers.get(conversationId);
    if (controller) {
      this.controllers.delete(conversationId);
      controller.abort();
    }

    this.drafts.update((drafts) => {
      const current = drafts[conversationId];
      if (!current || current.status !== 'streaming') {
        return drafts;
      }
      return {
        ...drafts,
        [conversationId]: {
          ...current,
          status: 'stopped',
          error: 'Stopped before completion. Partial text was kept.',
        },
      };
    });
  }

  regenerate(conversationId: string, revision: number): Promise<void> {
    return this.startDraft(conversationId, revision, false);
  }

  /** Navigation aborts upstream work for conversations that are no longer visible. */
  abortOthers(activeConversationId: string | null): void {
    for (const [conversationId, controller] of this.controllers) {
      if (conversationId !== activeConversationId) {
        controller.abort();
        this.controllers.delete(conversationId);
      }
    }

    for (const [conversationId, timer] of this.draftTimers) {
      if (conversationId !== activeConversationId) {
        clearTimeout(timer);
        this.draftTimers.delete(conversationId);
      }
    }

    this.drafts.update((drafts) => {
      const next = { ...drafts };
      for (const [conversationId, draft] of Object.entries(next)) {
        if (conversationId !== activeConversationId && draft.status === 'streaming') {
          next[conversationId] = {
            ...draft,
            status: 'stopped',
            error: 'Stopped because you switched conversations.',
          };
        }
      }
      return next;
    });
  }

  retryAnalysis(conversationId: string, revision: number): Promise<void> {
    return this.analyze(conversationId, revision, true);
  }

  private setDraftStatus(
    conversationId: string,
    requestId: string,
    revision: number,
    status: DraftState['status'],
    error: string,
  ): void {
    this.drafts.update((drafts) => {
      const current = drafts[conversationId];
      if (!current || current.requestId !== requestId || current.revision !== revision) {
        return drafts;
      }
      return { ...drafts, [conversationId]: { ...current, status, error } };
    });
  }

  private recordMetric(state: DraftState): void {
    if (state.durationMs === null) {
      return;
    }

    const metric: DraftMetric = {
      conversationId: state.conversationId,
      requestId: state.requestId ?? '',
      firstChunkMs: state.firstChunkMs,
      durationMs: state.durationMs,
      recordedAt: new Date().toISOString(),
    };
    this.metrics.update((metrics) => [...metrics, metric]);
    console.info('[conversa-copilot-metric]', metric);
  }

  private readHttpProblem(error: unknown): CopilotProblem {
    if (error instanceof HttpErrorResponse) {
      const body = error.error as Record<string, unknown> | null;
      const code = typeof body?.['code'] === 'string' ? (body['code'] as string) : undefined;
      const detail =
        typeof body?.['detail'] === 'string'
          ? (body['detail'] as string)
          : typeof body?.['title'] === 'string'
            ? (body['title'] as string)
            : `Copilot request failed (${error.status}).`;

      return { code, message: detail };
    }

    return { message: 'Copilot request failed. Chat and manual replies still work.' };
  }

  private async readResponseProblem(response: Response): Promise<CopilotProblem> {
    try {
      const body = (await response.json()) as Record<string, unknown>;
      const code = typeof body['code'] === 'string' ? (body['code'] as string) : undefined;
      const message =
        typeof body['detail'] === 'string'
          ? (body['detail'] as string)
          : typeof body['title'] === 'string'
            ? (body['title'] as string)
            : `Copilot request failed (${response.status}).`;
      return { code, message };
    } catch {
      return { message: `Copilot request failed (${response.status}).` };
    }
  }
}
