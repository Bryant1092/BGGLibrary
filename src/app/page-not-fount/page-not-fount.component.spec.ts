import { ComponentFixture, TestBed } from '@angular/core/testing';

import { provideRouter } from '@angular/router';
import { PageNotFountComponent } from './page-not-fount.component';

describe('PageNotFountComponent', () => {
  let component: PageNotFountComponent;
  let fixture: ComponentFixture<PageNotFountComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PageNotFountComponent],
      // The page links back to the Library (RouterLink needs a router).
      providers: [provideRouter([])]
    })
    .compileComponents();

    fixture = TestBed.createComponent(PageNotFountComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('offers a way back to the Library (the bottom nav is hidden here)', () => {
    const link: HTMLAnchorElement | null = fixture.nativeElement.querySelector('a[href="/library/home"]');
    expect(link?.textContent?.trim()).toBe('Go to the Library');
  });
});
