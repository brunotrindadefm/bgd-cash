import { CurrencyPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  IonBadge,
  IonButton,
  IonButtons,
  IonCol,
  IonContent,
  IonGrid,
  IonHeader,
  IonIcon,
  IonLabel,
  IonProgressBar,
  IonRow,
  IonSegment,
  IonSegmentButton,
  IonSelect,
  IonSelectOption,
  IonTitle,
  IonToast,
  IonToolbar,
  ModalController,
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  addOutline,
  arrowDownCircleOutline,
  arrowForwardOutline,
  arrowUpCircleOutline,
  bagHandleOutline,
  calendarOutline,
  carSportOutline,
  cartOutline,
  cashOutline,
  checkmarkOutline,
  chevronForwardOutline,
  eyeOffOutline,
  eyeOutline,
  fastFoodOutline,
  gameControllerOutline,
  homeOutline,
  linkOutline,
  medkitOutline,
  moonOutline,
  notificationsOutline,
  pieChartOutline,
  pricetagOutline,
  repeatOutline,
  shieldCheckmarkOutline,
  sparklesOutline,
  statsChartOutline,
  storefrontOutline,
  sunnyOutline,
  trendingDownOutline,
  trendingUpOutline,
  tvOutline,
} from 'ionicons/icons';
import {
  DeleteConfirmModalComponent,
  TransactionDetailSheetComponent,
  TransactionDetailSheetResult,
} from '../components';
import { formatBrl, formatShortMonthLabel } from '../lib';
import { CategorySummary, Transaction } from '../models/finance.models';
import { FinanceService } from '../services/finance.service';
import { NativeInterceptorService } from '../services/native-interceptor.service';

export interface PieSlice {
  categoryId: string;
  categoryName: string;
  color: string;
  icon: string;
  total: number;
  percentage: number;
  dashArray: string;
  dashOffset: number;
}

export interface ChartPointCoord {
  x: number;
  y: number;
  val: number;
  month: string;
  monthKey: string;
  isCurrent: boolean;
}

export type SpendingViewMode = 'categories' | 'merchants';
export type ChartSeriesMode = 'both' | 'expense' | 'income';

function formatCompactBrl(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return 'R$ 0';
  if (value >= 1000) {
    const k = value / 1000;
    const formatted = k >= 10 ? Math.round(k).toString() : k.toFixed(1).replace('.', ',');
    return `R$ ${formatted}k`;
  }
  return `R$ ${Math.round(value)}`;
}

@Component({
  selector: 'app-tab1',
  templateUrl: 'tab1.page.html',
  styleUrls: ['tab1.page.scss'],
  imports: [
    CurrencyPipe,
    RouterLink,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonIcon,
    IonContent,
    IonGrid,
    IonRow,
    IonCol,
    IonBadge,
    IonLabel,
    IonProgressBar,
    IonSegment,
    IonSegmentButton,
    IonSelect,
    IonSelectOption,
    IonToast,
  ],
})
export class Tab1Page {
  public readonly finance = inject(FinanceService);
  public readonly nativeInterceptor = inject(NativeInterceptorService);
  private readonly modalCtrl = inject(ModalController);

  readonly spendingView = signal<SpendingViewMode>('categories');
  readonly chartSeriesMode = signal<ChartSeriesMode>('both');
  readonly homeTxView = signal<'past' | 'upcoming'>('past');

  readonly toastOpen = signal<boolean>(false);
  readonly toastMsg = signal<string>('');
  readonly toastColor = signal<'success' | 'danger' | 'medium'>('success');

  readonly isAndroidCaptureActive = computed(() => {
    const status = this.nativeInterceptor.status();
    return (
      this.nativeInterceptor.isNativeAndroid() &&
      status.captureEnabled &&
      status.notificationAccessGranted
    );
  });

  readonly selectedPeriodLabel = computed(() =>
    this.formatMonthOption(this.finance.selectedMonth())
  );

