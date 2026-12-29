import { LogIn, RefreshCw, User } from "lucide-react";
import type { AuthUser } from "../lib/types";

export type NavTab = "admin" | "edition" | "wire" | "desk" | "queue" | "ops" | "account";

interface HeaderProps {
  activeTab: NavTab;
  user: AuthUser | null;
  onNavigatePath: (path: string) => void;
  onFetchNow: () => void;
  isFetching: boolean;
}

const ADMIN_NAV_ITEMS: Array<{ id: NavTab; path: string; label: string }> = [
  { id: "admin", path: "/admin", label: "Dashboard" },
  { id: "edition", path: "/edition", label: "Edition" },
  { id: "wire", path: "/wire", label: "Wire" },
  { id: "desk", path: "/desk", label: "Desk" },
  { id: "queue", path: "/queue", label: "Queue" },
  { id: "ops", path: "/ops", label: "Ops" },
];

const PUBLIC_NAV_ITEMS: Array<{ id: NavTab; path: string; label: string }> = [
  { id: "edition", path: "/edition", label: "Edition" },
];

export function Header({
  activeTab,
  user,
  onNavigatePath,
  onFetchNow,
  isFetching,
}: HeaderProps) {
  const isAdmin = user?.role === "ADMIN" && !user.mustChangePassword;
  const navItems = isAdmin ? ADMIN_NAV_ITEMS : PUBLIC_NAV_ITEMS;

  return (
    <header className="sticky top-0 z-30 border-b border-rule bg-paper/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-[1360px] items-center justify-between gap-6 px-6 lg:px-10">
        <button
          type="button"
          onClick={() => onNavigatePath(isAdmin ? "/admin" : "/edition")}
          className="cursor-pointer font-sans text-lg font-semibold tracking-[0.22em] text-ink whitespace-nowrap shrink-0 transition-colors hover:text-cyan-accent focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-accent"
        >
          POLYMATHISIAN
        </button>

        <nav
          className="flex h-full items-center gap-6 overflow-x-auto overflow-y-hidden [scrollbar-width:none] sm:gap-8 [&::-webkit-scrollbar]:hidden"
          aria-label="Primary navigation"
        >
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigatePath(item.path)}
                className={`relative inline-flex h-full cursor-pointer items-center text-sm font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-accent ${
                  active ? "text-ink" : "text-ink-muted hover:text-ink"
                }`}
              >
                {item.label}
                <span
                  aria-hidden="true"
                  className={`absolute inset-x-0 bottom-0 h-[2px] bg-cyan-accent transition-opacity duration-200 ${
                    active ? "opacity-100" : "opacity-0"
                  }`}
                />
              </button>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-2.5">
          {isAdmin && (
            <button
              type="button"
              onClick={onFetchNow}
              disabled={isFetching}
              className="hidden cursor-pointer items-center gap-2 rounded-md bg-lapis px-3.5 py-2 text-xs font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:bg-lapis-hover disabled:cursor-not-allowed disabled:opacity-70 sm:inline-flex"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />
              {isFetching ? "Fetching..." : "Fetch News"}
            </button>
          )}

          {user ? (
            <button
              type="button"
              onClick={() => onNavigatePath("/account")}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                activeTab === "account"
                  ? "border-cyan-accent bg-lapis-soft text-cyan-accent"
                  : "border-rule-strong bg-surface text-ink hover:border-cyan-accent hover:text-cyan-accent"
              }`}
            >
              <User className="h-3.5 w-3.5" />
              <span className="hidden md:inline">{user.fullName.split(" ")[0]}</span>
              <span className="md:hidden">Account</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigatePath("/login")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-rule-strong bg-surface px-3.5 py-2 text-xs font-medium text-ink whitespace-nowrap shrink-0 transition-colors hover:border-cyan-accent hover:text-cyan-accent"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign In
              </button>
              <button
                type="button"
                onClick={() => onNavigatePath("/signup")}
                className="hidden cursor-pointer items-center rounded-md bg-lapis px-3.5 py-2 text-xs font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:bg-lapis-hover sm:inline-flex"
              >
                Create Account
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
