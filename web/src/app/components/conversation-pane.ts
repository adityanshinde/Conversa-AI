import { Component, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ChatStore } from '../core/chat-store';
import {
  caseAvatarClasses,
  formatTime,
  initials,
  sentimentClasses,
  sentimentLabel,
} from '../core/format';
import { TimelineMessage } from '../core/models';

@Component({
  selector: 'app-conversation-pane',
  standalone: true,
  imports: [RouterLink],
  template: `
    <section class="flex h-full min-h-0 flex-col bg-slate-100" aria-label="Conversation">
      @if (conversation(); as conversation) {
        <header class="flex items-start gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
          <span
            class="flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold"
            [class]="caseAvatarClasses(conversation.caseKey)"
            aria-hidden="true"
            >{{ initials(conversation.customerName) }}</span
          >
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h1 class="truncate text-base font-semibold text-slate-900">
                {{ conversation.customerName }}
              </h1>
              <span
                class="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset"
                [class]="sentimentClasses(conversation.latestSentiment)"
                >{{ sentimentLabel(conversation.latestSentiment) }}</span
              >
              <span class="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                {{ conversation.caseReference }} · revision {{ conversation.revision }}
              </span>
            </div>
            <p class="mt-0.5 truncate text-sm text-slate-600">{{ conversation.subject }}</p>
          </div>
          <a
            class="shrink-0 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
            [routerLink]="['/customer', conversation.id]"
            target="_blank"
            rel="noopener"
            >Customer view ↗</a
          >
        </header>
      } @else {
        <header class="border-b border-slate-200 bg-white px-6 py-4">
          <h1 class="text-base font-semibold text-slate-900">Conversation</h1>
          <p class="text-sm text-slate-500">Loading conversation…</p>
        </header>
      }

      <div class="relative min-h-0 flex-1">
        <div
          #scroller
          class="h-full overflow-y-auto px-4 py-5 sm:px-6"
          role="log"
          aria-label="Message timeline"
          (scroll)="onScroll()"
        >
          @if (loading()) {
            <div class="space-y-3" aria-label="Loading messages">
              <div class="h-16 w-2/3 animate-pulse rounded-2xl bg-white"></div>
              <div class="ml-auto h-20 w-3/5 animate-pulse rounded-2xl bg-white"></div>
              <div class="h-16 w-1/2 animate-pulse rounded-2xl bg-white"></div>
            </div>
          } @else if (loadError()) {
            <div class="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800" role="alert">
              {{ loadError() }}
            </div>
          } @else if (messages().length === 0) {
            <div class="flex h-full items-center justify-center text-sm text-slate-500">
              No messages yet. Send the first reply.
            </div>
          } @else {
            <ol class="mx-auto flex max-w-3xl flex-col gap-3">
              @for (message of messages(); track message.clientMessageId) {
                <li class="flex" [class.justify-end]="message.role === 'agent'">
                  <div
                    class="max-w-[85%] rounded-2xl px-4 py-3 text-sm shadow-sm sm:max-w-[75%]"
                    [class]="
                      message.role === 'agent'
                        ? 'bg-indigo-600 text-white'
                        : 'bg-white text-slate-800 ring-1 ring-slate-200'
                    "
                  >
                    <div
                      class="flex flex-wrap items-center gap-x-2 text-[10px] font-semibold uppercase tracking-wide"
                      [class]="message.role === 'agent' ? 'text-indigo-100' : 'text-slate-500'"
                    >
                      <span>{{ message.role === 'agent' ? 'You · agent' : conversation()?.customerName }}</span>
                      <time [attr.datetime]="message.createdAt">{{ time(message.createdAt) }}</time>
                      @if (message.status === 'pending') {
                        <span role="status">Sending…</span>
                      }
                      @if (message.status === 'failed') {
                        <span class="text-rose-200">Not delivered</span>
                      }
                    </div>
                    <p class="mt-1 whitespace-pre-wrap break-words">{{ message.text }}</p>
                    @if (message.status === 'failed') {
                      <div class="mt-2 flex items-center gap-2">
                        <button
                          type="button"
                          class="rounded-md bg-white px-2.5 py-1 text-xs font-semibold text-rose-700 shadow-sm hover:bg-rose-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                          (click)="retry(message)"
                        >
                          Retry delivery
                        </button>
                        <span class="text-[11px] text-rose-100">Same message id, no duplicate.</span>
                      </div>
                    }
                  </div>
                </li>
              }
            </ol>
          }
        </div>

        @if (newBelow()) {
          <button
            type="button"
            class="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white shadow-lg hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
            (click)="scrollToBottom('smooth')"
          >
            New messages ↓
          </button>
        }
      </div>

      <footer class="border-t border-slate-200 bg-white px-4 py-3 sm:px-6">
        <label for="agent-composer" class="sr-only">Reply to the customer</label>
        <textarea
          id="agent-composer"
          rows="3"
          class="w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
          placeholder="Write a reply, or use the copilot suggestion…"
          maxlength="4000"
          [value]="composer()"
          [disabled]="!conversation()"
          (input)="onComposerInput($event)"
          (keydown.enter)="onEnter($event)"
        ></textarea>
        <div class="mt-2 flex flex-wrap items-center justify-between gap-2">
          <p class="text-[11px] text-slate-500">
            Enter sends · Shift+Enter adds a line · only Send delivers
            @if (composer().length > 3600) {
              <span class="font-semibold text-amber-700">· {{ composer().length }}/4000</span>
            }
          </p>
          <button
            type="button"
            class="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 disabled:cursor-not-allowed disabled:bg-slate-300"
            [disabled]="!composer().trim() || sending() || !conversation()"
            (click)="send()"
          >
            @if (sending()) {
              <span class="size-2 animate-pulse rounded-full bg-white" aria-hidden="true"></span>
              Sending…
            } @else {
              Send reply
            }
          </button>
        </div>
      </footer>
    </section>
  `,
})
export class ConversationPane {
  private readonly store = inject(ChatStore);

