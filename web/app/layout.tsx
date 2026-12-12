import type { Metadata } from "next";
import { IBM_Plex_Mono, Inter } from "next/font/google";

import { Shell } from "@/components/shell";
import { cognitoConfigured, readSession } from "@/lib/account-server";
import { readDeskBalance } from "@/lib/desk-balance";

import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const plex = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-plex" });

export const metadata: Metadata = {
  title: "Bizzare Pulp",
  description: "Game keys on Cardano. A local desk for the Yano devnet.",
};

export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [desk, session] = await Promise.all([readDeskBalance(), readSession().catch(() => null)]);
  return (
    <html lang="en" className={`${inter.variable} ${plex.variable}`}>
      <body className="font-sans antialiased">
        <Shell initial={desk} account={{ session, cognito: cognitoConfigured() }}>
          {children}
        </Shell>
      </body>
    </html>
  );
}
