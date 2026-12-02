import { Location } from '@angular/common';
import { Component, DestroyRef, inject } from '@angular/core';
import { Router } from '@angular/router';
import { App } from '@capacitor/app';
import { Capacitor, PluginListenerHandle } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { IonApp, IonRouterOutlet } from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  addCircleOutline,
  addOutline,
  airplaneOutline,
  alertCircleOutline,
  analyticsOutline,
  arrowDownCircleOutline,
  arrowForwardOutline,
  arrowUpCircleOutline,
  bagHandleOutline,
  banOutline,
  barChartOutline,
  batteryChargingOutline,
  bookOutline,
  briefcaseOutline,
  bugOutline,
  buildOutline,
  businessOutline,
  cafeOutline,
  calendarNumberOutline,
  calendarOutline,
  cardOutline,
  carSportOutline,
  cartOutline,
  cashOutline,
  checkmarkCircle,
  checkmarkCircleOutline,
  checkmarkDoneOutline,
  chevronForwardOutline,
  closeCircleOutline,
  closeOutline,
  cloudDoneOutline,
  cloudUploadOutline,
  colorPaletteOutline,
  constructOutline,
  copyOutline,
  createOutline,
  documentTextOutline,
  downloadOutline,
  eyeOffOutline,
  eyeOutline,
  fastFoodOutline,
  filmOutline,
  fitnessOutline,
  flashOutline,
  folderOpenOutline,
  funnelOutline,
  gameControllerOutline,
  giftOutline,
  homeOutline,
  informationCircleOutline,
  keyOutline,
  layersOutline,
  linkOutline,
  listOutline,
  lockClosedOutline,
  logInOutline,
  logOutOutline,
  mailOutline,
  medkitOutline,
  moonOutline,
  notificationsOffOutline,
  notificationsOutline,
  optionsOutline,
  pawOutline,
  personAddOutline,
  personCircleOutline,
  personOutline,
  phonePortraitOutline,
  pieChartOutline,
  pizzaOutline,
  playOutline,
  pricetagOutline,
  pricetagsOutline,
  pulseOutline,
  refreshOutline,
  repeatOutline,
  restaurantOutline,
  returnDownBackOutline,
  ribbonOutline,
  rocketOutline,
  saveOutline,
  schoolOutline,
  searchOutline,
  settingsOutline,
  shareSocialOutline,
  shieldCheckmarkOutline,
  shirtOutline,
  sparklesOutline,
  statsChartOutline,
  storefrontOutline,
  sunnyOutline,
  swapHorizontalOutline,
  syncOutline,
  timeOutline,
  trashOutline,
  trendingDownOutline,
  trendingUpOutline,
  tvOutline,
  walletOutline,
  warningOutline,
  wifiOutline,
} from 'ionicons/icons';
import { AuthService } from './services/auth.service';
import { FinanceService } from './services/finance.service';

@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  imports: [IonApp, IonRouterOutlet],
})
export class AppComponent {
  private readonly authService = inject(AuthService);
  private readonly financeService = inject(FinanceService);
  private readonly location = inject(Location);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  private backButtonHandle: PluginListenerHandle | null = null;

  constructor() {
    this.registerIcons();
    void this.authService.isHydrated();
    this.financeService.init();
    this.setupNativeShell();

    this.destroyRef.onDestroy(() => {
      if (this.backButtonHandle) {
        void this.backButtonHandle.remove();
        this.backButtonHandle = null;
      }
    });
  }

