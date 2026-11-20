import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireAuth } from '@/lib/auth/guard';
import { HistoryNotReady, reviewDetail } from '@/lib/bank/lifecycle';
import { isUuid } from '@/lib/http/ids';
import { PageHeader } from '../../../page-header';
import { ReviewForm } from './form';

export const metadata: Metadata = { title: 'Is this the same account?' };
export const dynamic = 'force-dynamic';

/** /accounts/review/<question id>, or /accounts/review/check for the transactions still to check. */
export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const checking = id === 'check';
  if (!checking && !isUuid(id)) notFound();
  const { user, workspace } = await requireAuth();
  let detail: Awaited<ReturnType<typeof reviewDetail>>;
  try { detail = await reviewDetail({ userId: user.id, workspaceId: workspace.id }, checking ? null : id); }
  catch (e) {
    if (e instanceof HistoryNotReady) return <><PageHeader title="Not ready yet" /><p className="px-6 py-4 text-sm">{e.message}</p></>;
    throw e;
  }
  if (!detail) notFound();
  const pairs = detail.pairs.filter((p) => p.status === 'pending').map((p) => ({ ...p, incoming: p.incoming!, existing: p.existing! }));
  return (
    <>
      <PageHeader title={checking ? 'Possible duplicates' : 'Is this the same account?'} />
      <div className="mx-auto max-w-3xl px-4 py-4 sm:px-6"><ReviewForm match={detail.match} pairs={pairs} /></div>
    </>
  );
}
