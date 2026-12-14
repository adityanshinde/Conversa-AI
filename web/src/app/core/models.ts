export type Role = 'customer' | 'agent';
export type Sentiment = 'positive' | 'neutral' | 'negative' | 'mixed';

export interface ConversationPreview {
  id: string;
  customerName: string;
  subject: string;
  caseReference: string;
  caseKey: string;
  lastMessagePreview: string;
  lastActivityAt: string;
  unreadForAgent: number;
  revision: number;
  latestSentiment: Sentiment | null;
}

export interface Message {
  id: string;
  clientMessageId: string;
  role: Role;
  text: string;
  createdAt: string;
  revision: number;
}

export interface MessageListResponse {
  id: string;
  customerName: string;
  subject: string;
  caseReference: string;
  caseKey: string;
  revision: number;
  unreadForAgent: number;
  messages: Message[];
  verifiedFacts: string[];
}

export interface SendMessageResponse {
  message: Message;
  revision: number;
  unreadForAgent: number;
  duplicate: boolean;
}

export interface Analysis {
  sourceRevision: number;
  sentiment: Sentiment;
  intent: string;
  summary: string;
  nextAction: string;
  provider: string;
  createdAt: string;
}

export interface AnalysisResponse {
  latest: Analysis;
  history: Analysis[];
}

export interface RuntimeConfig {
  copilotMode: 'demo' | 'gemini';
  model: string;
  environment: string;
}

export interface MessageCreatedEvent {
  conversationId: string;
  message: Message;
  revision: number;
  unreadForAgent: number;
}

export interface ConversationReadEvent {
  conversationId: string;
  unreadForAgent: number;
}

export type TimelineStatus = 'sent' | 'pending' | 'failed';

export interface TimelineMessage {
  id: string;
  clientMessageId: string;
  role: Role;
  text: string;
  createdAt: string;
  revision: number;
  status: TimelineStatus;
  error?: string;
}

export type DraftStatus = 'idle' | 'streaming' | 'complete' | 'stopped' | 'interrupted' | 'failed';

export interface DraftState {
  conversationId: string;
  requestId: string | null;
  revision: number;
  status: DraftStatus;
  text: string;
  firstChunkMs: number | null;
  durationMs: number | null;
  provider: string | null;
  error: string | null;
}

export type AnalysisStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface AnalysisState {
  conversationId: string;
  status: AnalysisStatus;
  forRevision: number;
  latest: Analysis | null;
  history: Analysis[];
  error: string | null;
}

export type ConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'unavailable';
