import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import {
  ConversationPreview,
  Message,
  MessageCreatedEvent,
  Role,
  RuntimeConfig,
  SendMessageResponse,
  TimelineMessage,
  TimelineStatus,
} from './models';
import { SignalrService } from './signalr.service';

export interface PendingMessage {
  conversationId: string;
  clientMessageId: string;
  role: Role;
  text: string;
  createdAt: string;
  status: 'pending' | 'failed';
  error?: string;
}

@Injectable({ providedIn: 'root' })
export class ChatStore {
  private readonly api = inject(ApiService);
  private readonly signalr = inject(SignalrService);
  private initPromise: Promise<void> | null = null;

  readonly conversations = signal<ConversationPreview[]>([]);
  readonly runtime = signal<RuntimeConfig | null>(null);
  readonly activeId = signal<string | null>(null);
  readonly messages = signal<Record<string, Message[]>>({});
  readonly revisions = signal<Record<string, number>>({});
  readonly facts = signal<Record<string, string[]>>({});
  readonly composers = signal<Record<string, string>>({});
  readonly pending = signal<PendingMessage[]>([]);
  readonly sending = signal<Record<string, boolean>>({});
  readonly listState = signal<'idle' | 'loading' | 'ready' | 'error'>('idle');
  readonly messageStates = signal<Record<string, 'loading' | 'ready' | 'error'>>({});
  readonly listError = signal<string | null>(null);
  readonly messageErrors = signal<Record<string, string>>({});
  readonly connectionState = this.signalr.connectionState;

  readonly unreadTotal = computed(() =>
    this.conversations().reduce((total, conversation) => total + conversation.unreadForAgent, 0),
  );

  readonly activePreview = computed(
    () => this.conversations().find((conversation) => conversation.id === this.activeId()) ?? null,
  );

  readonly displayMessages = computed<Record<string, TimelineMessage[]>>(() => {
    const pending = this.pending();
    const result: Record<string, TimelineMessage[]> = {};

    for (const [conversationId, messages] of Object.entries(this.messages())) {
      const conversationPending = pending.filter(
        (item) =>
          item.conversationId === conversationId &&
          !messages.some((message) => message.clientMessageId === item.clientMessageId),
      );

      const timeline: TimelineMessage[] = [
        ...messages.map((message) => ({ ...message, status: 'sent' as TimelineStatus })),
        ...conversationPending.map((item) => ({
          id: item.clientMessageId,
          clientMessageId: item.clientMessageId,
          role: item.role,
          text: item.text,
          createdAt: item.createdAt,
          revision: 0,
          status: item.status as TimelineStatus,
          error: item.error,
        })),
      ];

      timeline.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      result[conversationId] = timeline;
    }

    return result;
  });

  constructor() {
    this.signalr.messageCreated$.subscribe((event) => this.handleMessageCreated(event));
    this.signalr.conversationRead$.subscribe((event) =>
      this.updateUnread(event.conversationId, event.unreadForAgent),
    );
    this.signalr.reconnected$.subscribe(() => void this.refreshAfterReconnect());
  }

  init(): Promise<void> {
    this.initPromise ??= this.bootstrap();
    return this.initPromise;
  }

  private async bootstrap(): Promise<void> {
    await Promise.allSettled([
      this.loadConversations(),
      this.loadRuntime(),
      this.signalr.start(),
    ]);
  }

  async loadConversations(): Promise<void> {
    this.listState.set('loading');
    try {
      const conversations = await firstValueFrom(this.api.getConversations());
      this.conversations.set(conversations);
      this.listState.set('ready');
      this.listError.set(null);
      this.listRetryScheduled = false;
    } catch {
      this.listState.set('error');
      this.listError.set('Could not load conversations. The API may still be starting.');

      // The dev proxy and database can need a moment on a cold start: retry once.
      if (!this.listRetryScheduled && this.conversations().length === 0) {
        this.listRetryScheduled = true;
        setTimeout(() => void this.loadConversations(), 1500);
      }
    }
  }

  private listRetryScheduled = false;

  private async loadRuntime(): Promise<void> {
    try {
      this.runtime.set(await firstValueFrom(this.api.getConfig()));
    } catch {
      // Mode badge is optional; the workspace stays usable.
    }
  }

  async openConversation(id: string): Promise<void> {
    this.activeId.set(id);
    await this.ensureMessages(id);
    void this.markRead(id);
  }

  async ensureMessages(id: string, force = false): Promise<void> {
    if (!force && this.messageStates()[id] === 'ready') {
      return;
    }

    this.messageStates.update((states) => ({ ...states, [id]: 'loading' }));
    try {
      const response = await firstValueFrom(this.api.getMessages(id));
      this.messages.update((messages) => ({ ...messages, [id]: response.messages }));
      this.revisions.update((revisions) => ({ ...revisions, [id]: response.revision }));
      this.facts.update((facts) => ({ ...facts, [id]: response.verifiedFacts }));
      this.messageStates.update((states) => ({ ...states, [id]: 'ready' }));
      this.clearMessageError(id);

      const known = new Set(response.messages.map((message) => message.clientMessageId));
      this.pending.update((items) =>
        items.filter((item) => !(item.conversationId === id && known.has(item.clientMessageId))),
      );

      this.conversations.update((conversations) =>
        conversations.map((conversation) =>
          conversation.id === id
            ? {
                ...conversation,
                revision: response.revision,
                unreadForAgent: response.unreadForAgent,
              }
            : conversation,
        ),
      );
    } catch {
      this.messageStates.update((states) => ({ ...states, [id]: 'error' }));
      this.messageErrors.update((errors) => ({
        ...errors,
        [id]: 'Could not load messages. Reconnecting may help.',
      }));
    }
  }

