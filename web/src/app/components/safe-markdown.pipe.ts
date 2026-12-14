import { Pipe, PipeTransform, inject } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { renderSafeMarkdown } from '../core/markdown';

@Pipe({ name: 'safeMarkdown' })
export class SafeMarkdownPipe implements PipeTransform {
  private readonly sanitizer = inject(DomSanitizer);

  transform(value: string | null | undefined): SafeHtml {
    if (!value) {
      return '';
    }

    // DOMPurify has already stripped unsafe markup, so trust the sanitized result.
    return this.sanitizer.bypassSecurityTrustHtml(renderSafeMarkdown(value));
  }
}
