import { ChangeDetectionStrategy, Component, computed, effect, inject, OnInit, signal, untracked } from '@angular/core';
import { easeOut } from '../util/view-transition';
import { ActivatedRoute, Router } from '@angular/router';
import { Friend, FriendsService, normalizeCode } from '../service/friends.service';
import { FirestoreTimeout } from '../service/firestore-connection';
import { ToastService } from '../service/toast.service';
import { FriendSheetComponent } from './friend-sheet.component';
import { SheetComponent } from './sheet.component';
import { IconComponent } from './icon.component';
import { PersonBadgeComponent } from './person-badge.component';
import { initialsOf } from '../service/person-badges.service';

/**
 * Friends on the Account tab: your Meeple code to give out, adding a friend by
 * their code, requests to answer, and your friends (tap one for their page).
 *
 * Adding sends a request the other person accepts (chosen over instant add so a
 * code seen on someone's screen doesn't expose their lists). A share link
 * (…/account?meeple=MEEP-7K4Q) opens straight to "Add Alex G.?".
 */
@Component({
  selector: 'app-friends-card',
  standalone: true,
  imports: [PersonBadgeComponent, FriendSheetComponent, SheetComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: contents; }
    /* Same card look as the rest of the Account tab (its styles don't reach inside this component). */
    .card { margin: 16px; padding: 16px; border-radius: 16px; background: var(--bl-field); display: flex; flex-direction: column; gap: 12px; }
    .card p { margin: 0; }
    h2 { margin: 0; font-size: 17px; font-weight: 700; }
    .code-box { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .code { font: 800 26px/1.1 ui-monospace, "SF Mono", Menlo, Consolas, monospace; letter-spacing: .06em; color: var(--bl-accent-text); flex: 1; min-width: 0; }
    .code-box .bl-btn { min-height: 44px; padding: 0 16px; border-radius: 22px; font-size: 15px; width: auto; }
    form { display: flex; flex-wrap: wrap; gap: 8px; }
    /* "fr-row", not "row": Bootstrap (still loaded for old pages) styles any .row as a wrapping grid. */
    form .bl-input { flex: 1; min-width: 0; text-transform: uppercase; letter-spacing: .05em; }
    form .bl-input::placeholder { text-transform: none; letter-spacing: 0; }
    form .bl-btn { width: auto; min-height: 48px; padding: 0 18px; flex: none; }
    h3 { margin: 4px 0 0; font-size: 13px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--bl-muted); }
    .fr-row { display: flex; align-items: center; gap: 10px; min-height: 52px; border-bottom: 1px solid var(--bl-hair); }
    .fr-row:last-child { border-bottom: 0; }
    /*
      Pending requests (not friends yet): a dashed ring with plain text, the usual "invited"
      look. It was a pale orange disc on a pale card (1.05:1 in light, 1.12:1 in dark): hard to
      see (reported 2026-11-17). Now 15:1 text and a 3.3:1 / 4.4:1 ring. Friends get their color.
    */
    .avatar { width: 36px; height: 36px; border-radius: 18px; box-sizing: border-box; background: transparent; color: var(--bl-text);
      border: 2px dashed var(--bl-pending-border); display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 14px; flex: none; }
    .fr-row .who { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .fr-row .who small { color: var(--bl-muted); font-size: 13px; }
    .fr-row .bl-btn { width: auto; min-height: 40px; padding: 0 14px; border-radius: 20px; font-size: 14px; }
    button.fr-row { width: 100%; border: 0; border-bottom: 1px solid var(--bl-hair); background: transparent; padding: 0; text-align: left; color: inherit; font: inherit; }
    .muted { color: var(--bl-muted); font-size: 14px; margin: 0; }
    .share-ratings { display: flex; align-items: center; gap: 12px; width: 100%; border: 0; background: transparent; padding: 4px 0; text-align: left; color: inherit; font: inherit; }
    .share-ratings > span:first-child { flex: 1; display: flex; flex-direction: column; gap: 2px; }
    .share-ratings small { color: var(--bl-muted); font-size: 13px; }
  `,
  template: `
    <div class="card">
      <h2>Friends</h2>
      <div>
        <p class="muted">Your Meeple code</p>
        <div class="code-box">
          <span class="code">{{ code() || '·····' }}</span>
          <button type="button" class="bl-btn secondary" [disabled]="!code()" (click)="copy()">Copy</button>
          <button type="button" class="bl-btn secondary" [disabled]="!code()" (click)="shareCode()">Share</button>
        </div>
      </div>
      <p class="muted">Friends add you with this code. They see your lists that have "Friends can see" on, and you see theirs.</p>
      <!-- On by default (the group says "liked it" out loud anyway); one switch turns it off. -->
      <button type="button" class="share-ratings" role="switch" [attr.aria-checked]="shareRatings()" (click)="toggleShareRatings()">
        <span><strong>Friends can see my ratings</strong><small>Your 👍 / 👎 show in Friends' picks and on your friend page</small></span>
        <span class="bl-switch" aria-hidden="true"></span>
      </button>

      <form (submit)="$event.preventDefault(); lookUp(codeInput.value)">
        <label class="bl-field-label" for="friend-code">Friend's Meeple code</label>
        <input #codeInput id="friend-code" class="bl-input" placeholder="MEEP-…" autocomplete="off"
               autocapitalize="characters" autocorrect="off" spellcheck="false" enterkeyhint="send" maxlength="12">
        <!-- Says it's working: a gray "Add" alone looked stuck on slow con Wi-Fi. -->
        <button type="submit" class="bl-btn" [disabled]="busy()">{{ busy() ? 'Checking…' : 'Add friend' }}</button>
      </form>

      @if (friends.incoming().length) {
        <h3>Requests · {{ friends.incoming().length }}</h3>
        <div>
          @for (f of friends.incoming(); track f.uid) {
            <div class="fr-row" [class.bl-arrive]="arrived().has(f.uid)">
              <span class="avatar" aria-hidden="true">{{ initial(f) }}</span>
              <span class="who"><strong>{{ f.name }}</strong><small>wants to be friends</small></span>
              <button type="button" class="bl-btn" (click)="accept(f, $event)">Accept</button>
              <button type="button" class="bl-btn secondary" [attr.aria-label]="'Decline ' + f.name" (click)="remove(f, 'Declined', $event)">✕</button>
            </div>
          }
        </div>
      }
      @if (outgoing().length) {
        <h3>Waiting for them to accept</h3>
        <div>
          @for (f of outgoing(); track f.uid) {
            <div class="fr-row">
              <span class="avatar" aria-hidden="true">{{ initial(f) }}</span>
              <span class="who"><strong>{{ f.name }}</strong><small>{{ f.code }}</small></span>
              <button type="button" class="bl-btn secondary" (click)="remove(f, 'Request cancelled', $event)">Cancel</button>
            </div>
          }
        </div>
      }
      <h3>Your friends · {{ friends.accepted().length }}</h3>
      @if (friends.accepted().length) {
        <div>
          @for (f of friends.accepted(); track f.uid) {
            <button type="button" class="fr-row" [class.bl-arrive]="arrived().has(f.uid)" (click)="open.set(f)">
              <!-- Same circle and color as in Friends' picks (PersonBadges). -->
              <app-person-badge [uid]="f.uid" [name]="f.name" [size]="36" />
              <span class="who"><strong>{{ f.name }}</strong><small>See what you both want</small></span>
              <bl-icon name="chevronRight" [size]="18" />
            </button>
          }
        </div>
      } @else {
        <p class="muted">None yet. Share your code with your group, or add theirs above.</p>
      }
    </div>

    @if (confirm(); as c) {
      <app-sheet [label]="'Add ' + c.name" (closed)="confirm.set(null)">
        <h2>Add {{ c.name }}?</h2>
        <p class="bl-sheet-note">They'll get a request. Once they accept, you'll each see the other's lists that have "Friends can see" on.</p>
        <button type="button" class="bl-btn" [disabled]="busy()" (click)="send(c.code)">{{ busy() ? 'Sending…' : 'Send request' }}</button>
        <button type="button" class="bl-btn secondary" (click)="confirm.set(null)">Cancel</button>
      </app-sheet>
    }
    @if (open(); as f) {
      <app-friend-sheet [friend]="f" (closed)="open.set(null)" />
    }
  `,
})
export class FriendsCardComponent implements OnInit {
  friends = inject(FriendsService);
  private toast = inject(ToastService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  code = signal('');
  shareRatings = signal(true);
  busy = signal(false);
  confirm = signal<{ code: string; name: string } | null>(null);
  open = signal<Friend | null>(null);
  /**
   * A request (or a new friend) that arrives while the card is open eases in with a soft glow
   * (Motion 39, Dec 27) instead of popping in. Not the ones there when the page opens: the first
   * list (or an empty one for 2 s) is the starting point.
   */
  readonly arrived = signal<ReadonlySet<string>>(new Set());
  private knownFriends: Set<string> | null = null;
  private readonly openedAt = Date.now();
  private watchArrivals = effect(() => {
    const ids = [...this.friends.incoming(), ...this.friends.accepted()].map(f => `${f.status}:${f.uid}`);
    untracked(() => {
      const known = this.knownFriends;
      if (!known) {
        if (ids.length || Date.now() - this.openedAt > 2000) this.knownFriends = new Set(ids);
        return;
      }
      const fresh = ids.filter(id => !known.has(id)).map(id => id.slice(id.indexOf(':') + 1));
      this.knownFriends = new Set(ids);
      if (!fresh.length) return;
      this.arrived.update(s => new Set([...s, ...fresh]));
      setTimeout(() => this.arrived.update(s => new Set([...s].filter(u => !fresh.includes(u)))), 1200);
    });
  });
  outgoing = computed(() => this.friends.list().filter(f => f.status === 'outgoing'));

  ngOnInit(): void {
    // Show the code saved on this phone right away; the server check runs behind it.
    this.code.set(this.friends.savedCode());
    this.friends.myCode().then(c => { this.code.set(c.code); return this.friends.shareRatings(); }).then(on => this.shareRatings.set(on))
      .catch(() => { if (!this.code()) this.toast.error("Couldn't load your Meeple code. Check your connection."); });
    // A shared link: …/account?meeple=MEEP-7K4Q opens "Add Alex G.?". The parameter is
    // dropped right away so a reload doesn't ask again.
    const shared = this.route.snapshot.queryParamMap.get('meeple');
    if (shared) {
      this.router.navigate([], { queryParams: { meeple: null }, queryParamsHandling: 'merge', replaceUrl: true });
      this.lookUp(shared);
    }
  }

  /** Two initials; pending requests stay neutral grey until they join the group (then they get a color). */
  initial(f: Friend): string {
    return initialsOf(f.name, 0);
  }

  /** Checks the code and shows who it belongs to before sending anything. */
  async lookUp(input: string): Promise<void> {
    const code = normalizeCode(input);
    if (!code) { this.toast.error('That doesn\'t look like a Meeple code. It\'s 4 letters/numbers, like MEEP-7K4Q.'); return; }
    if (code === this.code()) { this.toast.error("That's your own code."); return; }
    // Close the keyboard before the "Add …?" sheet opens: on iPhone, a keyboard closing
    // underneath a sheet is what left the sheet and tab bar drifting with the page.
    (document.activeElement as HTMLElement | null)?.blur?.();
    this.busy.set(true);
    try {
      const found = await this.friends.lookup(code);
      if (!found) { this.toast.error(`No one has the code ${code}. Check it with your friend.`); return; }
      const existing = this.friends.list().find(f => f.uid === found.uid);
      if (existing?.status === 'friends') { this.toast.show({ text: `You're already friends with ${found.name}` }); return; }
      if (existing?.status === 'outgoing') { this.toast.show({ text: `Still waiting for ${found.name} to accept` }); return; }
      this.confirm.set({ code, name: found.name });
    } catch {
      // Includes FirestoreTimeout: the app already reconnected and tried twice.
      this.toast.error("Couldn't reach the server to check that code. Try again in a moment.");
    } finally {
      this.busy.set(false);
    }
  }

  async send(code: string): Promise<void> {
    this.busy.set(true);
    try {
      const r = await this.friends.sendRequest(code);
      this.confirm.set(null);
      const input = document.getElementById('friend-code') as HTMLInputElement | null;
      if (input) input.value = '';
      this.toast.show({ text: r.result === 'accepted' ? `You and ${r.name} are now friends` : `Request sent to ${r.name}` });
    } catch (err) {
      if (err instanceof FirestoreTimeout) {
        // The request is queued on this phone and goes out when the connection is back.
        this.confirm.set(null);
        this.toast.show({ text: "Slow connection: your request will send as soon as it's back." });
        return;
      }
      this.toast.error("Couldn't send the request. Check your connection.");
    } finally {
      this.busy.set(false);
    }
  }

  /** The request row eases out first (Motion 25), then the answer is saved. */
  accept(f: Friend, e?: Event): void {
    easeOut(this.rowOf(e), () => this.friends.accept(f.uid).then(() => this.toast.show({ text: `You and ${f.name} are now friends` }))
      .catch(() => this.toast.error("Couldn't accept. Check your connection.")));
  }

  remove(f: Friend, done: string, e?: Event): void {
    easeOut(this.rowOf(e), () => this.friends.remove(f.uid).then(() => this.toast.show({ text: done }))
      .catch(() => this.toast.error("That didn't work. Check your connection.")));
  }

  /** The request row the tap came from (only requests ease out; friends removed from a menu don't). */
  private rowOf(e?: Event): Element | null {
    return (e?.target as Element | null)?.closest?.('.fr-row') ?? null;
  }

  toggleShareRatings(): void {
    const next = !this.shareRatings();
    this.shareRatings.set(next);
    this.friends.setShareRatings(next)
      .then(() => this.toast.show({ text: next ? 'Friends can see your ratings' : 'Your ratings are private' }))
      .catch(() => { this.shareRatings.set(!next); this.toast.error("Couldn't change that. Check your connection."); });
  }

  copy(): void {
    navigator.clipboard?.writeText(this.code())
      .then(() => this.toast.show({ text: 'Code copied' }))
      .catch(() => this.toast.show({ text: `Your code is ${this.code()}` }));
  }

  /** Phone share sheet (Messages, etc.) with a link that opens "Add …?"; falls back to copying. */
  shareCode(): void {
    const url = new URL('account', document.baseURI);
    url.searchParams.set('meeple', this.code());
    const text = `Add me on BGG Library so we can see which games we both want. My Meeple code: ${this.code()}`;
    if (navigator.share) {
      navigator.share({ title: 'My Meeple code', text, url: url.toString() }).catch(() => { /* closed the share sheet */ });
    } else {
      navigator.clipboard?.writeText(`${text}\n${url}`).then(() => this.toast.show({ text: 'Link copied' }));
    }
  }
}
