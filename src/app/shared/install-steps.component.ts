import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { InstallService } from '../service/install.service';

/**
 * The "add to Home Screen" instructions for this phone, in one place: used by the
 * card on the Account tab and by the sheet that "Show me how" opens (Account row,
 * My Lists notifications card). Before, the steps only lived in the Account card,
 * and "Not now" hid them for good.
 */
@Component({
  selector: 'app-install-steps',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: flex; flex-direction: column; gap: 12px; }
    ol { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 10px; font-size: 15px; }
    li { display: flex; gap: 10px; align-items: center; }
    .step { width: 26px; height: 26px; border-radius: 13px; background: var(--bl-accent); color: var(--bl-on-accent); font-weight: 700; font-size: 14px;
      display: flex; align-items: center; justify-content: center; flex: none; }
    p { margin: 0; color: var(--bl-muted); font-size: 13px; line-height: 18px; }
    .bl-btn { width: auto; align-self: flex-start; min-height: 44px; border-radius: 22px; padding: 0 20px; }
  `,
  template: `
    @switch (install.help()) {
      @case ('ios') {
        <ol>
          <li><span class="step">1</span><span>Tap <strong>Share</strong> (the square with an arrow). Don't see it? Tap <strong>•••</strong> first.</span></li>
          <li><span class="step">2</span><span>Scroll down, tap <strong>Add to Home Screen</strong></span></li>
          <li><span class="step">3</span><span>Leave <strong>Open as Web App</strong> on if you see it, tap <strong>Add</strong></span></li>
        </ol>
      }
      @case ('ios-chrome') {
        <ol>
          <li><span class="step">1</span><span>Tap <strong>Share</strong> in Chrome's address bar (the square with an arrow)</span></li>
          <li><span class="step">2</span><span>Scroll down, tap <strong>Add to Home Screen</strong></span></li>
          <li><span class="step">3</span><span>Tap <strong>Add</strong>, then open it from your Home Screen</span></li>
        </ol>
      }
      @case ('android-button') {
        <button type="button" class="bl-btn" (click)="install.install()">Install</button>
        <p>Or use Chrome's menu: <strong>⋮</strong> › <strong>Add to Home screen</strong> › <strong>Install</strong>.</p>
      }
      @case ('android-chrome') {
        <ol>
          <li><span class="step">1</span><span>Tap the <strong>⋮</strong> menu at the top right</span></li>
          <li><span class="step">2</span><span>Tap <strong>Add to Home screen</strong> (or <strong>Install app</strong>)</span></li>
          <li><span class="step">3</span><span>Tap <strong>Install</strong>, then open it from your Home screen</span></li>
        </ol>
      }
      @case ('samsung') {
        <ol>
          <li><span class="step">1</span><span>Tap the <strong>☰</strong> menu at the bottom right</span></li>
          <li><span class="step">2</span><span>Tap <strong>Add page to</strong>, then <strong>Home screen</strong></span></li>
          <li><span class="step">3</span><span>Tap <strong>Add</strong>, then open it from your Home screen</span></li>
        </ol>
        <p>See an <strong>Install</strong> icon in the address bar? Tapping it works too.</p>
      }
      @case ('firefox-android') {
        <ol>
          <li><span class="step">1</span><span>Tap the <strong>⋮</strong> menu</span></li>
          <li><span class="step">2</span><span>Tap <strong>More</strong> if you see it, then <strong>Add to Home screen</strong> (or <strong>Install</strong>)</span></li>
          <li><span class="step">3</span><span>Tap <strong>Add</strong>, then open it from your Home screen</span></li>
        </ol>
      }
      @case ('in-app-browser') {
        <p>This page is open inside another app, which can't add it to your home screen. Use that app's menu to open the link in Safari or Chrome, then add it from there.</p>
      }
      @case ('installed') {
        <p>It's already on your Home Screen. Open it from there.</p>
      }
      @default {
        <p>Open this page in Chrome or Safari and use the browser's menu: "Install app" or "Add to Home Screen".</p>
      }
    }
    <p>Why: notifications when games come back (iPhone only sends them to Home Screen apps), works offline, full-screen app, and your saved bells and recent games aren't cleared after a week away.</p>
  `,
})
export class InstallStepsComponent {
  install = inject(InstallService);
}
