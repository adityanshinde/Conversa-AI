import { Component, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ChatStore } from '../core/chat-store';
import { CopilotService } from '../core/copilot.service';
import {
  connectionClasses,
  connectionLabel,
} from '../core/format';
import { ConversationPane } from './conversation-pane';
import { CopilotPanel } from './copilot-panel';
import { InboxList } from './inbox-list';

@Component({
  selector: 'app-agent-workspace',
  standalone: true,
  imports: [InboxList, ConversationPane, CopilotPanel],
  template: `
    <div class="flex h-dvh min-h-0 flex-col bg-slate-100">
      <header class="z-20 border-b border-slate-200 bg-white">
        <div class="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
          <div class="flex items-center gap-2.5">
            <span
              class="flex size-9 items-center justify-center rounded-xl bg-indigo-600 text-sm font-black text-white shadow-sm"
              aria-hidden="true"
              >C</span
            >
            <div>
              <p class="text-sm font-semibold leading-tight text-slate-900">Conversa AI</p>
              <p class="text-[11px] leading-tight text-slate-500">CX copilot · local portfolio demo</p>
            </div>
          </div>

          <div class="hidden items-center gap-2 sm:flex">
            <span
              class="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset"
              [class]="
                store.runtime()?.copilotMode === 'gemini'
                  ? 'bg-indigo-50 text-indigo-700 ring-indigo-200'
                  : 'bg-amber-50 text-amber-800 ring-amber-200'
              "
              >{{ modeLabel() }}</span
            >
            <span
              class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset"
              [class]="connectionClasses(store.connectionState())"
            >
              <span
                class="size-1.5 rounded-full"
                [class]="
                  store.connectionState() === 'connected'
                    ? 'bg-emerald-500'
                    : store.connectionState() === 'reconnecting' || store.connectionState() === 'connecting'
                      ? 'bg-amber-500'
                      : 'bg-rose-500'
                "
                aria-hidden="true"
              ></span>
              {{ connectionLabel(store.connectionState()) }}
            </span>
          </div>

          <div class="ml-auto flex items-center gap-2">
            <span class="hidden text-xs text-slate-500 sm:inline">
              {{ store.unreadTotal() }} unread
            </span>
            <button
              type="button"
              class="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 lg:hidden"
              (click)="inboxOpen.set(true)"
            >
              Inbox
              @if (store.unreadTotal() > 0) {
                <span
                  class="ml-1 inline-flex min-w-4 items-center justify-center rounded-full bg-indigo-600 px-1 text-[10px] text-white"
                  >{{ store.unreadTotal() }}</span
                >
              }
            </button>
            <button
              type="button"
              class="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 xl:hidden"
              (click)="copilotOpen.set(true)"
            >
              Copilot
            </button>
          </div>
        </div>

        @if (store.listError()) {
          <div class="border-t border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800" role="alert">
            {{ store.listError() }}
            <button
              type="button"
              class="ml-2 font-semibold underline underline-offset-2"
              (click)="store.loadConversations()"
            >
              Retry
            </button>
          </div>
        }
      </header>

      <main
        class="grid min-h-0 flex-1 grid-cols-1 grid-rows-1 lg:grid-cols-[19rem_minmax(0,1fr)] xl:grid-cols-[20rem_minmax(0,1fr)_24rem]"
      >
        <section class="hidden min-h-0 border-r border-slate-200 lg:block" aria-label="Inbox">
          <app-inbox-list
            [conversations]="store.conversations()"
            [activeId]="store.activeId()"
            (select)="select($event)"
          />
        </section>

        <section class="min-h-0">
          <app-conversation-pane />
        </section>

        <section class="hidden min-h-0 border-l border-slate-200 xl:block" aria-label="Copilot">
          <app-copilot-panel />
        </section>
      </main>

      @if (inboxOpen()) {
        <div class="fixed inset-0 z-40 lg:hidden">
          <div
            class="absolute inset-0 bg-slate-900/40"
            aria-hidden="true"
            (click)="inboxOpen.set(false)"
          ></div>
          <div class="absolute inset-y-0 left-0 w-[88%] max-w-sm bg-white shadow-2xl">
            <div class="flex items-center justify-between border-b border-slate-200 px-3 py-2">
              <h2 class="text-sm font-semibold text-slate-900">Inbox</h2>
              <button
                type="button"
                class="rounded-md px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                (click)="inboxOpen.set(false)"
              >
                Close
              </button>
            </div>
            <div class="h-[calc(100%-3rem)]">
              <app-inbox-list
                [conversations]="store.conversations()"
                [activeId]="store.activeId()"
                (select)="select($event)"
              />
            </div>
          </div>
        </div>
      }

      @if (copilotOpen()) {
        <div class="fixed inset-0 z-40 xl:hidden">
          <div
            class="absolute inset-0 bg-slate-900/40"
            aria-hidden="true"
            (click)="copilotOpen.set(false)"
          ></div>
          <div class="absolute inset-y-0 right-0 w-[92%] max-w-sm bg-slate-50 shadow-2xl">
            <div class="flex items-center justify-between border-b border-slate-200 bg-white px-3 py-2">
              <h2 class="text-sm font-semibold text-slate-900">Copilot</h2>
              <button
                type="button"
                class="rounded-md px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                (click)="copilotOpen.set(false)"
              >
                Close
              </button>
            </div>
            <div class="h-[calc(100%-3rem)]">
              <app-copilot-panel />
            </div>
          </div>
        </div>
      }
    </div>
  `,
})
export class AgentWorkspace implements OnInit {
  readonly store = inject(ChatStore);
  private readonly copilot = inject(CopilotService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly inboxOpen = signal(false);
  readonly copilotOpen = signal(false);

  readonly connectionClasses = connectionClasses;
  readonly connectionLabel = connectionLabel;
  readonly modeLabel = computed(() => {
    const runtime = this.store.runtime();
    return runtime?.copilotMode === 'gemini' ? `Gemini · ${runtime.model}` : 'Demo mode';
  });

  constructor() {
    this.route.paramMap.subscribe((params) => {
      const id = params.get('id');
      if (id) {
        void this.openConversation(id);
      }
    });

    effect(() => {
      const id = this.store.activeId();
      untracked(() => this.copilot.abortOthers(id));
    });

    effect(() => {
      const id = this.store.activeId();
      if (!id) {
        return;
      }

      const revision = this.store.revisions()[id];
      const timeline = this.store.displayMessages()[id] ?? [];
      const last = timeline[timeline.length - 1];
      if (!revision || !last || last.status !== 'sent') {
        return;
      }

      untracked(() => this.copilot.observeRevision(id, revision, last.role));
    });
  }

  async ngOnInit(): Promise<void> {
    await this.store.init();

    const activeId = this.store.activeId();
    if (activeId && !this.store.conversations().some((conversation) => conversation.id === activeId)) {
      const first = this.store.conversations()[0]?.id;
      if (first) {
        await this.router.navigate(['/agent', first], { replaceUrl: true });
      }
    }
  }

  select(conversationId: string): void {
    this.inboxOpen.set(false);
    this.copilotOpen.set(false);
    void this.router.navigate(['/agent', conversationId]);
  }

  private async openConversation(id: string): Promise<void> {
    this.inboxOpen.set(false);
    this.copilotOpen.set(false);

    if (this.store.activeId() === id) {
      return;
    }

    await this.store.openConversation(id);
  }
}
