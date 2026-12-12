import { PageHeader } from "@/components/ui";
import { VaultApp } from "@/components/vault/vault-app";
import { requireVaultAccess, vaultState } from "@/lib/vault/vault-store";

export const metadata = { title: "Client logins", referrer: "no-referrer" };

export default async function VaultPage() {
  const user = await requireVaultAccess();
  const state = await vaultState(user.userId);
  return <div className="space-y-6">
    <PageHeader title="Client logins" description="Every login a client hands over, in one place: hosting, domains, email, social and website accounts. Logins are encrypted in your browser with your vault passphrase. The Hub's server, Claude and other AI tools can't read them." />
    <VaultApp userId={user.userId} state={state} />
  </div>;
}
