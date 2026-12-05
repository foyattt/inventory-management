import { useEffect, useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { fetchProfile, getToken } from "../../lib/auth";

export function ProtectedRoute() {
  const location = useLocation();
  const [status, setStatus] = useState<"checking" | "ok" | "unauthenticated">(
    getToken() ? "checking" : "unauthenticated"
  );

  useEffect(() => {
    let cancelled = false;

    const verify = async () => {
      if (!getToken()) {
        if (!cancelled) setStatus("unauthenticated");
        return;
      }
      const profile = await fetchProfile();
      if (cancelled) return;
      setStatus(profile ? "ok" : "unauthenticated");
    };

    void verify();
    return () => {
      cancelled = true;
    };
  }, [location.pathname]);

  if (status === "checking") {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm text-slate-500">Checking session…</div>
      </div>
    );
  }

  if (status === "unauthenticated") {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return <Outlet />;
}