import { Component, computed, inject, signal } from '@angular/core';
import { ChatStore } from '../core/chat-store';
import { CopilotService } from '../core/copilot.service';
import {
  intentLabel,
  sentimentClasses,
  sentimentLabel,
  sentimentClassesForHistory,
} from '../core/format';
import { DraftStatus } from '../core/models';
import { SafeMarkdownPipe } from './safe-markdown.pipe';

@Component({
  selector: 'app-copilot-panel',
  standalone: true,
  imports: [SafeMarkdownPipe],
  template: `
    <aside class="flex h-full min-h-0 flex-col bg-slate-50" aria-label="Copilot panel">
      <header class="border-b border-slate-200 bg-white px-4 py-3">
        <div class="flex items-center justify-between gap-2">
          <h2 class="text-sm font-semibold text-slate-900">Copilot</h2>
          <span
            class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset"
            [class]="
              runtime()?.copilotMode === 'gemini'
                ? 'bg-indigo-50 text-indigo-700 ring-indigo-200'
                : 'bg-slate-100 text-slate-600 ring-slate-200'
            "
          >
            <span
              class="size-1.5 rounded-full"
              [class]="runtime()?.copilotMode === 'gemini' ? 'bg-indigo-500' : 'bg-slate-400'"
              aria-hidden="true"
            ></span>
            {{ runtime()?.copilotMode === 'gemini' ? 'Gemini live' : 'Demo mode' }}
          </span>
        </div>
        <p class="mt-1 text-xs text-slate-500">
          {{ runtime()?.copilotMode === 'gemini' ? runtime()?.model : 'Deterministic local provider' }}
        </p>
      </header>

      <div class="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        @if (!conversation()) {
          <div class="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-500">
            Select a conversation to see sentiment and a grounded draft.
          </div>
        } @else {
          <section class="rounded-xl border border-slate-200 bg-white p-4 shadow-sm" aria-labelledby="analysis-title">
            <div class="flex items-center justify-between gap-2">
              <h3 id="analysis-title" class="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Latest analysis
              </h3>
              <span class="text-[10px] font-medium text-slate-400">rev {{ revision() }}</span>
            </div>

            @switch (analysis()?.status) {
              @case ('loading') {
                <div class="mt-3 space-y-2" aria-live="polite">
                  <div class="h-5 w-24 animate-pulse rounded bg-slate-100"></div>
                  <div class="h-3 w-full animate-pulse rounded bg-slate-100"></div>
                  <div class="h-3 w-4/5 animate-pulse rounded bg-slate-100"></div>
                  <p class="text-xs text-slate-500">Analysing the latest customer turn…</p>
                </div>
              }
              @case ('error') {
                <div class="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800" role="alert">
                  <p class="font-semibold">Analysis unavailable</p>
                  <p class="mt-1">{{ analysis()?.error }}</p>
                  <p class="mt-1 text-rose-700">Chat and manual replies still work.</p>
                  <button
                    type="button"
                    class="mt-2 rounded-md border border-rose-300 bg-white px-2.5 py-1 font-semibold text-rose-700 hover:bg-rose-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
                    (click)="runAnalysis()"
                  >
                    Retry analysis
                  </button>
                </div>
              }
              @case ('ready') {
                @if (analysis()?.latest; as latest) {
                  <div class="mt-2 flex flex-wrap items-center gap-2">
                    <span
                      class="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset"
                      [class]="sentimentClasses(latest.sentiment)"
                      >{{ sentimentLabel(latest.sentiment) }}</span
                    >
                    <span class="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">{{
                      prettyIntent(latest.intent)
                    }}</span>
                    @if (analysisStale()) {
                      <span class="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 ring-1 ring-inset ring-amber-200">
                        Newer messages
                      </span>
                    }
                  </div>
                  <p class="mt-2 text-sm text-slate-700">{{ latest.summary }}</p>
                  <div class="mt-3 rounded-lg bg-slate-50 p-2.5">
                    <p class="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Next action</p>
                    <p class="mt-0.5 text-sm text-slate-800">{{ latest.nextAction }}</p>
                  </div>
                  <div class="mt-2 flex items-center justify-between text-[10px] text-slate-400">
                    <span>Source revision {{ latest.sourceRevision }} · {{ latest.provider }}</span>
                    <button
                      type="button"
                      class="rounded px-1.5 py-0.5 font-medium text-indigo-600 hover:bg-indigo-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                      (click)="runAnalysis()"
                    >
                      Re-run
                    </button>
                  </div>
                  @if (analysis()?.history?.length) {
                    <div class="mt-3 border-t border-slate-100 pt-2">
                      <p class="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        Sentiment history
                      </p>
                      <ol class="mt-1 flex flex-wrap gap-1.5">
                        @for (item of analysis()?.history; track item.sourceRevision) {
                          <li
                            class="rounded-full px-2 py-0.5 text-[10px] font-medium ring-1 ring-inset"
                            [class]="historyClasses(item.sentiment)"
                            [attr.title]="'Revision ' + item.sourceRevision + ': ' + item.summary"
                          >
                            {{ sentimentLabel(item.sentiment) }} · rev {{ item.sourceRevision }}
                          </li>
                        }
                      </ol>
                    </div>
                  }
                }
              }
              @default {
                <div class="mt-3 text-xs text-slate-500">
                  <p>Analysis runs automatically after each customer turn.</p>
                  <button
                    type="button"
                    class="mt-2 rounded-md border border-slate-200 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                    (click)="runAnalysis()"
                  >
                    Analyse now
                  </button>
                </div>
              }
            }
          </section>

          <section class="rounded-xl border border-slate-200 bg-white p-4 shadow-sm" aria-labelledby="draft-title">
            <div class="flex items-center justify-between gap-2">
              <h3 id="draft-title" class="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Suggested reply
              </h3>
              @if (draft(); as currentDraft) {
                <span
                  class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset"
                  [class]="draftChipClasses(currentDraft.status)"
                >
                  @if (currentDraft.status === 'streaming') {
                    <span class="size-1.5 animate-pulse rounded-full bg-indigo-500" aria-hidden="true"></span>
                  }
                  {{ draftStatusLabel(currentDraft.status) }}
                </span>
              }
            </div>

            @if (draftStale()) {
              <p class="mt-2 rounded-md bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-800">
                This suggestion is for an older revision.
              </p>
            }

            @if (draft(); as currentDraft) {
              @if (currentDraft.status === 'failed') {
                <div class="mt-2 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-800" role="alert">
                  <p class="font-semibold">Suggestion failed</p>
                  <p class="mt-0.5">{{ currentDraft.error }}</p>
                </div>
              } @else if (currentDraft.status === 'interrupted' || currentDraft.status === 'stopped') {
                <div class="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900" role="status">
                  <p class="font-semibold">{{ draftStatusLabel(currentDraft.status) }}</p>
                  <p class="mt-0.5">{{ currentDraft.error }}</p>
                </div>
              }

              @if (currentDraft.text) {
                <div
                  class="prose prose-sm mt-2 max-w-none break-words text-sm text-slate-800"
                  [attr.aria-busy]="currentDraft.status === 'streaming'"
                  [innerHTML]="currentDraft.text | safeMarkdown"
                ></div>
              } @else if (currentDraft.status === 'streaming') {
                <p class="mt-2 text-xs text-slate-500">Waiting for the first token…</p>
              }

              @if (currentDraft.status === 'streaming') {
                <div class="mt-3 flex items-center justify-between">
                  <p class="text-[11px] text-slate-500">Streaming · raw HTML is disabled</p>
                  <button
                    type="button"
                    class="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                    (click)="stop()"
                  >
                    Stop
                  </button>
                </div>
              } @else {
                <div class="mt-3 flex flex-wrap items-center gap-2">
                  @if (currentDraft.text) {
                    <button
                      type="button"
                      class="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                      (click)="useReply()"
                    >
                      Use reply
                    </button>
                  }
                  <button
                    type="button"
                    class="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                    (click)="regenerate()"
                  >
                    Regenerate
                  </button>
                  @if (currentDraft.status === 'complete' && currentDraft.durationMs !== null) {
                    <span class="ml-auto text-[10px] text-slate-400">
                      {{ currentDraft.firstChunkMs ?? 0 }} ms first token · {{ currentDraft.durationMs }} ms total
                    </span>
                  }
                </div>
              }

              @if (confirmReplace()) {
                <div class="mt-2 rounded-lg border border-indigo-200 bg-indigo-50 p-2.5 text-xs text-indigo-900" role="alert">
                  <p>Your composer already has edited text. Replace it with this suggestion?</p>
                  <div class="mt-2 flex gap-2">
                    <button
                      type="button"
                      class="rounded-md bg-indigo-600 px-2.5 py-1 font-semibold text-white hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                      (click)="replaceComposer()"
                    >
                      Replace draft
                    </button>
                    <button
                      type="button"
                      class="rounded-md border border-indigo-200 bg-white px-2.5 py-1 font-semibold text-indigo-700 hover:bg-indigo-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                      (click)="confirmReplace.set(false)"
                    >
                      Keep mine
                    </button>
                  </div>
                </div>
              }
            } @else {
              <div class="mt-2 text-xs text-slate-500">
                <p>Suggestions appear automatically after a customer message.</p>
                <button
                  type="button"
                  class="mt-2 rounded-md border border-slate-200 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                  (click)="regenerate()"
                >
                  Generate suggestion
                </button>
              </div>
            }
          </section>

          <details class="rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-600">
            <summary class="cursor-pointer font-semibold text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400">
              Grounded case facts
            </summary>
            <ul class="mt-2 list-disc space-y-1 pl-4">
              @for (fact of facts(); track fact) {
                <li>{{ fact }}</li>
              } @empty {
                <li>No extra facts for this case.</li>
              }
            </ul>
            <p class="mt-2 text-[10px] text-slate-400">
              Fictional demo data. The copilot is instructed never to invent status, dates or account details.
            </p>
          </details>

          @if (lastMetric(); as metric) {
            <p class="px-1 text-[10px] text-slate-400">
              Last measured run: {{ metric.firstChunkMs ?? 0 }} ms to first visible chunk,
              {{ metric.durationMs }} ms to completion.
            </p>
          }
        }
      </div>
    </aside>
  `,
})
export class CopilotPanel {
  private readonly store = inject(ChatStore);
  private readonly copilot = inject(CopilotService);

