import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { IconComponent } from './icon.component';

@Component({
  standalone: true, imports: [IconComponent],
  template: `<button type="button" [class.bl-tapped]="tapped()"><bl-icon [name]="name()" /></button>`,
})
class HostComponent { name = signal('plus'); tapped = signal(false); }

describe('IconComponent blur morph (Motion 56)', () => {
  const reduce = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  it('morphs only when a tap changed the icon: the old one stays a moment as a fading copy', async () => {
    const f = TestBed.createComponent(HostComponent);
    f.detectChanges(); await f.whenStable();
    const icon = f.nativeElement.querySelector('bl-icon') as HTMLElement;

    // Changed by data (no tap): plain swap.
    f.componentInstance.name.set('check'); f.detectChanges(); await f.whenStable();
    expect(icon.querySelectorAll('svg').length).toBe(1);

    // Changed by a tap: a copy of the old icon fades out over the new one.
    f.componentInstance.tapped.set(true); f.componentInstance.name.set('plus'); f.detectChanges(); await f.whenStable();
    if (!reduce()) expect(icon.querySelectorAll('svg').length).toBe(2);
    await new Promise(r => setTimeout(r, 450));
    expect(icon.querySelectorAll('svg').length).toBe(1);
  });
});
