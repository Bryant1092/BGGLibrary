import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TabBarComponent } from './tab-bar.component';
import { AlertsService } from '../service/alerts.service';
import { ConInfoService } from '../service/con-info.service';
import { FriendsService } from '../service/friends.service';
import { NewGamesService } from '../service/new-games.service';

describe('TabBarComponent badge bump', () => {
  const alerts = signal(0);
  beforeEach(() => {
    alerts.set(0);
    TestBed.configureTestingModule({
      imports: [TabBarComponent],
      providers: [
        provideRouter([]),
        { provide: AlertsService, useValue: { unseen: alerts } },
        { provide: ConInfoService, useValue: { unreadCount: signal(0) } },
        { provide: FriendsService, useValue: { incoming: signal([]) } },
        { provide: NewGamesService, useValue: { count: signal(0), refresh: () => undefined } },
      ],
    });
  });

  it('bumps the Alerts badge when the count goes up, not when it first shows or goes down', () => {
    alerts.set(2);
    const f = TestBed.createComponent(TabBarComponent);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('.bl-count.bl-bump')).toBeNull();
    alerts.set(3); f.detectChanges();
    expect(el.querySelector('.bl-count.bl-bump')?.textContent?.trim()).toBe('3');
    alerts.set(1); f.detectChanges();
    expect(el.querySelector('.bl-count')?.textContent?.trim()).toBe('1');
    expect(f.componentInstance.bumps()['alerts']).toBe(1);
  });
});
