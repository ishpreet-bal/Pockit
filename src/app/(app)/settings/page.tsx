import type { Metadata } from 'next';
import { requireAuth } from '@/lib/auth/guard';
import { WorkspaceRepo } from '@/lib/data/repository';
import { PageHeader } from '../page-header';
import { MarketHealth } from './market-health';
import { TwoFactor } from './two-factor';
import { ResetWorkspace } from './reset-workspace';
import { DemoBanner } from '../demo-banner';
import { isDemoTour } from '@/lib/data/demo-workspace';
import { Card, CardHeader, CardBody } from '@/components/ui/primitives';
import { SettingsForms } from './forms';
import { getAiProvider } from '@/lib/ai';
import { env } from '@/lib/env';
import { AiPermission } from './ai-permission';
import Link from 'next/link';
import { AppearancePicker, ChangePassword, DeleteAccount, MotionPicker, SignOut } from './account';
import { aiCompany, hasAiConsent } from '@/lib/ai/consent';

export const metadata: Metadata = { title: 'Settings' };
export const dynamic = 'force-dynamic';

const GROUPS = [
  { key: 'personal', title: 'Personal information', detail: 'Name, time zone, date format' },
  { key: 'money', title: 'Financial preferences', detail: 'Pay, budget, savings, currency, categories' },
  { key: 'appearance', title: 'Appearance', detail: 'Light, dark or match your device' },
  { key: 'accessibility', title: 'Accessibility', detail: 'Motion and text size' },
  { key: 'notifications', title: 'Notifications', detail: 'Reminders and alerts' },
  { key: 'security', title: 'Connected accounts & security', detail: 'Banks, password, two-step sign-in, privacy' },
  { key: 'account', title: 'Account management', detail: 'Sign out, export, workspaces, delete' },
] as const;
type Key = (typeof GROUPS)[number]['key'];

/**
 * Settings in seven groups, as in the app. On a wide screen the groups sit in a
 * menu beside the open one; on a phone the list comes first and each group opens
 * as its own page. Nothing that was here before is gone: categories and learned
 * rules live under Financial preferences, technical details under Account
 * management.
 */
