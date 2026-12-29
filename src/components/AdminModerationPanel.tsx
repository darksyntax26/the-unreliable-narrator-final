import { useCallback, useEffect, useState } from 'react';
import { Loader2, Shield, VolumeX } from 'lucide-react';
import { ApiClientError } from '../lib/api';
import { socialApi, type MessageReportRecord } from '../lib/socialApi';

export function AdminModerationPanel() {
  const [statusData, setStatusData] = useState<Awaited<ReturnType<typeof socialApi.adminGetStatus>> | null>(null);
  const [reports, setReports] = useState<MessageReportRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [s, r] = await Promise.all([
        socialApi.adminGetStatus(),
        socialApi.adminListReports(),
      ]);
      setStatusData(s);
      setReports(r.reports);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load moderation console.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleResolve = async (id: string, status: 'dismissed' | 'actioned') => {
    try {
      await socialApi.adminResolveReport(id, status, status === 'actioned' ? 'Action taken by moderator.' : 'Dismissed after review.');
      setNotice(`Report marked ${status}.`);
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to update report.');
    }
  };

  const handleMute = async (targetAccountId: string, hours: number) => {
    try {
      await socialApi.adminSetMute(targetAccountId, hours, hours > 0 ? 'Moderation policy violation' : 'Mute lifted');
      setNotice(hours > 0 ? `User muted for ${hours}h.` : 'User unmuted.');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to update mute.');
    }
  };

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="border-b archival-rule pb-4">
        <p className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.15em] text-[#f5b841]">
          <Shield className="h-3.5 w-3.5" /> Administrator Console
        </p>
        <h1 className="mt-1 font-serif text-3xl font-semibold text-[#f1f5f9]">Moderation &amp; Audit</h1>
      </div>

      {error && <div className="mt-4 border border-[#f4516c]/60 bg-[#1a1220] px-4 py-2 text-xs text-[#fda4af]">{error}</div>}
      {notice && <div className="mt-4 border border-[#2dd4bf]/60 bg-[#0e2427] px-4 py-2 text-xs text-[#5eead4]">{notice}</div>}

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-20 text-sm text-[#94a3b8]">
          <Loader2 className="h-4 w-4 animate-spin text-[#f5b841]" /> Loading moderation queue…
        </div>
      ) : (
        <>
          {statusData && (
            <section className="mt-6 grid gap-3 sm:grid-cols-4">
              {[
                ['Accounts', statusData.totalAccounts],
                ['Profiles', statusData.totalProfiles],
                ['Active Cases', statusData.activeInvestigationSessions],
                ['Open Reports', statusData.openReportsCount],
              ].map(([label, val]) => (
                <div key={String(label)} className="border archival-rule bg-[#10192b] p-4">
                  <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">{label}</p>
                  <p className="mt-1 font-serif text-2xl text-[#f1f5f9] tabular-nums">{val}</p>
                </div>
              ))}
            </section>
          )}

          <section className="mt-6 border archival-rule bg-[#10192b]">
            <div className="border-b archival-rule px-4 py-3">
              <h2 className="font-serif text-xl text-[#f1f5f9]">Reports Queue ({reports.length})</h2>
            </div>
            {reports.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-[#64748b]">No moderation reports submitted.</p>
            ) : (
              <div className="divide-y divide-[#25201b]">
                {reports.map((r) => (
                  <div key={r.id} className="flex flex-wrap items-start justify-between gap-4 p-4">
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-sm text-[#f1f5f9]">
                        <span className="font-mono text-[11px] uppercase text-[#f5b841]">[{r.surface}]</span>{' '}
                        <strong>{r.reason}</strong> — <span className="text-[#94a3b8]">{r.status}</span>
                      </p>
                      <p className="text-xs text-[#a3b3c9]">
                        Reporter: {r.reporterDisplayName} · Target: {r.targetDisplayName ?? 'Unknown'}
                        {r.messageId ? ` · Msg #${r.messageId}` : ''}
                      </p>
                      {r.details && <p className="text-xs text-[#64748b]">{r.details}</p>}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {r.targetAccountId && (
                        <button
                          type="button"
                          onClick={() => void handleMute(r.targetAccountId!, 24)}
                          className="inline-flex items-center gap-1 rounded-sm border border-[#f4516c]/60 px-2.5 py-1.5 text-xs text-[#fda4af] cursor-pointer"
                        >
                          <VolumeX className="h-3.5 w-3.5" /> Mute 24h
                        </button>
                      )}
                      {r.status === 'open' && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleResolve(r.id, 'actioned')}
                            className="rounded-sm bg-[#274b3b] px-3 py-1.5 text-xs text-[#d7f3e5] cursor-pointer"
                          >
                            Action
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleResolve(r.id, 'dismissed')}
                            className="rounded-sm border archival-rule px-3 py-1.5 text-xs text-[#a3b3c9] cursor-pointer"
                          >
                            Dismiss
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {statusData && (
            <section className="mt-6 border archival-rule bg-[#10192b]">
              <div className="border-b archival-rule px-4 py-3">
                <h2 className="font-serif text-xl text-[#f1f5f9]">Recent Audit Log</h2>
              </div>
              <ul className="divide-y divide-[#25201b] text-xs">
                {statusData.recentAuditEvents.map((ev) => (
                  <li key={ev.id} className="flex flex-wrap justify-between gap-2 px-4 py-2.5">
                    <span className="font-mono text-[#fcd37d]">{ev.action}</span>
                    <span className="text-[#64748b]">{new Date(ev.createdAt).toLocaleString()}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </main>
  );
}