  private registerIcons(): void {
    addIcons({
      'add-circle-outline': addCircleOutline,
      'add-outline': addOutline,
      'airplane-outline': airplaneOutline,
      'alert-circle-outline': alertCircleOutline,
      'analytics-outline': analyticsOutline,
      'arrow-down-circle-outline': arrowDownCircleOutline,
      'arrow-forward-outline': arrowForwardOutline,
      'arrow-up-circle-outline': arrowUpCircleOutline,
      'bag-handle-outline': bagHandleOutline,
      'ban-outline': banOutline,
      'bar-chart-outline': barChartOutline,
      'battery-charging-outline': batteryChargingOutline,
      'book-outline': bookOutline,
      'briefcase-outline': briefcaseOutline,
      'bug-outline': bugOutline,
      'build-outline': buildOutline,
      'business-outline': businessOutline,
      'cafe-outline': cafeOutline,
      'calendar-number-outline': calendarNumberOutline,
      'calendar-outline': calendarOutline,
      'card-outline': cardOutline,
      'car-sport-outline': carSportOutline,
      'cart-outline': cartOutline,
      'cash-outline': cashOutline,
      'checkmark-circle': checkmarkCircle,
      'checkmark-circle-outline': checkmarkCircleOutline,
      'checkmark-done-outline': checkmarkDoneOutline,
      'chevron-forward-outline': chevronForwardOutline,
      'close-circle-outline': closeCircleOutline,
      'close-outline': closeOutline,
      'cloud-done-outline': cloudDoneOutline,
      'cloud-upload-outline': cloudUploadOutline,
      'color-palette-outline': colorPaletteOutline,
      'construct-outline': constructOutline,
      'copy-outline': copyOutline,
      'create-outline': createOutline,
      'document-text-outline': documentTextOutline,
      'download-outline': downloadOutline,
      'eye-off-outline': eyeOffOutline,
      'eye-outline': eyeOutline,
      'fast-food-outline': fastFoodOutline,
      'film-outline': filmOutline,
      'fitness-outline': fitnessOutline,
      'flash-outline': flashOutline,
      'folder-open-outline': folderOpenOutline,
      'funnel-outline': funnelOutline,
      'game-controller-outline': gameControllerOutline,
      'gift-outline': giftOutline,
      'home-outline': homeOutline,
      'information-circle-outline': informationCircleOutline,
      'key-outline': keyOutline,
      'layers-outline': layersOutline,
      'link-outline': linkOutline,
      'list-outline': listOutline,
      'lock-closed-outline': lockClosedOutline,
      'log-in-outline': logInOutline,
      'log-out-outline': logOutOutline,
      'mail-outline': mailOutline,
      'medkit-outline': medkitOutline,
      'moon-outline': moonOutline,
      'notifications-off-outline': notificationsOffOutline,
      'notifications-outline': notificationsOutline,
      'options-outline': optionsOutline,
      'paw-outline': pawOutline,
      'person-add-outline': personAddOutline,
      'person-circle-outline': personCircleOutline,
      'person-outline': personOutline,
      'phone-portrait-outline': phonePortraitOutline,
      'pie-chart-outline': pieChartOutline,
      'pizza-outline': pizzaOutline,
      'play-outline': playOutline,
      'pricetag-outline': pricetagOutline,
      'pricetags-outline': pricetagsOutline,
      'pulse-outline': pulseOutline,
      'refresh-outline': refreshOutline,
      'repeat-outline': repeatOutline,
      'restaurant-outline': restaurantOutline,
      'return-down-back-outline': returnDownBackOutline,
      'ribbon-outline': ribbonOutline,
      'rocket-outline': rocketOutline,
      'save-outline': saveOutline,
      'school-outline': schoolOutline,
      'search-outline': searchOutline,
      'settings-outline': settingsOutline,
      'share-social-outline': shareSocialOutline,
      'shield-checkmark-outline': shieldCheckmarkOutline,
      'shirt-outline': shirtOutline,
      'sparkles-outline': sparklesOutline,
      'stats-chart-outline': statsChartOutline,
      'storefront-outline': storefrontOutline,
      'sunny-outline': sunnyOutline,
      'swap-horizontal-outline': swapHorizontalOutline,
      'sync-outline': syncOutline,
      'time-outline': timeOutline,
      'trash-outline': trashOutline,
      'trending-down-outline': trendingDownOutline,
      'trending-up-outline': trendingUpOutline,
      'tv-outline': tvOutline,
      'wallet-outline': walletOutline,
      'warning-outline': warningOutline,
      'wifi-outline': wifiOutline,
    });
  }

  private setupNativeShell(): void {
    if (!Capacitor.isNativePlatform()) {
      return;
    }

    const isDark = this.financeService.profile().darkMode;
    void StatusBar.setStyle({
      style: isDark ? Style.Dark : Style.Light,
    }).catch(() => undefined);
    void StatusBar.setBackgroundColor({
      color: isDark ? '#0b1120' : '#059669',
    }).catch(() => undefined);

    void App.addListener('backButton', ({ canGoBack }) => {
      const url = this.router.url.split('?')[0];
      const isRootRoute =
        url === '/tabs/tab1' || url === '/login' || url === '/' || url === '';
      if (canGoBack && !isRootRoute) {
        this.location.back();
      } else {
        void App.minimizeApp().catch(() => undefined);
      }
    })
      .then((handle) => {
        this.backButtonHandle = handle;
      })
      .catch(() => undefined);
  }
}
