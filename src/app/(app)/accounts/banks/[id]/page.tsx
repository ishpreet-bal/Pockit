import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireAuth } from '@/lib/auth/guard';
import { connectionHistory } from '@/lib/bank/lifecycle';
import { isUuid } from '@/lib/http/ids';
import { PageHeader } from '../../../page-header';
import { DisconnectForm } from './form';

export const metadata: Metadata = { title: 'Disconnect a bank' };
export const dynamic = 'force-dynamic';

export default async function DisconnectBankPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const { user, workspace } = await requireAuth();
  const history = await connectionHistory({ userId: user.id, workspaceId: workspace.id }, id);
  if (!history) notFound();
  return (
    <>
      <PageHeader title={`Disconnect ${history.institution ?? 'this bank'}`} />
      <div className="mx-auto max-w-3xl px-4 py-4 sm:px-6"><DisconnectForm history={history} currency={workspace.baseCurrency} /></div>
    </>
  );
}
