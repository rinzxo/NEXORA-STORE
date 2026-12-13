"use client";

import { getApp, getApps, initializeApp } from "firebase/app";
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  getAuth,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  onAuthStateChanged,
  type Auth,
} from "firebase/auth";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

let firebaseClientAuth: Auth | null | undefined;
let initialAuthStatePromise: Promise<void> | null = null;

function hasFirebaseClientConfig() {
  return Boolean(
    firebaseConfig.apiKey &&
      firebaseConfig.authDomain &&
      firebaseConfig.projectId &&
      firebaseConfig.appId,
  );
}

export function getFirebaseClientApp() {
  if (!hasFirebaseClientConfig()) {
    return null;
  }

  if (getApps().length > 0) {
    return getApp();
  }

  return initializeApp(firebaseConfig);
}

export function getFirebaseClientAuth() {
  if (firebaseClientAuth !== undefined) {
    return firebaseClientAuth;
  }

  if (typeof window === "undefined") {
    firebaseClientAuth = null;
    return firebaseClientAuth;
  }

  const app = getFirebaseClientApp();
  if (!app) {
    firebaseClientAuth = null;
    return firebaseClientAuth;
  }

  try {
    firebaseClientAuth = initializeAuth(app, {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    firebaseClientAuth = getAuth(app);
  }

  return firebaseClientAuth;
}

async function waitForInitialAuthState() {
  const auth = getFirebaseClientAuth();
  if (!auth) {
    return;
  }

  if (initialAuthStatePromise) {
    return initialAuthStatePromise;
  }

  initialAuthStatePromise = new Promise<void>((resolve) => {
    const unsubscribe = onAuthStateChanged(
      auth,
      () => {
        unsubscribe();
        resolve();
      },
      () => {
        unsubscribe();
        resolve();
      },
    );
  });

  return initialAuthStatePromise;
}

export function createGoogleAuthProvider() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({
    prompt: "select_account",
  });
  return provider;
}

export async function getCurrentIdToken() {
  const auth = getFirebaseClientAuth();
  await waitForInitialAuthState();
  const user = auth?.currentUser ?? null;
  return user ? user.getIdToken() : null;
}
