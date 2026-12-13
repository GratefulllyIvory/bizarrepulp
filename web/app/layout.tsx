import type { Metadata } from "next";
import { IBM_Plex_Mono, Inter } from "next/font/google";

import { Shell } from "@/components/shell";
import { cognitoConfigured, readSession } from "@/lib/account-server";
import { noticesFor } from "@/lib/council-notices";
import { readDeskBalance } from "@/lib/desk-balance";
import { cardanoNetwork } from "@/lib/provider";

import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const plex = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-plex" });

export const metadata: Metadata = {
  title: "Bizarre Pulp",
  description: "Game keys on Cardano.",
};

export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [desk, session] = await Promise.all([readDeskBalance(), readSession().catch(() => null)]);
  return (
    <html lang="en" className={`${inter.variable} ${plex.variable}`}>
      <body className="font-sans antialiased">
        <Shell
          chain={cardanoNetwork()}
          initial={desk}
          account={{
            session,
            cognito: cognitoConfigured(),
            notices: session?.email ? noticesFor(session.email).map(({ proposalId, label, at }) => ({ proposalId, label, at })) : [],
          }}
        >
          {children}
        </Shell>
      </body>
    </html>
  );
}