  async markRead(id: string): Promise<void> {
    this.updateUnread(id, 0);
    try {
      await firstValueFrom(this.api.markRead(id));
    } catch {
      // Optimistic read state is safe to keep; the unread count recovers on refresh.
    }
  }

  setComposer(id: string, text: string): void {
    this.composers.update((composers) => ({ ...composers, [id]: text }));
  }

  applyReply(id: string, text: string): void {
    this.setComposer(id, text);
  }

  async send(id: string, role: Role = 'agent'): Promise<void> {
    const text = (this.composers()[id] ?? '').trim();
    if (!text || this.sending()[id]) {
      return;
    }

    if (role === 'agent') {
      this.setComposer(id, '');
    }

    await this.dispatch(id, role, text, crypto.randomUUID());
  }

  async retry(pending: PendingMessage): Promise<void> {
    await this.dispatch(pending.conversationId, pending.role, pending.text, pending.clientMessageId);
  }

  private async dispatch(id: string, role: Role, text: string, clientMessageId: string): Promise<void> {
    this.sending.update((sending) => ({ ...sending, [id]: true }));
    const pending: PendingMessage = {
      conversationId: id,
      clientMessageId,
      role,
      text,
      createdAt: new Date().toISOString(),
      status: 'pending',
    };

    this.pending.update((items) => [
      ...items.filter((item) => item.clientMessageId !== clientMessageId),
      pending,
    ]);

    try {
      const response = await firstValueFrom(
        this.api.sendMessage(id, { clientMessageId, role, text }),
      );
      this.applyMessage(id, response.message);
      this.revisions.update((revisions) => ({
        ...revisions,
        [id]: Math.max(revisions[id] ?? 0, response.revision),
      }));
      this.pending.update((items) =>
        items.filter((item) => item.clientMessageId !== clientMessageId),
      );
      this.updatePreviewAfterSend(id, response);
    } catch {
      this.pending.update((items) =>
        items.map((item) =>
          item.clientMessageId === clientMessageId
            ? {
                ...item,
                status: 'failed',
                error: 'Not delivered. Retry uses the same message id, so a duplicate cannot be created.',
              }
            : item,
        ),
      );

      if (!(this.composers()[id] ?? '').trim()) {
        this.setComposer(id, text);
      }
    } finally {
      this.sending.update((sending) => ({ ...sending, [id]: false }));
    }
  }

  private handleMessageCreated(event: MessageCreatedEvent): void {
    const isActive = this.activeId() === event.conversationId;

    this.applyMessage(event.conversationId, event.message);
    this.revisions.update((revisions) => ({
      ...revisions,
      [event.conversationId]: Math.max(
        revisions[event.conversationId] ?? 0,
        event.revision,
      ),
    }));
    this.pending.update((items) =>
      items.filter(
        (item) =>
          !(
            item.conversationId === event.conversationId &&
            item.clientMessageId === event.message.clientMessageId
          ),
      ),
    );
    this.updatePreview(event, isActive ? 0 : event.unreadForAgent);

    if (isActive && event.message.role === 'customer') {
      void this.markRead(event.conversationId);
    }
  }

  private applyMessage(conversationId: string, message: Message): void {
    this.messages.update((messages) => {
      const current = messages[conversationId] ?? [];
      if (
        current.some(
          (existing) =>
            existing.id === message.id || existing.clientMessageId === message.clientMessageId,
        )
      ) {
        return messages;
      }

      const next = [...current, message].sort(
        (a, b) => a.revision - b.revision || a.createdAt.localeCompare(b.createdAt),
      );
      return { ...messages, [conversationId]: next };
    });
  }

  private updatePreview(event: MessageCreatedEvent, unread: number): void {
    this.conversations.update((conversations) => {
      const existing = conversations.find((conversation) => conversation.id === event.conversationId);
      if (!existing) {
        void this.loadConversations();
        return conversations;
      }

      const updated: ConversationPreview = {
        ...existing,
        lastMessagePreview: event.message.text,
        lastActivityAt: event.message.createdAt,
        revision: event.revision,
        unreadForAgent: unread,
      };

      return [updated, ...conversations.filter((conversation) => conversation.id !== event.conversationId)].sort(
        (a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt),
      );
    });
  }

  private updatePreviewAfterSend(id: string, response: SendMessageResponse): void {
    this.conversations.update((conversations) => {
      const existing = conversations.find((conversation) => conversation.id === id);
      if (!existing) {
        return conversations;
      }

      const updated: ConversationPreview = {
        ...existing,
        lastMessagePreview: response.message.text,
        lastActivityAt: response.message.createdAt,
        revision: response.revision,
        unreadForAgent: response.unreadForAgent,
      };

      return [updated, ...conversations.filter((conversation) => conversation.id !== id)].sort((a, b) =>
        b.lastActivityAt.localeCompare(a.lastActivityAt),
      );
    });
  }

  private updateUnread(id: string, unread: number): void {
    this.conversations.update((conversations) =>
      conversations.map((conversation) =>
        conversation.id === id ? { ...conversation, unreadForAgent: unread } : conversation,
      ),
    );
  }

  private clearMessageError(id: string): void {
    const errors = { ...this.messageErrors() };
    delete errors[id];
    this.messageErrors.set(errors);
  }

  private async refreshAfterReconnect(): Promise<void> {
    await this.loadConversations();
    const id = this.activeId();
    if (id) {
      await this.ensureMessages(id, true);
    }
  }
}
