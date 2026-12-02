import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';

async function ensureHydrated(auth: AuthService): Promise<void> {
  if (auth.isHydrated()) {
    return;
  }

  if (typeof auth.waitForHydration === 'function') {
    await auth.waitForHydration();
    return;
  }

  await new Promise<void>((resolve) => {
    const startedAt = Date.now();
    const intervalId = setInterval(() => {
      if (auth.isHydrated() || Date.now() - startedAt >= 5000) {
        clearInterval(intervalId);
        resolve();
      }
    }, 25);
  });
}

export const authGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  await ensureHydrated(auth);

  if (auth.isAuthenticated()) {
    return true;
  }

  return router.createUrlTree(['/login']);
};

export const guestGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  await ensureHydrated(auth);

  if (auth.isAuthenticated()) {
    return router.createUrlTree(['/tabs/tab1']);
  }

  return true;
};
