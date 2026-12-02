import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideIonicAngular } from '@ionic/angular';

import { FinanceService } from '../services/finance.service';
import { TabsPage } from './tabs.page';

describe('TabsPage', () => {
  let component: TabsPage;
  let fixture: ComponentFixture<TabsPage>;
  let pendingReviewCount: ReturnType<typeof signal<number>>;

  beforeEach(async () => {
    pendingReviewCount = signal(0);

    await TestBed.configureTestingModule({
      imports: [TabsPage],
      providers: [
        provideIonicAngular(),
        provideRouter([]),
        {
          provide: FinanceService,
          useValue: {
            pendingReviewCount,
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(TabsPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create with three accessible tabs (Home, Extrato, Ajustes)', () => {
    expect(component).toBeTruthy();

    const host = fixture.nativeElement as HTMLElement;
    const buttons = Array.from(host.querySelectorAll('ion-tab-button'));
    expect(buttons.length).toBe(3);

    const labels = buttons.map((btn) => btn.querySelector('ion-label')?.textContent?.trim());
    expect(labels).toEqual(['Home', 'Extrato', 'Ajustes']);

    for (const btn of buttons) {
      const label =
        btn.getAttribute('aria-label') ??
        btn.shadowRoot?.querySelector('a, button')?.getAttribute('aria-label') ??
        btn.querySelector('ion-label')?.textContent ??
        '';
      expect(label.trim().length).toBeGreaterThan(0);
    }

    expect(host.querySelector('ion-badge')).toBeNull();
  });

  it('should render pending review badge on Extrato tab when count > 0', () => {
    pendingReviewCount.set(3);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const badge = host.querySelector('ion-tab-button[tab="tab2"] ion-badge');
    expect(badge?.textContent?.trim()).toBe('3');

    const tab2Btn = host.querySelector('ion-tab-button[tab="tab2"]');
    expect(tab2Btn?.getAttribute('aria-label')).toContain('3');
  });
});
