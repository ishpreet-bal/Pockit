import type { Metadata } from 'next';
import { requireAuth } from '@/lib/auth/guard';
import { PageHeader } from '../page-header';
import { TogetherClient } from './together-client';

export const metadata: Metadata = { title: 'Together' };
export const dynamic = 'force-dynamic';

/** Shared money: shared spaces (budget, bills, who paid, who owes whom) and friends you split with. */
export default async function TogetherPage() {
  const { workspace } = await requireAuth();
  return (
    <>
      <PageHeader title="Together" description="Shared budgets with a partner, roommates or family, and who owes whom." />
      <TogetherClient activeId={workspace.id} />
    </>
  );
}
