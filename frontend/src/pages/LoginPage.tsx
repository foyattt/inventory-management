import { FormEvent, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { login } from "../features/auth/api";
import { fetchProfile, isAuthenticated, safeRedirectPath } from "../lib/auth";

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const fromState = (location.state as { from?: { pathname?: string; search?: string } } | null)
    ?.from;
  const fromQuery = new URLSearchParams(location.search).get("from");
  const redirectTo = safeRedirectPath(
    fromState?.pathname
      ? `${fromState.pathname}${fromState.search || ""}`
      : fromQuery
  );

  useEffect(() => {
    let cancelled = false;
    const bounceIfSignedIn = async () => {
      if (!isAuthenticated()) return;
      const profile = await fetchProfile();
      if (!cancelled && profile) {
        navigate(redirectTo, { replace: true });
      }
    };
    void bounceIfSignedIn();
    return () => {
      cancelled = true;
    };
  }, [navigate, redirectTo]);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      await login(email.trim(), password);
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="w-full max-w-md">
        <form
          onSubmit={onSubmit}
          className="bg-white rounded-xl border border-slate-200 shadow-sm p-8"
        >
          <div className="flex items-center gap-2 mb-8">
            <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center font-bold text-sm text-white">
              S
            </div>
            <span className="font-semibold text-lg text-slate-900">ZeSino</span>
          </div>
          <h1 className="text-xl font-semibold text-slate-900 mb-1">Sign in</h1>
          <p className="text-sm text-slate-500 mb-6">
            Sign in with your account to access Reports, Inventory, POS, and
            the rest of the workspace.
          </p>
          {error && (
            <p className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2 mb-4">
              {error}
            </p>
          )}
          <label className="block text-sm font-medium text-slate-700 mb-1.5">
            Email
          </label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="username"
            className="w-full mb-4 px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            required
          />
          <label className="block text-sm font-medium text-slate-700 mb-1.5">
            Password
          </label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            className="w-full mb-6 px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            required
          />
          <button
            type="submit"
            disabled={loading}
            className="w-full px-4 py-2.5 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-60"
          >
            {loading ? "Signing in..." : "Sign in"}
          </button>
        </form>
      </div>
    </div>
  );
}
