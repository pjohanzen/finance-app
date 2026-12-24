import type { Metadata } from "next";
import "./globals.css";
import { FinanceProvider } from "@/context/FinanceContext";
import { UndoToastProvider } from "@/context/UndoToastContext";
import { MotionProvider } from "@/components/ui/MotionProvider";

export const metadata: Metadata = {
  title: "Payday Router — Personal Finance",
  description:
    "Single-user, local-first personal finance and payday routing application.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body className="min-h-screen bg-[var(--apple-canvas)] text-[var(--apple-text)]">
        <MotionProvider>
          <FinanceProvider>
            <UndoToastProvider>{children}</UndoToastProvider>
          </FinanceProvider>
        </MotionProvider>
      </body>
    </html>
  );
}
