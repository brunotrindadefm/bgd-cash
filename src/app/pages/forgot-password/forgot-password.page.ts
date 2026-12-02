import { CommonModule } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  IonBackButton,
  IonButton,
  IonButtons,
  IonCol,
  IonContent,
  IonGrid,
  IonHeader,
  IonIcon,
  IonInput,
  IonItem,
  IonRow,
  IonSpinner,
  IonTitle,
  IonToast,
  IonToolbar,
} from '@ionic/angular';
import { AuthService } from '../../services/auth.service';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

@Component({
  selector: 'app-forgot-password',
  templateUrl: './forgot-password.page.html',
  styleUrls: ['./forgot-password.page.scss'],
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    IonHeader,
    IonToolbar,
    IonButtons,
    IonBackButton,
    IonTitle,
    IonContent,
    IonGrid,
    IonRow,
    IonCol,
    IonItem,
    IonInput,
    IonButton,
    IonIcon,
    IonSpinner,
    IonToast,
  ],
})
export class ForgotPasswordPage {
  private readonly auth = inject(AuthService);

  readonly email = signal<string>('');
  readonly sent = signal<boolean>(false);
  readonly loading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);

  readonly toastOpen = signal<boolean>(false);
  readonly toastMsg = signal<string>('');
  readonly toastColor = signal<string>('warning');

  async onSendReset(): Promise<void> {
    if (this.loading()) {
      return;
    }

    const mail = this.email().trim();
    if (!mail || !EMAIL_PATTERN.test(mail)) {
      this.showToast('Informe um endereço de e-mail válido.', 'warning', true);
      return;
    }

    this.loading.set(true);
    this.errorMessage.set(null);

    try {
      const result = await this.auth.sendPasswordReset(mail);
      if (result.ok) {
        this.sent.set(true);
        this.showToast('Link de recuperação enviado! Verifique seu e-mail.', 'success', false);
      } else {
        this.showToast(
          result.error ?? 'Não foi possível enviar o link de recuperação.',
          'danger',
          true
        );
      }
    } finally {
      this.loading.set(false);
    }
  }

  onEmailChange(value: string | null | undefined): void {
    this.email.set(value ?? '');
    if (this.errorMessage()) {
      this.errorMessage.set(null);
    }
  }

  onTryAnotherEmail(): void {
    this.sent.set(false);
    this.errorMessage.set(null);
    this.email.set('');
  }

  private showToast(message: string, color: string, isError: boolean): void {
    this.errorMessage.set(isError ? message : null);
    this.toastColor.set(color);
    this.toastMsg.set(message);
    this.toastOpen.set(true);
  }
}
