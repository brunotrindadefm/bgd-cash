import { Component, inject } from '@angular/core';
import {
  IonBadge,
  IonIcon,
  IonLabel,
  IonTabBar,
  IonTabButton,
  IonTabs,
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  pieChartOutline,
  settingsOutline,
  swapHorizontalOutline,
} from 'ionicons/icons';
import { FinanceService } from '../services/finance.service';

@Component({
  selector: 'app-tabs',
  templateUrl: 'tabs.page.html',
  styleUrls: ['tabs.page.scss'],
  imports: [IonTabs, IonTabBar, IonTabButton, IonIcon, IonLabel, IonBadge],
})
export class TabsPage {
  public readonly finance = inject(FinanceService);

  constructor() {
    addIcons({
      'pie-chart-outline': pieChartOutline,
      'swap-horizontal-outline': swapHorizontalOutline,
      'settings-outline': settingsOutline,
    });
  }
}
