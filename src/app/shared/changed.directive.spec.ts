import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ChangedDirective } from './changed.directive';

@Component({ standalone: true, imports: [ChangedDirective], template: `<span [blChanged]="n()">{{ n() }}</span>` })
class HostComponent { n = signal(1); }

@Component({ standalone: true, imports: [ChangedDirective], template: `<span [blChanged]="n()" [blChangedKey]="k()">{{ n() }}</span>` })
class KeyedComponent { n = signal(1); k = signal('now'); }

describe('ChangedDirective', () => {
  it('marks the element only when the value changes, not on the first value', () => {
    const f = TestBed.createComponent(HostComponent);
    f.detectChanges();
    const span = f.nativeElement.querySelector('span') as HTMLElement;
    expect(span.classList.contains('bl-changed')).toBeFalse();
    f.componentInstance.n.set(1); f.detectChanges();
    expect(span.classList.contains('bl-changed')).toBeFalse();
    f.componentInstance.n.set(2); f.detectChanges();
    expect(span.classList.contains('bl-changed')).toBeTrue();
  });
  it('does not mark a new value that came with a new key (switching views)', () => {
    const f = TestBed.createComponent(KeyedComponent);
    f.detectChanges();
    const span = f.nativeElement.querySelector('span') as HTMLElement;
    f.componentInstance.n.set(5); f.componentInstance.k.set('con'); f.detectChanges();
    expect(span.classList.contains('bl-changed')).toBeFalse();
    f.componentInstance.n.set(6); f.detectChanges();
    expect(span.classList.contains('bl-changed')).toBeTrue();
  });
});