  readonly hasActiveFilters = computed(
    () => this.finance.selectedMonth() !== 'all' || this.finance.sourceFilter() !== 'all'
  );

  readonly paceDeltaText = computed<string | null>(() => {
    const delta = this.finance.paceComparison().deltaPercent;
    if (delta === null) return null;
    const abs = Math.abs(delta);
    const formatted = Number.isInteger(abs) ? String(abs) : abs.toFixed(1).replace('.', ',');
    const arrow = delta > 0 ? '↑' : '↓';
    return `${arrow} ${formatted}% vs mês anterior`;
  });

  readonly paceTone = computed<'good' | 'warn' | 'neutral'>(() => {
    const delta = this.finance.paceComparison().deltaPercent;
    if (delta === null) return 'neutral';
    return delta <= 0 ? 'good' : 'warn';
  });

  readonly displayedHomeTransactions = computed<Transaction[]>(() => {
    if (this.homeTxView() === 'upcoming') {
      return this.finance.upcomingTransactions().slice(0, 5);
    }
    return this.finance.filteredPastTransactions().slice(0, 5);
  });

  readonly pieCircumference = 2 * Math.PI * 68; // r = 68

  readonly pieSlices = computed<PieSlice[]>(() => {
    const items = this.finance.expensesByCategory();
    const total = items.reduce((acc, item) => acc + item.total, 0);
    if (total <= 0) return [];

    let accumulatedRatio = 0;
    return items.map((item) => {
      const exactRatio = item.total / total;
      const arcLength = exactRatio * this.pieCircumference;
      const gap = Math.max(0, this.pieCircumference - arcLength);
      const offset = -accumulatedRatio * this.pieCircumference;
      accumulatedRatio += exactRatio;

      return {
        categoryId: item.category.id,
        categoryName: item.category.name,
        color: item.category.color,
        icon: item.category.icon,
        total: item.total,
        percentage: item.percentage,
        dashArray: `${arcLength.toFixed(2)} ${gap.toFixed(2)}`,
        dashOffset: Number(offset.toFixed(2)),
      };
    });
  });

  readonly hasMonthlyEvolutionData = computed(() =>
    this.finance.monthlyEvolution().some((p) => p.income > 0 || p.expense > 0)
  );

  readonly lineChartGeometry = computed(() => {
    const points = this.finance.monthlyEvolution();
    const mode = this.chartSeriesMode();
    const width = 360;
    const height = 180;
    const padLeft = 48;
    const padRight = 18;
    const padTop = 18;
    const padBottom = 32;
    const usableW = width - padLeft - padRight;
    const usableH = height - padTop - padBottom;
    const baselineY = height - padBottom;

    const visibleValues: number[] = [];
    for (const p of points) {
      if (mode === 'both' || mode === 'income') visibleValues.push(p.income);
      if (mode === 'both' || mode === 'expense') visibleValues.push(p.expense);
    }

    const rawMax = visibleValues.length > 0 ? Math.max(...visibleValues, 0) : 0;
    const maxVal = rawMax > 0 ? rawMax * 1.12 : 100;
    const hasVisibleData = rawMax > 0;
    const stepX = points.length > 1 ? usableW / (points.length - 1) : usableW;

    const incomeCoords: ChartPointCoord[] = points.map((p, idx) => ({
      x: Math.round(padLeft + idx * stepX),
      y: Math.round(padTop + usableH - (p.income / maxVal) * usableH),
      val: p.income,
      month: p.month,
      monthKey: p.monthKey ?? `${p.month}-${idx}`,
      isCurrent: idx === points.length - 1,
    }));

    const expenseCoords: ChartPointCoord[] = points.map((p, idx) => ({
      x: Math.round(padLeft + idx * stepX),
      y: Math.round(padTop + usableH - (p.expense / maxVal) * usableH),
      val: p.expense,
      month: p.month,
      monthKey: p.monthKey ?? `${p.month}-${idx}`,
      isCurrent: idx === points.length - 1,
    }));

    const incomePolyline = incomeCoords.map((c) => `${c.x},${c.y}`).join(' ');
    const expensePolyline = expenseCoords.map((c) => `${c.x},${c.y}`).join(' ');
    const firstX = incomeCoords[0]?.x ?? padLeft;
    const lastX = incomeCoords[incomeCoords.length - 1]?.x ?? width - padRight;

    const incomeArea = `${firstX},${baselineY} ${incomePolyline} ${lastX},${baselineY}`;
    const expenseArea = `${firstX},${baselineY} ${expensePolyline} ${lastX},${baselineY}`;

    return {
      incomeCoords,
      expenseCoords,
      incomePolyline,
      expensePolyline,
      incomeArea,
      expenseArea,
      hasVisibleData,
      topLabel: formatCompactBrl(maxVal),
      midLabel: formatCompactBrl(maxVal / 2),
      padLeft,
      rightX: width - padRight,
      padTop,
      midY: Math.round(padTop + usableH / 2),
      baselineY,
    };
  });

