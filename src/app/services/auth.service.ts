import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import {
  User,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import { environment } from '../../environments/environment';
import { FirebaseService } from './firebase.service';
import { NativeInterceptorService } from './native-interceptor.service';

export interface AuthActionResult {
  ok: boolean;
  error?: string;
}

const HYDRATION_TIMEOUT_MS = 4500;
const RESTRICTED_ACCOUNT_ERROR =
  'Acesso restrito: esta conta não está autorizada a utilizar este aplicativo.';
const LOCAL_CACHE_PREFIX = 'bgd_cash_';

@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private readonly firebase = inject(FirebaseService);
  private readonly nativeInterceptor = inject(NativeInterceptorService);
  private readonly destroyRef = inject(DestroyRef);

  readonly currentUser = signal<User | null>(null);
  readonly uid = computed<string | null>(() => this.currentUser()?.uid ?? null);
  readonly userEmail = computed<string | null>(() => this.currentUser()?.email ?? null);
  readonly isAuthenticated = computed<boolean>(() => this.currentUser() !== null);
  readonly isHydrated = signal<boolean>(false);
  readonly loading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);

  private hydrationResolvers: Array<() => void> = [];
  private hydrationTimeoutId: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.hydrationTimeoutId = setTimeout(() => {
      this.markHydrated();
    }, HYDRATION_TIMEOUT_MS);

    const unsubscribe = onAuthStateChanged(
      this.firebase.auth,
      (user) => {
        void this.handleAuthStateChange(user);
      },
      () => {
        this.currentUser.set(null);
        this.markHydrated();
      }
    );

    this.destroyRef.onDestroy(() => {
      unsubscribe();
      this.clearHydrationTimeout();
      this.resolveHydrationWaiters();
    });
  }

  waitForHydration(): Promise<void> {
    if (this.isHydrated()) {
      return Promise.resolve();
    }

    return new Promise<void>((resolve) => {
      this.hydrationResolvers.push(resolve);
    });
  }

  async login(email: string, password: string): Promise<AuthActionResult> {
    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      const error = 'Informe seu e-mail e senha para continuar.';
      this.errorMessage.set(error);
      return { ok: false, error };
    }

    this.loading.set(true);
    this.errorMessage.set(null);

    try {
      const credential = await signInWithEmailAndPassword(
        this.firebase.auth,
        cleanEmail,
        password
      );
      const user = credential.user;

      if (!this.isAccountAllowed(user)) {
        await this.rejectUnauthorizedUser();
        return { ok: false, error: RESTRICTED_ACCOUNT_ERROR };
      }

      this.currentUser.set(user);
      this.markHydrated();

      if (this.nativeInterceptor.isNativeAndroid()) {
        await this.nativeInterceptor.syncFirebaseSession(user.uid, user.refreshToken);
      }

      return { ok: true };
    } catch (err) {
      const error = this.mapAuthError(err);
      this.errorMessage.set(error);
      return { ok: false, error };
    } finally {
      this.loading.set(false);
    }
  }

  async sendPasswordReset(email: string): Promise<AuthActionResult> {
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      const error = 'Informe um endereço de e-mail válido.';
      this.errorMessage.set(error);
      return { ok: false, error };
    }

    const allowedEmail = environment.singleAccount?.allowedEmail?.trim().toLowerCase();
    if (allowedEmail && cleanEmail.toLowerCase() !== allowedEmail) {
      this.errorMessage.set(RESTRICTED_ACCOUNT_ERROR);
      return { ok: false, error: RESTRICTED_ACCOUNT_ERROR };
    }

    this.loading.set(true);
    this.errorMessage.set(null);

    try {
      await sendPasswordResetEmail(this.firebase.auth, cleanEmail);
      return { ok: true };
    } catch (err) {
      const error = this.mapAuthError(err);
      this.errorMessage.set(error);
      return { ok: false, error };
    } finally {
      this.loading.set(false);
    }
  }

  async logout(): Promise<void> {
    this.loading.set(true);
    this.errorMessage.set(null);

    try {
      await this.nativeInterceptor.clearFirebaseSession();
      await signOut(this.firebase.auth);
    } finally {
      this.clearSessionCaches();
      this.currentUser.set(null);
      this.markHydrated();
      this.loading.set(false);
    }
  }

  async syncNativeSessionIfNeeded(): Promise<void> {
    if (!this.nativeInterceptor.isNativeAndroid()) {
      return;
    }

    const user = this.currentUser() ?? this.firebase.auth.currentUser;
    if (!user || !this.isAccountAllowed(user)) {
      return;
    }

    await this.nativeInterceptor.syncFirebaseSession(user.uid, user.refreshToken);
  }

  private async handleAuthStateChange(user: User | null): Promise<void> {
    if (user && !this.isAccountAllowed(user)) {
      await this.rejectUnauthorizedUser();
      this.markHydrated();
      return;
    }

    this.currentUser.set(user);
    this.markHydrated();

    if (user && this.nativeInterceptor.isNativeAndroid()) {
      void this.nativeInterceptor.syncFirebaseSession(user.uid, user.refreshToken);
    }
  }

  private isAccountAllowed(user: User): boolean {
    const allowedUid = environment.singleAccount?.allowedUid?.trim();
    if (allowedUid && user.uid !== allowedUid) {
      return false;
    }

    const allowedEmail = environment.singleAccount?.allowedEmail?.trim().toLowerCase();
    if (allowedEmail && (user.email ?? '').trim().toLowerCase() !== allowedEmail) {
      return false;
    }

    return true;
  }

  private async rejectUnauthorizedUser(): Promise<void> {
    this.currentUser.set(null);
    this.errorMessage.set(RESTRICTED_ACCOUNT_ERROR);
    try {
      await this.nativeInterceptor.clearFirebaseSession();
      await signOut(this.firebase.auth);
    } catch {
      // Ignore secondary sign-out errors during unauthorized rejection
    }
    this.clearSessionCaches();
  }

  private clearSessionCaches(): void {
    if (typeof localStorage === 'undefined') {
      return;
    }

    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith(LOCAL_CACHE_PREFIX)) {
          keysToRemove.push(key);
        }
      }
      for (const key of keysToRemove) {
        localStorage.removeItem(key);
      }
    } catch {
      // Ignore storage access errors in restricted environments
    }
  }

  private markHydrated(): void {
    this.clearHydrationTimeout();
    if (!this.isHydrated()) {
      this.isHydrated.set(true);
    }
    this.resolveHydrationWaiters();
  }

  private clearHydrationTimeout(): void {
    if (this.hydrationTimeoutId !== null) {
      clearTimeout(this.hydrationTimeoutId);
      this.hydrationTimeoutId = null;
    }
  }

  private resolveHydrationWaiters(): void {
    if (this.hydrationResolvers.length === 0) {
      return;
    }
    const pending = this.hydrationResolvers;
    this.hydrationResolvers = [];
    for (const resolve of pending) {
      resolve();
    }
  }

  private mapAuthError(err: unknown): string {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code ?? '')
        : '';

    switch (code) {
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
        return 'E-mail ou senha inválidos. Verifique suas credenciais e tente novamente.';
      case 'auth/invalid-email':
        return 'O endereço de e-mail informado é inválido.';
      case 'auth/user-disabled':
        return 'Esta conta foi desativada no Firebase.';
      case 'auth/too-many-requests':
        return 'Muitas tentativas em sequência. Aguarde alguns minutos e tente novamente.';
      case 'auth/network-request-failed':
        return 'Falha de conexão. Verifique sua internet e tente novamente.';
      case 'auth/operation-not-allowed':
        return 'Autenticação por e-mail e senha não está habilitada neste projeto Firebase.';
      case 'auth/missing-password':
        return 'Informe sua senha para continuar.';
      case 'auth/invalid-api-key':
        return 'Configuração do Firebase inválida. Verifique a chave de API do projeto.';
      default:
        return 'Não foi possível autenticar agora. Tente novamente em instantes.';
    }
  }
}
