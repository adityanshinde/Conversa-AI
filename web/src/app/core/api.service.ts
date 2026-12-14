import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import {
  AnalysisResponse,
  ConversationPreview,
  MessageListResponse,
  RuntimeConfig,
  SendMessageResponse,
} from './models';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  getConfig(): Observable<RuntimeConfig> {
    return this.http.get<RuntimeConfig>('/api/config');
  }

  getConversations(): Observable<ConversationPreview[]> {
    return this.http.get<ConversationPreview[]>('/api/conversations');
  }

  getMessages(conversationId: string): Observable<MessageListResponse> {
    return this.http.get<MessageListResponse>(`/api/conversations/${conversationId}/messages`);
  }

  sendMessage(
    conversationId: string,
    body: { clientMessageId: string; role: 'customer' | 'agent'; text: string },
  ): Observable<SendMessageResponse> {
    return this.http.post<SendMessageResponse>(`/api/conversations/${conversationId}/messages`, body);
  }

  markRead(conversationId: string): Observable<void> {
    return this.http.post<void>(`/api/conversations/${conversationId}/read`, {});
  }

  analyze(conversationId: string, revision: number): Observable<AnalysisResponse> {
    return this.http.post<AnalysisResponse>(`/api/conversations/${conversationId}/copilot/analysis`, {
      revision,
    });
  }
}