  constructor() {
    addIcons({
      'add-outline': addOutline,
      'arrow-down-circle-outline': arrowDownCircleOutline,
      'arrow-forward-outline': arrowForwardOutline,
      'arrow-up-circle-outline': arrowUpCircleOutline,
      'bag-handle-outline': bagHandleOutline,
      'calendar-outline': calendarOutline,
      'car-sport-outline': carSportOutline,
      'cart-outline': cartOutline,
      'cash-outline': cashOutline,
      'checkmark-outline': checkmarkOutline,
      'chevron-forward-outline': chevronForwardOutline,
      'eye-off-outline': eyeOffOutline,
      'eye-outline': eyeOutline,
      'fast-food-outline': fastFoodOutline,
      'game-controller-outline': gameControllerOutline,
      'home-outline': homeOutline,
      'link-outline': linkOutline,
      'medkit-outline': medkitOutline,
      'moon-outline': moonOutline,
      'notifications-outline': notificationsOutline,
      'pie-chart-outline': pieChartOutline,
      'pricetag-outline': pricetagOutline,
      'repeat-outline': repeatOutline,
      'shield-checkmark-outline': shieldCheckmarkOutline,
      'sparkles-outline': sparklesOutline,
      'stats-chart-outline': statsChartOutline,
      'storefront-outline': storefrontOutline,
      'sunny-outline': sunnyOutline,
      'trending-down-outline': trendingDownOutline,
      'trending-up-outline': trendingUpOutline,
      'tv-outline': tvOutline,
    });
  }

  formatMonthOption(monthKey: string): string {
    if (monthKey === 'all') return 'Todo período';
    const match = monthKey.trim().match(/^(\d{4})-(\d{2})/);
    if (!match) return monthKey;
    return `${formatShortMonthLabel(monthKey)} ${match[1]}`;
  }

  formatDayMonth(isoDate: string): string {
    const match = isoDate?.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return isoDate || '';
    return `${match[3]}/${match[2]}`;
  }

  formatCurrencyLabel(amount: number): string {
    return formatBrl(amount);
  }

  getCategoryProgressColor(row: CategorySummary): string {
    const usage = row.budgetUsagePercent;
    if (
      row.budget !== null &&
      row.budget !== undefined &&
      row.budget > 0 &&
      usage !== null &&
      usage !== undefined
    ) {
      if (usage > 100) return '#ef4444';
      if (usage >= 80) return '#f59e0b';
    }
    return row.category.color;
  }

  getCategoryProgressValue(row: CategorySummary): number {
    const usage = row.budgetUsagePercent;
    if (
      row.budget !== null &&
      row.budget !== undefined &&
      row.budget > 0 &&
      usage !== null &&
      usage !== undefined
    ) {
      return Math.min(1, Math.max(0, usage / 100));
    }
    return Math.min(1, Math.max(0, row.percentage / 100));
  }

