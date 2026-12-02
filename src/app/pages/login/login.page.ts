import { CommonModule } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  IonButton,
  IonCol,
  IonContent,
  IonGrid,
  IonIcon,
  IonInput,
  IonItem,
  IonRow,
  IonSpinner,
  IonToast,
} from '@ionic/angular';
import { AuthService } from '../../services/auth.service';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

@Component({
  selector: 'app-login',
  templateUrl: './login.page.html',
  styleUrls: ['./login.page.scss'],
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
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
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly email = signal<string>('');
  readonly password = signal<string>('');
  readonly showPassword = signal<boolean>(false);
  readonly loading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);

  readonly toastOpen = signal<boolean>(false);
  readonly toastMsg = signal<string>('');
  readonly toastColor = signal<string>('danger');

  async onLogin(): Promise<void> {
    if (this.loading()) {
      return;
    }

    const mail = this.email().trim();
    const pwd = this.password();

    if (!mail || !EMAIL_PATTERN.test(mail)) {
      this.showError('Informe um endereço de e-mail válido.');
      return;
    }

    if (!pwd || pwd.length < 6) {
      this.showError('A senha deve conter pelo menos 6 caracteres.');
      return;
    }

    this.loading.set(true);
    this.errorMessage.set(null);

    try {
      const result = await this.auth.login(mail, pwd);
      if (result.ok) {
        await this.router.navigateByUrl('/tabs/tab1', { replaceUrl: true });
      } else {
        this.showError(
          result.error ?? 'Não foi possível entrar. Verifique suas credenciais.'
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

  onPasswordChange(value: string | null | undefined): void {
    this.password.set(value ?? '');
    if (this.errorMessage()) {
      this.errorMessage.set(null);
    }
  }

  private showError(message: string): void {
    this.errorMessage.set(message);
    this.toastColor.set('danger');
    this.toastMsg.set(message);
    this.toastOpen.set(true);
  }
}
