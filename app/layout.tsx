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
          <main className="pl-[116px] pr-6 py-6">{children}</main>
          <ChatDrawer />
        </AgentProvider>
      </body>
    </html>
  );
}
