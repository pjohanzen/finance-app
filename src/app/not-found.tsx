import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found · Payday Router" };

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-6 text-center">
      <h1 className="text-2xl font-semibold tracking-[-0.025em]">
        Page not found
      </h1>
      <p className="mt-2 text-sm text-[var(--apple-text-secondary)]">
        This address does not lead anywhere. Your data is not affected.
      </p>
      <Link
        href="/"
        className="mt-6 inline-flex min-h-[44px] items-center rounded-xl bg-[var(--apple-blue-fill)] px-5 text-sm font-medium text-white transition hover:bg-[var(--apple-blue-fill-hover)] sm:min-h-[40px]"
      >
        Go to Dashboard
      </Link>
    </main>
  );
}