  readonly scroller = viewChild<ElementRef<HTMLDivElement>>('scroller');
  readonly newBelow = signal(false);

  readonly conversation = computed(() => this.store.activePreview());
  readonly messages = computed(() => {
    const id = this.store.activeId();
    return id ? (this.store.displayMessages()[id] ?? []) : [];
  });
  readonly loading = computed(() => {
    const id = this.store.activeId();
    return !!id && this.store.messageStates()[id] === 'loading';
  });
  readonly loadError = computed(() => {
    const id = this.store.activeId();
    return (id && this.store.messageErrors()[id]) || '';
  });
  readonly composer = computed(() => {
    const id = this.store.activeId();
    return id ? (this.store.composers()[id] ?? '') : '';
  });
  readonly sending = computed(() => {
    const id = this.store.activeId();
    return id ? !!this.store.sending()[id] : false;
  });

  readonly initials = initials;
  readonly time = formatTime;
  readonly sentimentClasses = sentimentClasses;
  readonly sentimentLabel = sentimentLabel;
  readonly caseAvatarClasses = caseAvatarClasses;

  private lastConversationId: string | null = null;
  private lastCount = -1;
  private forceScroll = false;

  constructor() {
    effect(() => {
      const conversationId = this.store.activeId();
      const messages = this.messages();

      if (conversationId !== this.lastConversationId) {
        this.lastConversationId = conversationId;
        this.lastCount = -1;
        this.forceScroll = true;
        this.newBelow.set(false);
      }

      if (messages.length === this.lastCount) {
        return;
      }

      this.lastCount = messages.length;
      if (this.forceScroll || this.isNearBottom()) {
        this.forceScroll = false;
        this.scrollToBottom('auto');
      } else {
        this.newBelow.set(true);
      }
    });
  }

  onComposerInput(event: Event): void {
    const id = this.store.activeId();
    if (id) {
      this.store.setComposer(id, (event.target as HTMLTextAreaElement).value);
    }
  }

  onEnter(event: Event): void {
    const keyboardEvent = event as KeyboardEvent;
    if (keyboardEvent.shiftKey || keyboardEvent.isComposing) {
      return;
    }

    keyboardEvent.preventDefault();
    this.send();
  }

  send(): void {
    const id = this.store.activeId();
    if (id) {
      void this.store.send(id, 'agent');
    }
  }

  retry(message: TimelineMessage): void {
    const pending = this.store
      .pending()
      .find((item) => item.clientMessageId === message.clientMessageId);
    if (pending) {
      void this.store.retry(pending);
    }
  }

  onScroll(): void {
    if (this.isNearBottom()) {
      this.newBelow.set(false);
    }
  }

  scrollToBottom(behavior: ScrollBehavior): void {
    this.newBelow.set(false);
    requestAnimationFrame(() => {
      const element = this.scroller()?.nativeElement;
      element?.scrollTo({ top: element.scrollHeight, behavior });
    });
  }

  private isNearBottom(): boolean {
    const element = this.scroller()?.nativeElement;
    if (!element) {
      return true;
    }
    return element.scrollHeight - element.scrollTop - element.clientHeight < 96;
  }
}
