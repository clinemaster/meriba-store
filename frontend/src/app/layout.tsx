import type { Metadata, Viewport } from "next";

import { AppShell } from "@/components/AppShell";
import { SelectMenus } from "@/components/SelectMenus";
import { DatePickerMenus } from "@/components/DatePickerMenus";
import { AuthProvider } from "@/lib/auth";

import "./globals.css";

export const metadata: Metadata = { title: "MERIBA Store", description: "MERIBA Liquor Store Management System" };

// Said outright so a phone shows the page at its own width, in the navy of the top bar.
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#1E3A5F" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>
          <AppShell>{children}</AppShell>
          <SelectMenus />
          <DatePickerMenus />
        </AuthProvider>
      </body>
    </html>
  );
}
