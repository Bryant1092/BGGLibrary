import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { IconComponent } from './icon.component';

@Component({
  standalone: true, imports: [IconComponent],
  template: `<button type="button" [class.bl-tapped]="tapped()"><bl-icon [name]="name()" /></button>`,
})
class HostComponent { name = signal('plus'); tapped = signal(false); }

// Like the List button: the icon sits centered in a 40px circle with a border.
@Component({
  standalone: true, imports: [IconComponent],
  styles: [`bl-icon { width: 40px; height: 40px; display: flex !important; align-items: center; justify-content: center; box-sizing: border-box; border: 1.5px solid; }`],
  template: `<button type="button" class="bl-tapped"><bl-icon [name]="name()" /></button>`,
})
class CircleHostComponent { name = signal('plus'); }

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

  it('puts the fading copy exactly over the live icon, even centered in a circle', async () => {
    if (reduce()) return;
    const f = TestBed.createComponent(CircleHostComponent);
    document.body.appendChild(f.nativeElement);
    f.detectChanges(); await f.whenStable();
    f.componentInstance.name.set('check'); f.detectChanges(); await f.whenStable();
    const [live, ghost] = Array.from(f.nativeElement.querySelectorAll('bl-icon svg')) as SVGSVGElement[];
    expect(ghost).toBeTruthy();
    ghost.getAnimations().forEach(a => a.pause()); live.getAnimations().forEach(a => a.finish());
    ghost.getAnimations().forEach(a => { a.currentTime = 0; });
    const a = live.getBoundingClientRect(), b = ghost.getBoundingClientRect();
    expect(Math.abs(a.left - b.left)).toBeLessThan(1);
    expect(Math.abs(a.top - b.top)).toBeLessThan(1);
    f.nativeElement.remove();
  });

  it('a quick second tap (add, then undo) leaves one copy and the host back to normal', async () => {
    const f = TestBed.createComponent(CircleHostComponent);
    f.detectChanges(); await f.whenStable();
    const icon = f.nativeElement.querySelector('bl-icon') as HTMLElement;
    f.componentInstance.name.set('check'); f.detectChanges(); await f.whenStable();
    f.componentInstance.name.set('plus'); f.detectChanges(); await f.whenStable();
    expect(icon.querySelectorAll('svg').length).toBeLessThanOrEqual(2);
    await new Promise(r => setTimeout(r, 450));
    expect(icon.querySelectorAll('svg').length).toBe(1);
    expect(icon.style.position).toBe('');
  });
});
