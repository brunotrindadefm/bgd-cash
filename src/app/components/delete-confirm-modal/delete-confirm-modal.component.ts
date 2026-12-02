import { Component, computed, inject, Input, signal } from '@angular/core';
import { IonButton, IonIcon, ModalController } from '@ionic/angular';
import { addIcons } from 'ionicons';
import { trashOutline } from 'ionicons/icons';

@Component({
  selector: 'app-delete-confirm-modal',
  templateUrl: './delete-confirm-modal.component.html',
  styleUrls: ['./delete-confirm-modal.component.scss'],
  imports: [IonButton, IonIcon],
})
export class DeleteConfirmModalComponent {
  private readonly modalCtrl = inject(ModalController);

  private readonly titleState = signal<string>('Excluir item?');
  private readonly itemLabelState = signal<string>('');
  private readonly itemDetailState = signal<string | undefined>(undefined);
  private readonly warningTextState = signal<string>(
    'Tem certeza que deseja excluir este item? Esta ação não poderá ser desfeita.'
  );
  private readonly confirmLabelState = signal<string>('Excluir');
  private readonly privacyModeState = signal<boolean>(false);

  @Input()
  set title(value: string) {
    this.titleState.set(value?.trim() || 'Excluir item?');
  }
  get title(): string {
    return this.titleState();
  }

  @Input()
  set itemLabel(value: string) {
    this.itemLabelState.set(value ?? '');
  }
  get itemLabel(): string {
    return this.itemLabelState();
  }

  @Input()
  set itemDetail(value: string | undefined) {
    this.itemDetailState.set(value?.trim() || undefined);
  }
  get itemDetail(): string | undefined {
    return this.itemDetailState();
  }

  @Input()
  set warningText(value: string | undefined) {
    this.warningTextState.set(
      value?.trim() ||
        'Tem certeza que deseja excluir este item? Esta ação não poderá ser desfeita.'
    );
  }
  get warningText(): string {
    return this.warningTextState();
  }

  @Input()
  set confirmLabel(value: string | undefined) {
    this.confirmLabelState.set(value?.trim() || 'Excluir');
  }
  get confirmLabel(): string {
    return this.confirmLabelState();
  }

  @Input()
  set privacyMode(value: boolean) {
    this.privacyModeState.set(Boolean(value));
  }
  get privacyMode(): boolean {
    return this.privacyModeState();
  }

  readonly resolvedTitle = this.titleState.asReadonly();
  readonly resolvedItemLabel = this.itemLabelState.asReadonly();
  readonly resolvedItemDetail = this.itemDetailState.asReadonly();
  readonly resolvedWarningText = this.warningTextState.asReadonly();
  readonly resolvedConfirmLabel = this.confirmLabelState.asReadonly();
  readonly isPrivacyBlurred = this.privacyModeState.asReadonly();

  readonly hasPreview = computed(
    () => Boolean(this.itemLabelState().trim() || this.itemDetailState())
  );

  readonly detailTone = computed<'income' | 'expense' | 'neutral'>(() => {
    const detail = this.itemDetailState();
    if (!detail) return 'neutral';
    if (detail.startsWith('+')) return 'income';
    if (detail.startsWith('-')) return 'expense';
    return 'neutral';
  });

  constructor() {
    addIcons({
      'trash-outline': trashOutline,
    });
  }

  onCancel(): void {
    void this.modalCtrl.dismiss(false, 'cancel');
  }

  onConfirm(): void {
    void this.modalCtrl.dismiss(true, 'confirm');
  }
}
