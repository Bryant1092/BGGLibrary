import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FleaMarketService } from '../service/flea-market.service';
import { ToastService } from '../service/toast.service';
import { IconComponent } from '../shared/icon.component';
import { SheetComponent } from '../shared/sheet.component';
import { defaultPay, Envelope, envelopeLabel, envelopesFrom, FleaListing, isGone, money } from '../util/flea-market';
import { formatLibraryTime } from '../util/library-time';

/**
 * Envelope planner for the Virtual Flea Market handover (2026-12-16, owner's request). The list's
 * own rules ask buyers to bring one envelope per seller, marked with the seller's username, table
 * and items, with exact change, and a printed list of purchases (rules 2.2.7-2.2.8). This is that
 * list, kept on the phone or the account (FleaMarketService), usable offline in the ballroom:
 * mark what you're buying and for how much, type each seller's table from the room plan, copy the
 * label to write on the envelope, and tick envelopes off as they're picked up.
 */
@Component({
  selector: 'app-flea-envelopes',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, SheetComponent, RouterLink],
  templateUrl: './flea-envelopes.component.html',
  styleUrl: './flea-envelopes.component.css',
})
export class FleaEnvelopesComponent {
  flea = inject(FleaMarketService);
  private toast = inject(ToastService);
  closed = output<void>();
  openListing = output<FleaListing>();
  readonly money = money;
  readonly gone = isGone;

  envelopes = computed<Envelope[]>(() => envelopesFrom(this.flea.listings() || [], this.flea.mine()));
  buyingFrom = computed(() => this.envelopes().filter(e => e.buying));
  onlySaved = computed(() => this.envelopes().filter(e => !e.buying));
  cash = computed(() => Math.round(this.buyingFrom().reduce((s, e) => s + e.total, 0) * 100) / 100);
  pickedUp = computed(() => this.buyingFrom().filter(e => e.done).length);
  handover = computed(() => {
    const x = this.flea.exchange();
    if (!x) return '';
    const day = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', weekday: 'long' }).format(x.start);
    return `${day} ${formatLibraryTime(x.start, x.start).replace(/ (AM|PM)$/, '')}–${formatLibraryTime(x.end, x.start)}, ${x.room}`;
  });
  /** Which seller's "Copied" state shows (feedback right on the button). */
  copied = signal('');

  amountText(n: number): string { return Number.isInteger(n) ? String(n) : n.toFixed(2); }
  /** A typed amount; the listing's own price clears the override. Bad input puts the old value back. */
  setAmount(l: FleaListing, input: HTMLInputElement): void {
    const n = Number(input.value.replace(/[$,\s]/g, ''));
    if (!input.value.trim() || !(n >= 0) || n > 100000) { this.flea.setPay(l.id, null); input.value = this.amountText(defaultPay(l)); return; }
    this.flea.setPay(l.id, n === defaultPay(l) ? null : n);
  }
  setTable(seller: string, input: HTMLInputElement): void {
    this.flea.setTable(seller, input.value);
    input.value = input.value.trim().toUpperCase().slice(0, 4);
  }
  toggleBuying(l: FleaListing, on: boolean): void { this.flea.setBuying(l.id, on); }
  pickedUpToggle(e: Envelope): void {
    this.flea.setGot(e.items.filter(i => i.pick.b).map(i => i.listing.id), !e.done);
  }
  async copy(e: Envelope): Promise<void> {
    const text = envelopeLabel(e);
    try {
      await navigator.clipboard.writeText(text);
      this.copied.set(e.seller);
      setTimeout(() => this.copied() === e.seller && this.copied.set(''), 2500);
    } catch {
      this.toast.error(`Couldn't copy. Write: ${text}`);
    }
  }
}
