import { Component, DestroyRef, ElementRef, OnInit, computed, effect, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../core/api.service';
import { connectionClasses, connectionLabel, formatTime, initials } from '../core/format';
import { Message, MessageCreatedEvent, TimelineMessage } from '../core/models';
import { SignalrService } from '../core/signalr.service';

@Component({
  selector: 'app-customer-view',
  standalone: true,
  template: `
    <div class="flex h-dvh min-h-0 flex-col bg-slate-100">
      <header class="border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
        <div class="mx-auto flex max-w-2xl items-center gap-3">
          <span
            class="flex size-9 items-center justify-center rounded-xl bg-slate-900 text-sm font-black text-white"
            aria-hidden="true"
            >A</span
          >
          <div class="min-w-0 flex-1">
            <p class="text-sm font-semibold leading-tight text-slate-900">Acme Support</p>
            <p class="truncate text-[11px] leading-tight text-slate-500">
              {{ conversationTitle() }}
            </p>
          </div>
          <span class="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600"
            >Customer view</span
          >
          <span
            class="hidden items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset sm:inline-flex"
            [class]="connectionClasses(signalr.connectionState())"
          >
            <span
              class="size-1.5 rounded-full"
              [class]="signalr.connectionState() === 'connected' ? 'bg-emerald-500' : 'bg-amber-500'"
              aria-hidden="true"
            ></span>
            {{ connectionLabel(signalr.connectionState()) }}
          </span>
        </div>
      </header>

      <main class="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col">
        <div
          #scroller
          class="min-h-0 flex-1 overflow-y-auto px-4 py-5"
          role="log"
          aria-label="Your conversation with support"
        >
          @if (state() === 'loading') {
            <div class="space-y-3" aria-label="Loading conversation">
              <div class="h-16 w-2/3 animate-pulse rounded-2xl bg-white"></div>
              <div class="ml-auto h-12 w-1/2 animate-pulse rounded-2xl bg-white"></div>
            </div>
          } @else if (state() === 'error') {
            <div class="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800" role="alert">
              This demo conversation could not be loaded. Check that the API is running, then reload.
            </div>
          } @else if (messages().length === 0) {
            <p class="text-center text-sm text-slate-500">Start the conversation with a message.</p>
          } @else {
            <ol class="flex flex-col gap-3">
              @for (message of messages(); track message.clientMessageId) {
                <li class="flex" [class.justify-end]="message.role === 'customer'">
                  <div
                    class="max-w-[85%] rounded-2xl px-4 py-3 text-sm shadow-sm"
                    [class]="
                      message.role === 'customer'
                        ? 'bg-indigo-600 text-white'
                        : 'bg-white text-slate-800 ring-1 ring-slate-200'
                    "
                  >
                    <div
                      class="flex flex-wrap items-center gap-x-2 text-[10px] font-semibold uppercase tracking-wide"
                      [class]="message.role === 'customer' ? 'text-indigo-100' : 'text-slate-500'"
                    >
                      <span>{{ message.role === 'customer' ? 'You' : 'Support' }}</span>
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
                      <button
                        type="button"
                        class="mt-2 rounded-md bg-white px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                        (click)="retry(message)"
                      >
                        Retry
                      </button>
                    }
                  </div>
                </li>
              }
            </ol>
          }
        </div>

        <div class="border-t border-slate-200 bg-white px-4 py-3">
          <label for="customer-composer" class="sr-only">Message support</label>
          <textarea
            id="customer-composer"
            rows="2"
            maxlength="4000"
            class="w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
            placeholder="Type your message…"
            [value]="composer()"
            (input)="onInput($event)"
            (keydown.enter)="onEnter($event)"
          ></textarea>
          <div class="mt-2 flex items-center justify-between gap-2">
            <p class="text-[11px] text-slate-500">
              Demo customer view · private agent drafts never reach this page.
            </p>
            <button
              type="button"
              class="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 disabled:cursor-not-allowed disabled:bg-slate-300"
              [disabled]="!composer().trim() || sending()"
              (click)="send()"
            >
              {{ sending() ? 'Sending…' : 'Send message' }}
            </button>
          </div>
        </div>
      </main>
    </div>
  `,
})
export class CustomerView implements OnInit {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  readonly signalr = inject(SignalrService);

  readonly scroller = viewChild<ElementRef<HTMLDivElement>>('scroller');
  readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  readonly persisted = signal<Message[]>([]);
  readonly pending = signal<TimelineMessage[]>([]);
  readonly composer = signal('');
  readonly sending = signal(false);
  readonly customerName = signal('');
  readonly subject = signal('');
  readonly conversationTitle = computed(() =>
    this.subject() ? `${this.subject()} · ${this.customerName()}` : 'Demo conversation',
  );

  private conversationId = '';

  readonly messages = computed<TimelineMessage[]>(() => {
    const persisted = this.persisted().map((message) => ({
      ...message,
      status: 'sent' as const,
    }));
    const pending = this.pending().filter(
      (item) => !persisted.some((message) => message.clientMessageId === item.clientMessageId),
    );
    return [...persisted, ...pending].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  });

  readonly time = formatTime;
  readonly initials = initials;
  readonly connectionClasses = connectionClasses;
  readonly connectionLabel = connectionLabel;

  constructor() {
    this.signalr.messageCreated$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((event) => this.onMessageCreated(event));

    this.signalr.reconnected$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => void this.load(true));

    effect(() => {
      this.messages();
      requestAnimationFrame(() => {
        const element = this.scroller()?.nativeElement;
        element?.scrollTo({ top: element.scrollHeight, behavior: 'smooth' });
      });
    });
  }

  ngOnInit(): void {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const id = params.get('id');
      if (id && id !== this.conversationId) {
        this.conversationId = id;
        void this.load(true);
      }
    });

    void this.signalr.start();
  }

  async load(force = false): Promise<void> {
    if (!this.conversationId) {
      return;
    }

    if (force) {
      this.state.set('loading');
    }

    try {
      const response = await firstValueFrom(this.api.getMessages(this.conversationId));
      this.persisted.set(response.messages);
      this.customerName.set(response.customerName);
      this.subject.set(response.subject);
      this.state.set('ready');

      const known = new Set(response.messages.map((message) => message.clientMessageId));
      this.pending.update((items) =>
        items.filter((item) => !known.has(item.clientMessageId)),
      );
    } catch {
      this.state.set('error');
    }
  }

  onInput(event: Event): void {
    this.composer.set((event.target as HTMLTextAreaElement).value);
  }

  onEnter(event: Event): void {
    const keyboardEvent = event as KeyboardEvent;
    if (keyboardEvent.shiftKey || keyboardEvent.isComposing) {
      return;
    }
    keyboardEvent.preventDefault();
    void this.send();
  }

  async send(): Promise<void> {
    const text = this.composer().trim();
    if (!text || this.sending() || !this.conversationId) {
      return;
    }

    await this.dispatch(text, crypto.randomUUID());
  }

  async retry(message: TimelineMessage): Promise<void> {
    const item = this.pending().find((pending) => pending.clientMessageId === message.clientMessageId);
    if (item) {
      this.pending.update((items) =>
        items.map((pending) =>
          pending.clientMessageId === item.clientMessageId ? { ...pending, status: 'pending' } : pending,
        ),
      );
      await this.dispatch(item.text, item.clientMessageId);
    }
  }

  private async dispatch(text: string, clientMessageId: string): Promise<void> {
    this.composer.set('');
    this.sending.set(true);
    this.appendPending(text, clientMessageId);

    try {
      const response = await firstValueFrom(
        this.api.sendMessage(this.conversationId, {
          clientMessageId,
          role: 'customer',
          text,
        }),
      );
      this.applyMessage(response.message);
    } catch {
      this.pending.update((items) =>
        items.map((item) =>
          item.clientMessageId === clientMessageId
            ? {
                ...item,
                status: 'failed',
                error: 'Not delivered. Retry uses the same message id.',
              }
            : item,
        ),
      );
      if (!this.composer()) {
        this.composer.set(text);
      }
    } finally {
      this.sending.set(false);
    }
  }

  private appendPending(text: string, clientMessageId: string): void {
    this.pending.update((items) => [
      ...items.filter((item) => item.clientMessageId !== clientMessageId),
      {
        id: clientMessageId,
        clientMessageId,
        role: 'customer',
        text,
        createdAt: new Date().toISOString(),
        revision: 0,
        status: 'pending',
      },
    ]);
  }

  private onMessageCreated(event: MessageCreatedEvent): void {
    if (event.conversationId !== this.conversationId) {
      return;
    }

    this.applyMessage(event.message);
  }

  private applyMessage(message: Message): void {
    this.persisted.update((messages) => {
      if (
        messages.some(
          (existing) => existing.id === message.id || existing.clientMessageId === message.clientMessageId,
        )
      ) {
        return messages;
      }
      return [...messages, message].sort(
        (a, b) => a.revision - b.revision || a.createdAt.localeCompare(b.createdAt),
      );
    });
    this.pending.update((items) =>
      items.filter((item) => item.clientMessageId !== message.clientMessageId),
    );
  }
}
