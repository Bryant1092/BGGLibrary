import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FirstRunService } from '../service/first-run.service';
import { InstallService } from '../service/install.service';
import { IconComponent } from './icon.component';
import { InstallStepsComponent } from './install-steps.component';
import { SheetComponent } from './sheet.component';

/**
 * The 3-step guide shown once right after creating an account (new-user walkthrough, 2026-12-29).
 * Before, a new account landed on the Library with no next step, and the parts that matter most
 * at a con (lists that watch for returns, phone alerts, prize checks) were only found by digging.
 *
 * 1. Find any game  2. Make a list, we'll watch it  3. Get alerts on your phone (the Home Screen
 * steps from InstallStepsComponent, since iPhone only alerts Home Screen apps) + the badge number.
 * Skip closes it for good; Account › "How the app works" opens it again.
 */
@Component({
  selector: 'app-first-run-guide',
  standalone: true,
  imports: [SheetComponent, IconComponent, InstallStepsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .top { display: flex; justify-content: space-between; align-items: center; }
    .step-no { font-size: 13px; font-weight: 700; letter-spacing: .04em; color: var(--bl-muted); }
    .body { display: flex; flex-direction: column; gap: 12px; min-height: 300px; }
    .body > bl-icon { color: var(--bl-accent-text); }
    h2 { margin: 0; font-size: 24px; line-height: 30px; }
    p { margin: 0; font-size: 17px; line-height: 24px; }
    .note { padding: 12px 14px; border-radius: 12px; background: var(--bl-accent-soft); font-size: 15px; line-height: 21px; }
    .foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 16px; }
    .dots { display: flex; gap: 6px; }
    .dots span { width: 8px; height: 8px; border-radius: 4px; background: var(--bl-hair); }
    .dots span.on { background: var(--bl-accent); }
    .buttons { display: flex; gap: 8px; }
    .buttons .bl-btn { width: auto; min-height: 48px; padding: 0 22px; border-radius: 24px; }
  `,
  template: `
    @if (firstRun.guideOpen()) {
      <app-sheet label="Getting started" (closed)="firstRun.closeGuide()">
        <div class="top">
          <span class="step-no">Step {{ step() + 1 }} of 3</span>
          <button type="button" class="bl-link-btn" (click)="firstRun.closeGuide()">Skip</button>
        </div>
        <div class="body" aria-live="polite">
          @switch (step()) {
            @case (0) {
              <bl-icon name="search" [size]="40" />
              <h2>Find any game in the library</h2>
              <p>Search all 9,100 games, even offline. Each one says if it's <strong>Available</strong> or out, and which shelf it's on.</p>
              <p>Standing at a shelf? Tap <strong>Shelf</strong> under the search box and pick its letter to see what's on it.</p>
            }
            @case (1) {
              <bl-icon name="bell" [size]="40" />
              <h2>Make a list. We'll watch it.</h2>
              <p>Tap <strong>+</strong> on any game to add it to a list. When a game on your list is checked out, we tell you the moment it's back.</p>
              <p>Add friends with their <strong>Meeple code</strong> (Account), and <strong>Friends' picks</strong> in My Lists shows what the whole group wants.</p>
            }
            @case (2) {
              <h2>Get alerts on your phone</h2>
              @if (installed()) {
                <p>The app is on your Home Screen. Turn on alerts in <strong>Account</strong> and you'll hear within seconds when a game is back.</p>
              } @else {
                <p>iPhone only sends alerts to apps on the Home Screen. It takes 20 seconds:</p>
                <app-install-steps />
              }
              <p class="note">Got your badge? Add its number on the Library page or in <strong>Account</strong>, and we'll tell you if you win a prize drawing.</p>
            }
          }
        </div>
        <div class="foot">
          <div class="dots" aria-hidden="true">
            @for (i of [0, 1, 2]; track i) { <span [class.on]="i === step()"></span> }
          </div>
          <div class="buttons">
            @if (step() > 0) { <button type="button" class="bl-btn secondary" (click)="step.set(step() - 1)">Back</button> }
            <button type="button" class="bl-btn" (click)="next()">{{ step() === 2 ? 'Get started' : 'Next' }}</button>
          </div>
        </div>
      </app-sheet>
    }
  `,
})
export class FirstRunGuideComponent {
  readonly firstRun = inject(FirstRunService);
  private install = inject(InstallService);
  readonly step = signal(0);
  readonly installed = computed(() => this.install.help() === 'installed');

  next(): void {
    if (this.step() === 2) { this.firstRun.closeGuide(); this.step.set(0); }
    else this.step.set(this.step() + 1);
  }
}
