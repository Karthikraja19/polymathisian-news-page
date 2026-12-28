import { RefreshCw } from "lucide-react";

export type NavTab = "edition" | "wire" | "desk" | "queue" | "ops";

interface HeaderProps {
  activeTab: NavTab;
  onTabChange: (tab: NavTab) => void;
  onFetchNow: () => void;
  isFetching: boolean;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string }> = [
  { id: "edition", label: "Edition" },
  { id: "wire", label: "Wire" },
  { id: "desk", label: "Desk" },
  { id: "queue", label: "Queue" },
  { id: "ops", label: "Ops" },
];

export function Header({ activeTab, onTabChange, onFetchNow, isFetching }: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-rule bg-paper/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-[1360px] items-center justify-between gap-8 px-6 lg:px-10">
        <button
          type="button"
          onClick={() => onTabChange("wire")}
          className="cursor-pointer font-sans text-lg font-semibold tracking-[0.22em] text-ink whitespace-nowrap shrink-0 transition-colors hover:text-cyan-accent focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-accent"
        >
          POLYMATHISIAN
        </button>

        <nav
          className="flex h-full items-center gap-6 overflow-x-auto overflow-y-hidden [scrollbar-width:none] sm:gap-8 [&::-webkit-scrollbar]:hidden"
          aria-label="Primary navigation"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onTabChange(item.id)}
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

        <div className="shrink-0">
          <button
            type="button"
            onClick={onFetchNow}
            disabled={isFetching}
            className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-lapis px-4 py-2 text-xs font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:bg-lapis-hover disabled:cursor-not-allowed disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-accent"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />
            {isFetching ? "Fetching..." : "Fetch News"}
          </button>
        </div>
      </div>
    </header>
  );
}