export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ section?: string }> }) {
  const { user, workspace, workspaces } = await requireAuth();
  const { section } = await searchParams;
  const chosen = GROUPS.find((g) => g.key === section)?.key ?? null;
  const open: Key = chosen ?? 'personal';
  const repo = new WorkspaceRepo(user.id, workspace.id, workspace.baseCurrency);

  const [categories, rules] = await Promise.all([
    repo.listCategories(), repo.listMerchantRules(),
  ]);

  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const provider = getAiProvider();

  const formProps = {
    profile: {
      displayName: user.displayName,
      baseCurrency: user.baseCurrency,
      timezone: user.timezone,
      locale: user.locale,
      fileRetention: user.fileRetention,
      aiEnabled: user.aiEnabled,
    },
    categories: categories
      .filter((c) => c.kind === 'expense')
      .map((c) => ({
        id: c.id, name: c.name, icon: c.icon,
        parent: c.parentId ? categoryById.get(c.parentId)?.name ?? null : null,
        classification: c.classification, necessity: c.necessity,
      })),
    rules: rules.map((r) => ({
      id: r.id, pattern: r.pattern, matchType: r.matchType, source: r.source, timesApplied: r.timesApplied,
      categoryName: r.categoryId ? categoryById.get(r.categoryId)?.name ?? null : null,
    })),
    aiProviderLabel: provider.capabilities.label,
    aiConfigured: provider.capabilities.vision || provider.capabilities.tools,
  };

  const group = GROUPS.find((g) => g.key === open)!;
  const linkRow = (href: string, title: string, detail: string) => (
    <Link href={href} className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[var(--surface-2)]">
      <span><span className="block font-medium">{title}</span><span className="block text-sm text-[var(--text-muted)]">{detail}</span></span>
      <span aria-hidden className="text-[var(--text-subtle)]">›</span>
    </Link>
  );

  return (
    <>
      <PageHeader title="Settings" description={user.isGuest ? 'Looking around with sample money' : `Signed in as ${user.email}`} />
      <div className="px-4 py-5 sm:px-6 lg:grid lg:grid-cols-[280px_minmax(0,1fr)] lg:gap-8 lg:px-8">
        {workspace.isDemo && !isDemoTour(workspace) && !user.isGuest ? <div className="mb-4 lg:col-span-2"><DemoBanner /></div> : null}

        {/* The groups: a menu beside the open one on desktop; the whole page on a phone until one is chosen. */}
        <nav aria-label="Settings" className={chosen ? 'hidden lg:block' : 'block'}>
          <ul className="overflow-hidden rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)] lg:sticky lg:top-20">
            {GROUPS.map((g) => {
              const on = g.key === open;
              return (
                <li key={g.key} className="border-b border-[var(--border)] last:border-0">
                  <Link href={`/settings?section=${g.key}`} aria-current={on ? 'page' : undefined}
                    className={`flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[var(--surface-2)] ${on ? 'lg:bg-[var(--accent-soft)]' : ''}`}>
                    <span className="min-w-0">
                      <span className={`block text-[15px] font-medium ${on ? 'lg:text-[var(--accent)]' : ''}`}>{g.title}</span>
                      <span className="block truncate text-sm text-[var(--text-muted)]">{g.detail}</span>
                    </span>
                    <span aria-hidden className="text-[var(--text-subtle)] lg:hidden">›</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <section aria-labelledby="settings-group" className={`${chosen ? 'block' : 'hidden lg:block'} min-w-0 space-y-4`}>
          {chosen ? <Link href="/settings" className="inline-flex text-sm font-semibold text-[var(--accent)] hover:underline lg:hidden">‹ All settings</Link> : null}
          <h2 id="settings-group" className="text-xl font-bold tracking-tight">{group.title}</h2>

          {open === 'personal' ? (
            <>
              <SettingsForms {...formProps} part="profile" />
              <p className="text-sm text-[var(--text-muted)]">Email: <strong className="text-[var(--text)]">{user.isGuest ? 'none yet (a temporary account)' : user.email}</strong></p>
            </>
          ) : null}

          {open === 'money' ? (
            <>
              <div className="overflow-hidden rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
                {linkRow('/recurring', 'Income and bills', 'Your pay schedule, bills and subscriptions')}
                {linkRow('/budget', 'Budget and savings target', 'How your month adds up, and how much you save')}
                {linkRow('/goals', 'Goals', 'What you’re saving for')}
                {linkRow('/accounts', 'Accounts you spend from', 'Which accounts make up what’s available to spend')}
              </div>
              <SettingsForms {...formProps} part="currency" />
              <SettingsForms {...formProps} part="advanced" />
            </>
          ) : null}

          {open === 'appearance' ? <AppearancePicker /> : null}

          {open === 'accessibility' ? (
            <>
              <MotionPicker />
              <Card>
                <CardHeader title="Text size" />
                <CardBody className="text-sm text-[var(--text-muted)]">
                  Pockit follows your browser’s zoom and text size (Ctrl or ⌘ with + and −), and the layout rearranges to fit. In the iPhone app, text size is in Profile → Accessibility.
                </CardBody>
              </Card>
              <p className="text-sm text-[var(--text-muted)]">Money that goes up or down always shows a + or −, never colour alone.</p>
            </>
          ) : null}

          {open === 'notifications' ? (
            <Card>
              <CardBody className="space-y-2 pt-5 text-sm">
                <p>Bill reminders, budget alerts and the weekly summary are sent by the iPhone app, so they’re turned on there: Profile → Notifications.</p>
                <p className="text-[var(--text-muted)]">Pockit doesn’t send marketing email.</p>
              </CardBody>
            </Card>
          ) : null}

          {open === 'security' ? (
            <>
              <div className="overflow-hidden rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
                {linkRow('/accounts', 'Banks and accounts', 'Connected read-only through Plaid, or added by hand')}
              </div>
              {user.isGuest ? null : <ChangePassword />}
              <TwoFactor />
              <AiPermission provider={aiCompany()} allowed={await hasAiConsent(user.id)} />
              <SettingsForms {...formProps} part="privacy" />
              <Card>
                <CardHeader title="What is sent to an AI provider" />
                <CardBody className="space-y-2 text-sm text-[var(--text-muted)]">
                  <p><strong className="text-[var(--text)]">Currently active:</strong> {provider.capabilities.label}</p>
                  <ul className="list-inside list-disc space-y-1">
                    <li>CSV, Excel and text-based PDF files are read on Pockit’s server and are <strong>never</strong> sent to an AI provider.</li>
                    <li>Screenshots and scanned PDFs are sent as the file itself, to read the transactions in it.</li>
                    <li>Ask Pock sends your question and the <strong>results of the specific lookups</strong> it makes, never your full transaction history.</li>
                    <li>Your email address, password and account numbers are never sent.</li>
                  </ul>
                </CardBody>
              </Card>
            </>
          ) : null}

          {open === 'account' ? (
            <>
              <SignOut email={user.isGuest ? null : user.email} />
              <SettingsForms {...formProps} part="export" />
              <Card>
                <CardHeader title="Workspaces" />
                <CardBody>
                  <ul className="space-y-1.5">
                    {workspaces.map((w) => (
                      <li key={w.id} className="flex items-center justify-between gap-2 text-sm">
                        <span className="flex items-center gap-2">
                          <span className="h-2 w-2 rounded-full" style={{ background: w.kind === 'business' ? '#7d5ba6' : 'var(--accent)' }} />
                          {w.name}
                          {w.isDemo ? <span className="text-xs text-[var(--text-subtle)]">demo data</span> : null}
                        </span>
                        <span className="text-xs text-[var(--text-muted)]">{w.baseCurrency} · {w.role}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-3 text-xs text-[var(--text-subtle)]">Transactions never move between workspaces.</p>
                </CardBody>
              </Card>
              <div className="overflow-hidden rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
                {linkRow('/privacy', 'Privacy policy', 'What Pockit keeps, and why')}
                {linkRow('/terms', 'Terms of use', 'The agreement for using Pockit')}
              </div>
              <details className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5 text-sm font-medium hover:bg-[var(--surface-2)]">
                  <span>Technical details</span>
                  <span className="text-xs text-[var(--text-subtle)] group-open:hidden">Market data, storage</span>
                </summary>
                <div className="mt-4 space-y-4">
                  <MarketHealth />
                  <Card>
                    <CardHeader title="Storage" />
                    <CardBody className="space-y-1 text-sm text-[var(--text-muted)]">
                      <p>Storage driver: <strong className="text-[var(--text)]">{env.STORAGE_DRIVER}</strong>. Uploads are capped at <strong className="text-[var(--text)]">{env.MAX_UPLOAD_MB} MB</strong>.</p>
                      <p className="text-xs text-[var(--text-subtle)]">Uploaded files are private to your workspace and served only through an authenticated route.</p>
                    </CardBody>
                  </Card>
                </div>
              </details>
              <ResetWorkspace workspaceName={workspace.name} />
              {user.isGuest ? null : <DeleteAccount />}
            </>
          ) : null}
        </section>
      </div>
    </>
  );
}
