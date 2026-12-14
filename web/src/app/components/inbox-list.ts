import { Component, computed, input, output, signal } from '@angular/core';
import { ConversationPreview } from '../core/models';
import {
  caseAvatarClasses,
  formatRelative,
  initials,
  sentimentClasses,
  sentimentLabel,
} from '../core/format';

@Component({
  selector: 'app-inbox-list',
  standalone: true,
  template: `
    <div class="flex h-full min-h-0 flex-col bg-white">
      <div class="border-b border-slate-200 p-3">
        <label for="inbox-search" class="sr-only">Search conversations</label>
        <div class="relative">
          <svg
            class="pointer-events-none absolute left-3 top-2.5 size-4 text-slate-400"
            viewBox="0 0 20 20"
            fill="currentColor"
            aria-hidden="true"
          >
            <path
              fill-rule="evenodd"
              d="M9 3.5a5.5 5.5 0 1 0 3.4 9.84l3.63 3.63a.75.75 0 1 0 1.06-1.06l-3.63-3.63A5.5 5.5 0 0 0 9 3.5ZM5 9a4 4 0 1 1 8 0 4 4 0 0 1-8 0Z"
              clip-rule="evenodd"
            />
          </svg>
          <input
            id="inbox-search"
            type="search"
            autocomplete="off"
            placeholder="Search name, case or message"
            class="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
            [value]="search()"
            (input)="onSearch($event)"
          />
        </div>
      </div>

      <ul class="min-h-0 flex-1 overflow-y-auto" aria-label="Conversations">
        @for (conversation of filtered(); track conversation.id) {
          <li>
            <button
              type="button"
              class="w-full border-b border-slate-100 px-3 py-3 text-left transition hover:bg-slate-50 focus:bg-indigo-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-400"
              [class.bg-indigo-50]="conversation.id === activeId()"
              [attr.aria-current]="conversation.id === activeId() ? 'true' : null"
              (click)="select.emit(conversation.id)"
            >
              <div class="flex items-start gap-3">
                <span
                  class="flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                  [class]="caseAvatarClasses(conversation.caseKey)"
                  aria-hidden="true"
                  >{{ initials(conversation.customerName) }}</span
                >
                <span class="min-w-0 flex-1">
                  <span class="flex items-baseline justify-between gap-2">
                    <span class="truncate text-sm font-semibold text-slate-900">{{
                      conversation.customerName
                    }}</span>
                    <span class="shrink-0 text-[11px] text-slate-500">{{
                      relative(conversation.lastActivityAt)
                    }}</span>
                  </span>
                  <span class="mt-0.5 flex items-center gap-2">
                    <span class="truncate text-xs font-medium text-slate-600">{{
                      conversation.subject
                    }}</span>
                    @if (conversation.unreadForAgent > 0) {
                      <span
                        class="ml-auto inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px] font-semibold text-white"
                        [attr.aria-label]="conversation.unreadForAgent + ' unread messages'"
                        >{{ conversation.unreadForAgent }}</span
                      >
                    }
                  </span>
                  <span class="mt-1 block truncate text-xs text-slate-500">{{
                    conversation.lastMessagePreview
                  }}</span>
                  <span class="mt-1.5 flex items-center gap-2">
                    <span
                      class="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset"
                      [class]="sentimentClasses(conversation.latestSentiment)"
                      >{{ sentimentLabel(conversation.latestSentiment) }}</span
                    >
                    <span class="text-[10px] font-medium uppercase tracking-wide text-slate-400">{{
                      conversation.caseReference
                    }}</span>
                  </span>
                </span>
              </div>
            </button>
          </li>
        } @empty {
          <li class="px-4 py-10 text-center text-sm text-slate-500">
            @if (search().trim()) {
              No conversations match “{{ search() }}”.
            } @else {
              No conversations yet.
            }
          </li>
        }
      </ul>
    </div>
  `,
})
export class InboxList {
  readonly conversations = input.required<ConversationPreview[]>();
  readonly activeId = input.required<string | null>();
  readonly select = output<string>();

  readonly search = signal('');
  readonly filtered = computed(() => {
    const query = this.search().trim().toLowerCase();
    if (!query) {
      return this.conversations();
    }

    return this.conversations().filter((conversation) =>
      [conversation.customerName, conversation.subject, conversation.lastMessagePreview, conversation.caseReference]
        .join(' ')
        .toLowerCase()
        .includes(query),
    );
  });

  readonly initials = initials;
  readonly relative = formatRelative;
  readonly sentimentClasses = sentimentClasses;
  readonly sentimentLabel = sentimentLabel;
  readonly caseAvatarClasses = caseAvatarClasses;

  onSearch(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
  }
}
