import type { Metadata } from "next";
import "./globals.css";

import AuthGuard from "../components/AuthGuard";
import RealtimeSync from "../components/RealtimeSync";
import TaskWidgetServiceWorker from "../components/TaskWidgetServiceWorker";

export const metadata: Metadata = {
  title: "WeiS-Space · Market Intelligence & Personal Space",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/weis-tasks.svg", apple: "/weis-tasks.svg" },
  appleWebApp: { capable: true, statusBarStyle: "default", title: "WeiS" },
  description:
    "WeiS's personal cloud space",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="zh-CN"
      suppressHydrationWarning
    >
      <body>
        <AuthGuard>
          <TaskWidgetServiceWorker />
          <RealtimeSync>
            {children}
          </RealtimeSync>
        </AuthGuard>
      </body>
    </html>
  );
}
