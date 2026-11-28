import { unstable_noStore as noStore } from 'next/cache';
import ViewShell from '@/components/ViewShell';
import AuthFrame from '@/components/AuthFrame';
import Icon from '@/components/Icon';
import { getViewAccess, loadViewDebts, viewLinkIsActive } from '@/lib/view-access';
import DebtsClient from '@/app/debts/DebtsClient';
import ViewUnlockClient from './ViewUnlockClient';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function InactiveView() {
  return (
    <AuthFrame aside={false}>
      <div className="text-center">
        <div className="w-11 h-11 rounded-2xl bg-paper-tint text-ink-mute flex items-center justify-center mx-auto mb-4">
          <Icon name="link" size={20} />
        </div>
        <h1 className="text-xl font-semibold tracking-tight">This view link is not active</h1>
        <p className="text-sm text-ink-soft mt-2 leading-relaxed">
          The owner may have replaced or revoked it. Ask them for a new link and password.
        </p>
      </div>
    </AuthFrame>
  );
}

export default async function ViewDebtsPage({ params }) {
  noStore();
  const active = await viewLinkIsActive(params.token);
  if (!active) return <InactiveView />;

  const access = await getViewAccess(params.token);
  if (!access) return <ViewUnlockClient token={params.token} />;

  const loaded = await loadViewDebts(access.userId);
  const expiresLabel = new Date(access.expiresAt).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });

  return (
    <ViewShell token={params.token} ownerName={loaded.ownerName}>
      <div className="px-4 md:px-8 pt-5 max-w-5xl mx-auto w-full">
        <div className="callout callout-info">
          <Icon name="shield" size={17} className="mt-0.5 shrink-0" />
          <div>
          <p className="text-sm font-semibold text-ink">View only</p>
          <p className="text-xs mt-1">
            You can see the same debts and payments. Adding, editing, deleting, payments, and export stay off.
            This view closes on this device after {expiresLabel}.
          </p>
          </div>
        </div>
      </div>
      <DebtsClient
        readOnly
        linkBase={`/view/${params.token}`}
        initialDebts={loaded.debts}
        initialCategories={loaded.categories}
        initialInstrumentTags={loaded.instrumentTags}
        initialPriorities={loaded.priorities}
      />
    </ViewShell>
  );
}
