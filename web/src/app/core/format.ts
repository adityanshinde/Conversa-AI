import { ConnectionState, Sentiment } from './models';

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

export function formatTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

export function formatRelative(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) {
    return '';
  }

  const minutes = Math.max(0, Math.round((Date.now() - then) / 60000));
  if (minutes < 1) {
    return 'now';
  }
  if (minutes < 60) {
    return `${minutes}m ago`;
  }

  const hours = Math.round(minutes / 60);
  if (hours < 24) {
    return `${hours}h ago`;
  }

  const days = Math.round(hours / 24);
  return `${days}d ago`;
}

export function sentimentLabel(sentiment: Sentiment | null): string {
  if (!sentiment) {
    return 'Not analysed';
  }
  return sentiment.charAt(0).toUpperCase() + sentiment.slice(1);
}

export function sentimentClassesForHistory(sentiment: Sentiment | null): string {
  return sentimentClasses(sentiment);
}

export function sentimentClasses(sentiment: Sentiment | null): string {
  switch (sentiment) {
    case 'positive':
      return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
    case 'negative':
      return 'bg-rose-50 text-rose-700 ring-rose-200';
    case 'mixed':
      return 'bg-amber-50 text-amber-700 ring-amber-200';
    case 'neutral':
      return 'bg-slate-100 text-slate-600 ring-slate-200';
    default:
      return 'bg-slate-100 text-slate-500 ring-slate-200';
  }
}

export function caseAvatarClasses(caseKey: string): string {
  switch (caseKey) {
    case 'refund':
      return 'bg-amber-100 text-amber-800';
    case 'delivery':
      return 'bg-sky-100 text-sky-800';
    case 'billing':
      return 'bg-violet-100 text-violet-800';
    case 'login':
      return 'bg-emerald-100 text-emerald-800';
    default:
      return 'bg-slate-200 text-slate-700';
  }
}

export function intentLabel(intent: string): string {
  return intent.replace(/_/g, ' ');
}

export function connectionLabel(state: ConnectionState): string {
  switch (state) {
    case 'connected':
      return 'Live';
    case 'connecting':
      return 'Connecting';
    case 'reconnecting':
      return 'Reconnecting';
    case 'disconnected':
      return 'Offline';
    case 'unavailable':
      return 'Realtime unavailable';
  }
}

export function connectionClasses(state: ConnectionState): string {
  switch (state) {
    case 'connected':
      return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
    case 'connecting':
    case 'reconnecting':
      return 'bg-amber-50 text-amber-700 ring-amber-200';
    default:
      return 'bg-rose-50 text-rose-700 ring-rose-200';
  }
}
