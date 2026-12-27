import { Directive, effect, ElementRef, inject, input, untracked } from '@angular/core';

/**
 * `[blChanged]="value"`: when the value changes after it first shows, the element fades up once
 * (Motion 37, Dec 27), so a number that the 5-minute update changed gets noticed. Nothing on the
 * first value, so opening a page doesn't flash everything. Reduce Motion: a plain fade (styles.css).
 */
@Directive({ selector: '[blChanged]', standalone: true })
export class ChangedDirective {
  readonly blChanged = input<unknown>();
  /** When this changes too (e.g. Right now → This con), the new value is a different number, not an update: no fade. */
  readonly blChangedKey = input<unknown>();
  private lastKey: unknown;
  private el = inject(ElementRef).nativeElement as HTMLElement;
  private seen = false;
  private last: unknown;

  private watch = effect(() => {
    const v = this.blChanged(), key = this.blChangedKey();
    untracked(() => {
      const sameKey = key === this.lastKey;
      this.lastKey = key;
      if (this.seen && sameKey && v !== this.last) {
        this.el.classList.remove('bl-changed');
        void this.el.offsetWidth; // restart
        this.el.classList.add('bl-changed');
      }
      this.seen = true;
      this.last = v;
    });
  });
}
