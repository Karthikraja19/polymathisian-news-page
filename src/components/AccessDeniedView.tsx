import { ShieldAlert, ArrowLeft } from "lucide-react";

interface AccessDeniedViewProps {
  onGoToEdition: () => void;
  onGoToAccount: () => void;
}

export function AccessDeniedView({ onGoToEdition, onGoToAccount }: AccessDeniedViewProps) {
  return (
    <section className="mx-auto max-w-xl py-16">
      <div className="rounded-lg border border-rule bg-surface p-8 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-crimson/35 bg-crimson-soft text-crimson">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h1 className="mt-5 font-serif text-2xl font-semibold text-ink">
          Administrator Access Required
        </h1>
        <p className="mt-2.5 text-sm leading-relaxed text-ink-muted">
          Your account has <strong className="font-semibold text-ink">Viewer</strong> permissions.
          Internal newsroom modules (Wire, Desk, Queue, Ops, and User Management) are restricted to
          verified editorial administrators.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onGoToEdition}
            className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-lapis px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-lapis-hover"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Return to Public Edition
          </button>
          <button
            type="button"
            onClick={onGoToAccount}
            className="cursor-pointer rounded-md border border-rule-strong bg-paper px-4 py-2 text-xs font-medium text-ink transition-colors hover:border-cyan-accent hover:text-cyan-accent"
          >
            Manage Account
          </button>
        </div>
      </div>
    </section>
  );
}
