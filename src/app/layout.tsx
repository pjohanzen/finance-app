import type { Metadata, Viewport } from "next";
import "./globals.css";
import { FinanceProvider } from "@/context/FinanceContext";
import { UndoToastProvider } from "@/context/UndoToastContext";
import { MotionProvider } from "@/components/ui/MotionProvider";
import { STORAGE_KEY } from "@/lib/storage";

// No title here: each page sets its own, and a second one would compete with it.
export const metadata: Metadata = {
  description:
    "Track your accounts, split each payday, and keep bills and savings on course. Your data stays in your browser.",
};

export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f2f2f7" },
    { media: "(prefers-color-scheme: dark)", color: "#0b0b0d" },
  ],
};

/** Runs before the first paint, so the light theme never flashes dark. */
const THEME_SCRIPT = `try{var s=JSON.parse(localStorage.getItem(${JSON.stringify(
  STORAGE_KEY
)}));if(s.settings.theme==="light")document.documentElement.classList.remove("dark")}catch(e){}`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-dvh bg-[var(--apple-canvas)] text-[var(--apple-text)]">
        <MotionProvider>
          <FinanceProvider>
            <UndoToastProvider>{children}</UndoToastProvider>
          </FinanceProvider>
        </MotionProvider>
      </body>
    </html>
  );
}
