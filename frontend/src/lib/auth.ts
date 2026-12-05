// frontend/src/lib/auth.ts

import { getToken, setToken, api } from "../api/client";

const USER_KEY = "stockwise_user";

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: string;
}

/** Re-export so callers can import session helpers from one place. */
export { getToken, setToken };

export function isAuthenticated(): boolean {
  return Boolean(getToken());
}

export function getStoredUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as AuthUser;
  } catch {
    return null;
  }
}

export function setStoredUser(user: AuthUser | null): void {
  if (!user) {
    localStorage.removeItem(USER_KEY);
    return;
  }
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession(): void {
  setToken(null);
  setStoredUser(null);
}

export function logout(): void {
  clearSession();
  window.location.href = "/login";
}

export function safeRedirectPath(value: string | null | undefined): string {
  if (!value) return "/";
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/login")) {
    return "/";
  }
  return value;
}

export async function fetchProfile(): Promise<AuthUser | null> {
  if (!getToken()) return null;
  try {
    const res = await api<{ success: boolean; data: AuthUser }>("/auth/me");
    setStoredUser(res.data);
    return res.data;
  } catch {
    clearSession();
    return null;
  }
}