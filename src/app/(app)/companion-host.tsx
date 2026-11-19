import { requireAuth } from '@/lib/auth/guard';
import { WorkspaceRepo } from '@/lib/data/repository';
import { Companion } from '@/components/brand/companion';

/**
 * Pock in the corner of every page.
 *
 * What Pock has to say comes from the insight cards (src/lib/finance/guidance.ts),
 * fetched by the companion after the page has loaded: the same cards, figures and
 * dismissals as the app's Pock, worked out in one place. This used to compute its
 * own tip from a second, simpler calculation, on every page load.
 *
 * A brand new workspace, with nothing to work from yet, gets one welcome tip.
 */
export async function CompanionHost() {
  const { user, workspace } = await requireAuth();
  const repo = new WorkspaceRepo(user.id, workspace.id, workspace.baseCurrency);
  const [txns, manual] = await Promise.all([repo.listTransactions(), repo.listManualSchedules()]);

  if (txns.length === 0 && manual.length === 0) {
    return (
      <Companion
        tip={{
          id: 'welcome',
          mood: 'happy',
          text: "I'm Pock. Add a bill or a transaction and I'll start telling you what's coming and what's safe to spend.",
          action: { href: '/recurring', label: 'Add a recurring bill' },
        }}
      />
    );
  }
  return <Companion tip={null} />;
}
