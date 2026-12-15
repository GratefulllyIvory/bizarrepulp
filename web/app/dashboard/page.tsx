import Link from "next/link";

import { ProfileDesk } from "@/components/profile-desk";
import { readSession } from "@/lib/account-server";
import { loadProfile, type ProfileHoldings } from "@/lib/profile";
import { loadChain } from "@/lib/state";

export const dynamic = "force-dynamic";

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const params = await searchParams;
  const tab = params.tab === "created" ? "created" : "collected";
  const session = await readSession();
  const { press } = await loadChain();
  let profile: ProfileHoldings | null = null;
  let profileError: string | null = null;
  if (session?.address) {
    try {
      profile = await loadProfile(session.address);
    } catch (caught) {
      profileError = caught instanceof Error ? caught.message : "The library could not be read.";
    }
  }

  if (!session) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold text-white">Profile</h1>
        <p className="rounded-md bg-panel px-4 py-6 text-sm text-muted">
          Create an account from Connect in the header, or continue as a guest with the connected wallet. A guest profile reads the keys, ADA, PULP, and transactions at that address and does not save a name or email.
        </p>
        <Link href="/" className="text-sm text-steam">Back to the store</Link>
      </div>
    );
  }
  if (!session.address) {
    return (
      <p className="rounded-md bg-panel px-4 py-6 text-sm text-muted">
        Open Connect and use the connected wallet for {session.name}. Games and created projects both read that address.
      </p>
    );
  }
  if (profileError || !profile) {
    return <p className="rounded-md bg-panel px-4 py-6 text-sm text-pink">{profileError ?? "The library could not be read."}</p>;
  }

  const guest = session.provider === "guest";
  return (
    <ProfileDesk
      name={guest ? "Guest" : session.name}
      email={session.email}
      address={session.address}
      guest={guest}
      ada={profile.ada}
      pulp={profile.pulp}
      pulpRaw={profile.pulpRaw}
      collected={profile.collected}
      created={profile.created}
      activity={profile.activity}
      activityNote={profile.activityNote}
      tab={tab}
      press={press}
    />
  );
}
