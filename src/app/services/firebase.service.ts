import { Injectable } from '@angular/core';
import { FirebaseApp, getApp, getApps, initializeApp } from 'firebase/app';
import { Auth, getAuth } from 'firebase/auth';
import {
  Firestore,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import { environment } from '../../environments/environment';

@Injectable({
  providedIn: 'root',
})
export class FirebaseService {
  private readonly _app: FirebaseApp;
  private readonly _auth: Auth;
  private readonly _db: Firestore;

  constructor() {
    this._app = getApps().length > 0 ? getApp() : initializeApp(environment.firebase);
    this._auth = getAuth(this._app);
    this._db = this.initFirestore(this._app);
  }

  get app(): FirebaseApp {
    return this._app;
  }

  get auth(): Auth {
    return this._auth;
  }

  get db(): Firestore {
    return this._db;
  }

  get isConfigured(): boolean {
    const cfg = environment.firebase;
    return Boolean(cfg?.apiKey?.trim() && cfg?.projectId?.trim() && cfg?.appId?.trim());
  }

  private initFirestore(app: FirebaseApp): Firestore {
    const hasIndexedDb =
      typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';

    if (hasIndexedDb) {
      try {
        return initializeFirestore(app, {
          localCache: persistentLocalCache({
            tabManager: persistentMultipleTabManager(),
          }),
        });
      } catch {
        // Fallback when Firestore was already initialized or persistence is unavailable (e.g., jsdom/vitest)
      }
    }

    return getFirestore(app);
  }
}