  readonly confirmReplace = signal(false);
  private readonly lastAppliedText = signal('');

  readonly conversation = computed(() => this.store.activePreview());
  readonly runtime = computed(() => this.store.runtime());
  readonly revision = computed(() => {
    const id = this.store.activeId();
    if (!id) {
      return 0;
    }
    return this.store.revisions()[id] ?? this.conversation()?.revision ?? 0;
  });
  readonly analysis = computed(() => {
    const id = this.store.activeId();
    return id ? (this.copilot.analyses()[id] ?? null) : null;
  });
  readonly draft = computed(() => {
    const id = this.store.activeId();
    return id ? (this.copilot.drafts()[id] ?? null) : null;
  });
  readonly facts = computed(() => {
    const id = this.store.activeId();
    return id ? (this.store.facts()[id] ?? []) : [];
  });
  readonly analysisStale = computed(() => {
    const latest = this.analysis()?.latest;
    return !!latest && latest.sourceRevision !== this.revision();
  });
  readonly draftStale = computed(() => {
    const draft = this.draft();
    return !!draft && draft.revision !== this.revision();
  });
  readonly lastMetric = computed(() => {
    const id = this.store.activeId();
    return [...this.copilot.metrics()].reverse().find((metric) => metric.conversationId === id) ?? null;
  });