  onMonthChange(value: string | undefined): void {
    if (!value) return;
    this.finance.selectedMonth.set(value);
  }

  onSourceFilterChange(source: string): void {
    this.finance.sourceFilter.set(source);
  }

  clearFilters(): void {
    this.finance.selectedMonth.set('all');
    this.finance.sourceFilter.set('all');
  }

  onSpendingViewChange(val: string | number | undefined): void {
    if (val === 'categories' || val === 'merchants') {
      this.spendingView.set(val);
    }
  }

  onChartSeriesChange(val: string | number | undefined): void {
    if (val === 'both' || val === 'expense' || val === 'income') {
      this.chartSeriesMode.set(val);
    }
  }

  onHomeViewChange(val: string | number | undefined): void {
    if (val === 'past' || val === 'upcoming') {
      this.homeTxView.set(val);
    }
  }

  focusUpcomingTransactions(): void {
    this.homeTxView.set('upcoming');
    if (typeof document !== 'undefined') {
      document
        .getElementById('bgd-recent-section')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  onQuickConfirm(tx: Transaction, event: Event): void {
    event.stopPropagation();
    this.finance.confirmTransactionCategory(tx.id);
    const cat = this.finance.getCategoryById(tx.categoryId);
    this.showToast(`"${tx.title}" confirmado em ${cat.name}!`, 'success');
  }

  async openTransactionDetail(tx: Transaction): Promise<void> {
    const modal = await this.modalCtrl.create({
      component: TransactionDetailSheetComponent,
      componentProps: {
        transaction: tx,
        categories: this.finance.categories(),
        privacyMode: this.finance.privacyMode(),
      },
      breakpoints: [0, 0.85, 0.96],
      initialBreakpoint: 0.9,
      handle: false,
    });

    modal.style?.setProperty('--border-radius', '24px 24px 0 0');
    await modal.present();

    const { data } = await modal.onDidDismiss<TransactionDetailSheetResult>();
    if (!data) return;

    if (data.action === 'save') {
      this.finance.updateTransaction(tx.id, data.patch, {
        rememberRule: data.rememberRule,
      });
      this.showToast(
        tx.needsReview ? 'Categoria confirmada e salva!' : 'Lançamento atualizado!',
        'success'
      );
      return;
    }

    if (data.action === 'realize') {
      this.finance.realizeUpcomingTransaction(tx.id);
      this.showToast(`"${tx.title}" efetivado no extrato!`, 'success');
      return;
    }

    if (data.action === 'delete') {
      await this.openDeleteConfirm(tx);
    }
  }

  async openDeleteConfirm(tx: Transaction): Promise<void> {
    const sign = tx.type === 'income' ? '+' : '-';
    const modal = await this.modalCtrl.create({
      component: DeleteConfirmModalComponent,
      componentProps: {
        title: 'Excluir lançamento?',
        itemLabel: tx.title,
        itemDetail: `${sign} ${formatBrl(tx.amount)}`,
        warningText:
          'Tem certeza que deseja excluir este lançamento? Esta ação não poderá ser desfeita.',
        confirmLabel: 'Sim, excluir',
        privacyMode: this.finance.privacyMode(),
      },
    });

    modal.style?.setProperty('--width', '90%');
    modal.style?.setProperty('--max-width', '380px');
    modal.style?.setProperty('--height', 'auto');
    modal.style?.setProperty('--border-radius', '22px');
    modal.style?.setProperty('--box-shadow', '0 20px 48px rgba(0, 0, 0, 0.28)');

    await modal.present();
    const { data, role } = await modal.onDidDismiss<boolean>();
    if (role === 'confirm' || data === true) {
      this.finance.deleteTransaction(tx.id);
      this.showToast(`Transação "${tx.title}" excluída.`, 'danger');
    }
  }

  private showToast(msg: string, color: 'success' | 'danger' | 'medium'): void {
    this.toastColor.set(color);
    this.toastMsg.set(msg);
    this.toastOpen.set(true);
  }
}
