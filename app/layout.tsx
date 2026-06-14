import type { Metadata } from "next";
import { Inter, Nunito } from "next/font/google";
import "./globals.css";
import { AgentProvider } from "@/components/agent/AgentContext";
import { Dock } from "@/components/layout/Dock";
import { ChatDrawer } from "@/components/chat/ChatDrawer";

const nunito = Nunito({
  subsets: ["latin"],
  weight: ["700", "800", "900"],
  variable: "--font-nunito",
});

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-inter",
});

export const metadata: Metadata = {
  title: "Ryvlo",
  description: "All-in-one Jarvis dashboard for Jie's solo agency",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${nunito.variable} ${inter.variable}`}>
      <body>
        <AgentProvider>
          <Dock />
          {/*
            Padding is mobile-first:
              - phones: no left dock → px-4, plus bottom room for the fixed
                tab bar (88px) + iOS safe-area (pb-safe).
              - ≥768px: the left clay dock returns → pl-[116px], normal gutters.
          */}
          <main className="px-4 pb-[104px] pt-5 pb-safe md:py-6 md:pl-[116px] md:pr-6">
            {children}
          </main>
          <ChatDrawer />
        </AgentProvider>
      </body>
    </html>
  );
}