  readonly sentimentClasses = sentimentClasses;
  readonly sentimentLabel = sentimentLabel;
  readonly historyClasses = sentimentClassesForHistory;
  readonly prettyIntent = intentLabel;

  runAnalysis(): void {
    const id = this.store.activeId();
    const revision = this.revision();
    if (id && revision) {
      void this.copilot.retryAnalysis(id, revision);
    }
  }

  stop(): void {
    const id = this.store.activeId();
    if (id) {
      this.copilot.stop(id);
    }
  }

  regenerate(): void {
    const id = this.store.activeId();
    const revision = this.revision();
    if (id && revision) {
      void this.copilot.regenerate(id, revision);
    }
  }

  useReply(): void {
    const id = this.store.activeId();
    const draft = this.draft();
    if (!id || !draft?.text.trim()) {
      return;
    }

    const current = (this.store.composers()[id] ?? '').trim();
    if (!current || current === this.lastAppliedText()) {
      this.applyDraftText(id, draft.text);
    } else {
      this.confirmReplace.set(true);
    }
  }

  replaceComposer(): void {
    const id = this.store.activeId();
    const draft = this.draft();
    if (id && draft?.text.trim()) {
      this.applyDraftText(id, draft.text);
    }
  }

  private applyDraftText(id: string, text: string): void {
    const trimmed = text.trim();
    this.store.applyReply(id, trimmed);
    this.lastAppliedText.set(trimmed);
    this.confirmReplace.set(false);
  }

  draftStatusLabel(status: DraftStatus): string {
    switch (status) {
      case 'streaming':
        return 'Streaming';
      case 'complete':
        return 'Complete';
      case 'stopped':
        return 'Stopped';
      case 'interrupted':
        return 'Interrupted';
      case 'failed':
        return 'Failed';
      default:
        return 'Idle';
    }
  }

  draftChipClasses(status: DraftStatus): string {
    switch (status) {
      case 'streaming':
        return 'bg-indigo-50 text-indigo-700 ring-indigo-200';
      case 'complete':
        return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
      case 'stopped':
      case 'interrupted':
        return 'bg-amber-50 text-amber-700 ring-amber-200';
      case 'failed':
        return 'bg-rose-50 text-rose-700 ring-rose-200';
      default:
        return 'bg-slate-100 text-slate-600 ring-slate-200';
    }
  }
}
