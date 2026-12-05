import { LogOut } from "lucide-react";
import { getStoredUser, logout } from "../../lib/auth";

export function HeaderSession() {
  const user = getStoredUser();

  return (
    <div className="flex items-center gap-3">
      {user?.fullName && (
        <span className="hidden sm:inline text-sm text-slate-600 truncate max-w-[10rem]">
          {user.fullName}
        </span>
      )}
      <button
        type="button"
        onClick={logout}
        className="text-sm text-slate-600 hover:text-slate-900 flex items-center gap-1.5"
      >
        <LogOut size={14} />
        Log out
      </button>
    </div>
  );
}
