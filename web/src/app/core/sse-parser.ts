export interface SseEvent {
  data: string;
  event?: string;
  id?: string;
  retry?: number;
}

/**
 * Incremental UTF-8 SSE parser. Network reads can split a multibyte character, and several
 * events can arrive in a single read; both must decode correctly.
 */
export class SseParser {
  private readonly decoder = new TextDecoder('utf-8');
  private buffer = '';

  push(chunk: Uint8Array): SseEvent[] {
    this.buffer += this.decoder.decode(chunk, { stream: true });
    return this.drain();
  }

  finish(): SseEvent[] {
    this.buffer += this.decoder.decode();
    const events = this.drain();
    // A final frame without a trailing blank line is still an event for our server contract.
    if (this.buffer.trim().length > 0) {
      const event = this.parseFrame(this.buffer);
      this.buffer = '';
      if (event) {
        events.push(event);
      }
    }
    return events;
  }

  private drain(): SseEvent[] {
    const events: SseEvent[] = [];
    const separator = /\r\n\r\n|\n\n|\r\r/;

    for (;;) {
      const match = separator.exec(this.buffer);
      if (!match || match.index === undefined) {
        break;
      }

      const frame = this.buffer.slice(0, match.index);
      this.buffer = this.buffer.slice(match.index + match[0].length);
      const event = this.parseFrame(frame);
      if (event) {
        events.push(event);
      }
    }

    return events;
  }

  private parseFrame(frame: string): SseEvent | null {
    const lines = frame.split(/\r\n|\n|\r/);
    const dataLines: string[] = [];
    let event: string | undefined;
    let id: string | undefined;
    let retry: number | undefined;

    for (const line of lines) {
      if (line.length === 0 || line.startsWith(':')) {
        continue;
      }

      const colon = line.indexOf(':');
      const field = colon === -1 ? line : line.slice(0, colon);
      let value = colon === -1 ? '' : line.slice(colon + 1);
      if (value.startsWith(' ')) {
        value = value.slice(1);
      }

      if (field === 'data') {
        dataLines.push(value);
      } else if (field === 'event') {
        event = value;
      } else if (field === 'id') {
        id = value;
      } else if (field === 'retry') {
        const parsed = Number.parseInt(value, 10);
        if (!Number.isNaN(parsed)) {
          retry = parsed;
        }
      }
    }

    if (dataLines.length === 0) {
      return null;
    }

    return { data: dataLines.join('\n'), event, id, retry };
  }
}
