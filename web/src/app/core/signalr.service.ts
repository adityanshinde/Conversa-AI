import { Injectable, inject, signal } from '@angular/core';
import { HubConnection, HubConnectionBuilder, LogLevel } from '@microsoft/signalr';
import { Subject } from 'rxjs';
import { ConnectionState, ConversationReadEvent, MessageCreatedEvent } from './models';

@Injectable({ providedIn: 'root' })
export class SignalrService {
  readonly connectionState = signal<ConnectionState>('connecting');
  readonly messageCreated$ = new Subject<MessageCreatedEvent>();
  readonly conversationRead$ = new Subject<ConversationReadEvent>();
  readonly reconnected$ = new Subject<void>();

  private connection: HubConnection | null = null;
  private startPromise: Promise<void> | null = null;

  start(): Promise<void> {
    this.startPromise ??= this.connect();
    return this.startPromise;
  }

  private async connect(): Promise<void> {
    const connection = new HubConnectionBuilder()
      .withUrl('/hubs/chat')
      .withAutomaticReconnect([0, 1000, 3000, 5000, 10000])
      .withServerTimeout(15_000)
      .withKeepAliveInterval(5_000)
      .configureLogging(LogLevel.Warning)
      .build();

    connection.on('MessageCreated', (payload: MessageCreatedEvent) => this.messageCreated$.next(payload));
    connection.on('ConversationRead', (payload: ConversationReadEvent) => this.conversationRead$.next(payload));
    connection.onreconnecting(() => this.connectionState.set('reconnecting'));
    connection.onreconnected(() => {
      this.connectionState.set('connected');
      this.reconnected$.next();
    });
    connection.onclose(() => this.connectionState.set('disconnected'));

    try {
      await connection.start();
      this.connectionState.set('connected');
    } catch {
      this.connectionState.set('unavailable');
    }

    this.connection = connection;
  }
}
