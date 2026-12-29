import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ConInfoService } from '../service/con-info.service';
import { IconComponent } from './icon.component';

/**
 * "New from BGG" banner at the top of the Library home (2026-12-29, new-user walkthrough).
 *
 * Before, it was a dark card floating over every tab, and on a first open it was the very first
 * thing a new person saw, before the app itself. Now it is one line: "3 new posts from BGG · Read".
 * Tapping it lists the posts (each opens in Events › Info); × hides them. It still waits for you
 * rather than vanishing on a timer (WCAG 2.2.1 Timing Adjustable), and hiding it only stops the
 * announcement: the posts stay unread, so the number on the Events tab still counts them.
 *
 * The list shows each post's section titles because BGG's posts open with a greeting
 * ("Hello BGG.CON Attendees!…") that says nothing about the contents.
 */
@Component({
  selector: 'app-news-prompt',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (posts().length) {
      <section class="bl-news-strip" aria-label="New from BGG">
        <div class="bar">
          <button type="button" class="toggle" [attr.aria-expanded]="open()" (click)="open.set(!open())">
            <bl-icon name="megaphone" [size]="20" [stroke]="2.1" />
            <span class="what"><strong>{{ headline() }}</strong></span>
            <span class="read">{{ open() ? 'Hide' : 'Read' }}</span>
            <bl-icon [name]="open() ? 'chevronUp' : 'chevronDown'" [size]="18" [stroke]="2.4" />
          </button>
          <button type="button" class="close" aria-label="Hide BGG news" (click)="later()"><bl-icon name="close" [size]="18" [stroke]="2.4" /></button>
        </div>
        @if (open()) {
          <div class="posts">
            @for (p of shown(); track p.id) {
              <button type="button" class="post" (click)="readOne(p.id)">
                <strong>{{ p.title }}</strong>
                <span>{{ p.when }}{{ p.preview ? ' · ' + p.preview : '' }}</span>
              </button>
            }
          </div>
        }
      </section>
    }
  `,
})
export class NewsPromptComponent {
  private info = inject(ConInfoService);
  private router = inject(Router);

  posts = this.info.toAnnounce;
  /** The list under the one-line banner, opened by tapping it. */
  open = signal(false);
  headline = computed(() => { const n = this.posts().length; return n === 1 ? 'New post from BGG' : `${n} new posts from BGG`; });
  /** Up to 5 in the list; the Info view has the rest. */
  shown = computed(() => this.posts().slice(0, 5).map(p => ({
    id: p.id,
    title: p.title,
    when: this.info.postedText(p.postedAt),
    preview: p.topics.length ? p.topics.slice(0, 3).join(' · ') : '',
  })));

  /** Opens one post in Events › Info. The others stay in this list until hidden. */
  readOne(id: string): void {
    this.info.dismissAnnouncement([id]);
    this.router.navigate(['/events'], { queryParams: { view: 'info', post: id } });
  }

  later(): void {
    this.info.dismissAnnouncement(this.posts().map(p => p.id));
  }
}
