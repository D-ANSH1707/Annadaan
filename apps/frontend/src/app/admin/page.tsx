'use client';

import {
  ArrowRight, CircleAlert, Heart, LogOut, PackageCheck, Search, ShieldCheck, X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { apiRequest, readToken } from '../../lib/api';

type User = { id: string; firstName: string; lastName: string; email: string; phone: string; role: string };
type InventoryItem = {
  id: string; donationId: string; donorName: string; donorEmail: string; donorPhone: string;
  address: string; pinCode: string; state: string; district: string; city: string;
  donationType: string; quantity: number; unit: string; description?: string | null; status: string;
  ngoId?: string | null; ngoName?: string | null; awaitingNgoAccept?: boolean;
  volunteerName?: string | null; createdAt: string;
};
type InventorySummary = {
  total: number; created: number; awaitingAccept?: number; accepted?: number;
  inProgress: number; completed: number;
};
type PendingNgo = {
  id: string; ngoName: string; registrationNo: string; contactEmail: string;
  city: { name: string }; state: { name: string };
};
type ApprovedNgo = { id: string; ngoName: string; contactPhone: string; city: { name: string }; state: { name: string } };
type MatchingDonation = {
  id: string; donationId: string; quantity: number; unit: string; donorName: string; createdAt: string;
};
type NgoRequestItem = {
  id: string; donationType: string; quantity?: number | null; unit?: string | null; notes?: string | null;
  urgency: string; status: string; createdAt: string; matchingCount: number;
  matchingDonations: MatchingDonation[];
  ngo: { id: string; ngoName: string; contactEmail: string; contactPhone: string; city: { name: string }; state: { name: string } };
  assignedDonation?: { donationId: string; status: string } | null;
};

function isAdmin(role?: string) {
  return role === 'ADMIN' || role === 'SUPER_ADMIN';
}

export default function AdminPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [summary, setSummary] = useState<InventorySummary | null>(null);
  const [pendingNgos, setPendingNgos] = useState<PendingNgo[]>([]);
  const [approvedNgos, setApprovedNgos] = useState<ApprovedNgo[]>([]);
  const [ngoRequests, setNgoRequests] = useState<NgoRequestItem[]>([]);
  const [assignChoices, setAssignChoices] = useState<Record<string, string>>({});
  const [requestAssignChoices, setRequestAssignChoices] = useState<Record<string, string>>({});
  const [assigningId, setAssigningId] = useState<string | null>(null);
  const [inventoryQuery, setInventoryQuery] = useState('');
  const [email, setEmail] = useState('admin@annadaan.com');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dark, setDark] = useState(false);

  const loadAdminData = useCallback(async () => {
    const [inventoryResult, pendingResult, approvedResult, requestResult] = await Promise.allSettled([
      apiRequest<{ inventory: InventoryItem[]; summary: InventorySummary }>('/admin/inventory'),
      apiRequest<{ ngos: PendingNgo[] }>('/admin/ngos/pending'),
      apiRequest<{ ngos: ApprovedNgo[] }>('/admin/ngos'),
      apiRequest<{ requests: NgoRequestItem[] }>('/admin/requests'),
    ]);
    if (inventoryResult.status === 'fulfilled') {
      setInventory(inventoryResult.value.inventory);
      setSummary(inventoryResult.value.summary);
    } else {
      throw inventoryResult.reason instanceof Error ? inventoryResult.reason : new Error('Could not load inventory.');
    }
    if (pendingResult.status === 'fulfilled') setPendingNgos(pendingResult.value.ngos);
    if (approvedResult.status === 'fulfilled') setApprovedNgos(approvedResult.value.ngos);
    if (requestResult.status === 'fulfilled') {
      setNgoRequests(requestResult.value.requests);
    } else {
      setNgoRequests([]);
      setError(requestResult.reason instanceof Error
        ? `Item requests unavailable: ${requestResult.reason.message}`
        : 'Item requests unavailable. Database may need a schema update.');
    }
  }, []);

  useEffect(() => {
    try { setDark(localStorage.getItem('annadaan-theme') === 'dark'); } catch { setDark(false); }
    const boot = async () => {
      if (!readToken()) {
        setReady(true);
        return;
      }
      try {
        const { user: current } = await apiRequest<{ user: User }>('/auth/me');
        setUser(current);
        if (isAdmin(current.role)) await loadAdminData();
      } catch {
        localStorage.removeItem('annadaan-token');
      } finally {
        setReady(true);
      }
    };
    void boot();
  }, [loadAdminData]);

  const filteredInventory = useMemo(() => {
    const term = inventoryQuery.trim().toLowerCase();
    if (!term) return inventory;
    return inventory.filter((item) =>
      `${item.donorName} ${item.donorEmail} ${item.donorPhone} ${item.donationType} ${item.donationId} ${item.city} ${item.state} ${item.status} ${item.ngoName ?? ''}`
        .toLowerCase()
        .includes(term));
  }, [inventory, inventoryQuery]);

  async function submitLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      const result = await apiRequest<{ token?: string; user: User }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password, role: 'ADMIN' }),
      });
      if (result.token) localStorage.setItem('annadaan-token', result.token);
      if (!isAdmin(result.user.role)) {
        localStorage.removeItem('annadaan-token');
        throw new Error('This account is not an administrator.');
      }
      setUser(result.user);
      setNotice(`Welcome, ${result.user.firstName}.`);
      await loadAdminData();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  }

  async function reviewNgo(id: string, status: 'APPROVED' | 'REJECTED') {
    setError('');
    try {
      await apiRequest(`/admin/ngos/${id}/verification`, { method: 'PATCH', body: JSON.stringify({ status }) });
      setNotice(status === 'APPROVED' ? 'NGO verified.' : 'NGO declined.');
      const [pendingData, approvedData] = await Promise.all([
        apiRequest<{ ngos: PendingNgo[] }>('/admin/ngos/pending'),
        apiRequest<{ ngos: ApprovedNgo[] }>('/admin/ngos'),
      ]);
      setPendingNgos(pendingData.ngos);
      setApprovedNgos(approvedData.ngos);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update NGO status.');
    }
  }

  async function assignDonation(donationId: string, ngoIdOverride?: string, requestId?: string) {
    const ngoId = ngoIdOverride ?? assignChoices[donationId];
    if (!ngoId) {
      setError('Choose an NGO before assigning.');
      return;
    }
    setError('');
    setAssigningId(donationId);
    try {
      const result = await apiRequest<{ ngo: { ngoName: string } }>(`/admin/donations/${donationId}/assign`, {
        method: 'POST',
        body: JSON.stringify({ ngoId, requestId }),
      });
      setNotice(`Assigned to ${result.ngo.ngoName}. That NGO was alerted to accept.`);
      await loadAdminData();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not assign donation.');
    } finally {
      setAssigningId(null);
    }
  }

  async function assignFromRequest(request: NgoRequestItem) {
    const donationId = requestAssignChoices[request.id] ?? request.matchingDonations[0]?.id;
    if (!donationId) {
      setError('No matching unassigned donation for this request yet.');
      return;
    }
    await assignDonation(donationId, request.ngo.id, request.id);
  }

  function signOut() {
    localStorage.removeItem('annadaan-token');
    router.replace('/');
  }

  if (!ready) {
    return <div className={`app${dark ? ' dark' : ''} admin-page`}><div className="admin-loading">Loading admin…</div></div>;
  }

  return (
    <div className={`app${dark ? ' dark' : ''} admin-page`}>
      <header className="navbar admin-navbar">
        <Link className="brand" href="/">
          <span className="brand-mark"><Heart size={18} fill="currentColor" /></span>
          <span>annadaan<span className="brand-india">india</span></span>
        </Link>
        <div className="nav-actions">
          {user && isAdmin(user.role) && (
            <button className="btn btn-primary" onClick={signOut}><LogOut size={15} /> Sign out</button>
          )}
        </div>
      </header>

      {!user || !isAdmin(user.role) ? (
        <main className="admin-auth section">
          <div className="admin-auth-card">
            <div className="modal-icon"><ShieldCheck size={20} /></div>
            <div className="eyebrow"><span className="eyebrow-line" /> Administrator</div>
            <h1>Admin <span className="serif-accent">sign in.</span></h1>
            <p className="modal-description">Use your administrator account to open the donation inventory.</p>
            <form className="form-stack" onSubmit={submitLogin}>
              <label className="field"><span>Email</span><input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" /></label>
              <label className="field"><span>Password</span><input required type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></label>
              {error && (
                <div className="form-toast form-toast-error" role="alert">
                  <CircleAlert size={15} />
                  <span>{error}</span>
                  <button type="button" aria-label="Dismiss" onClick={() => setError('')}><X size={14} /></button>
                </div>
              )}
              <button className="btn btn-primary modal-submit" disabled={loading}>
                {loading ? 'Signing in…' : 'Sign in as administrator'} <ArrowRight size={16} />
              </button>
            </form>
          </div>
        </main>
      ) : (
        <main className="section dashboard-section admin-dashboard">
          <div className="dashboard-head">
            <div>
              <div className="eyebrow"><span className="eyebrow-line" /> Administrator</div>
              <h2>Donation <span className="serif-accent">inventory.</span></h2>
              <p>Assign each item to an NGO. That NGO gets an alert and must accept before pickup.</p>
            </div>
            <button className="btn btn-primary" onClick={() => void loadAdminData()}><PackageCheck size={16} /> Refresh inventory</button>
          </div>

          <div className="dash-summary">
            <div className="dash-role"><span className="role-icon"><ShieldCheck size={18} /></span><span><small>Signed in as</small><strong>{user.firstName} {user.lastName}</strong></span></div>
            <div className="dash-stat"><strong>{summary?.total ?? inventory.length}</strong><span>total donations</span></div>
            <div className="dash-stat"><strong>{(summary?.created ?? 0) + (summary?.awaitingAccept ?? 0)}</strong><span>needs action</span></div>
            <div className="dash-stat"><strong>{summary?.inProgress ?? 0}</strong><span>with NGOs</span></div>
            <div className="dash-stat"><strong>{summary?.completed ?? 0}</strong><span>completed</span></div>
          </div>

          <div className="review-queue">
            <div className="donation-list-head"><h3>NGO verification queue</h3><span>{pendingNgos.length} awaiting review</span></div>
            {pendingNgos.length ? pendingNgos.map((ngo) => (
              <div className="review-row" key={ngo.id}>
                <span><strong>{ngo.ngoName}</strong><small>{ngo.registrationNo} · {ngo.city.name}, {ngo.state.name}</small></span>
                <a href={`mailto:${ngo.contactEmail}`}>{ngo.contactEmail}</a>
                <span className="review-actions">
                  <button onClick={() => void reviewNgo(ngo.id, 'REJECTED')}>Decline</button>
                  <button onClick={() => void reviewNgo(ngo.id, 'APPROVED')}>Verify NGO</button>
                </span>
              </div>
            )) : <div className="review-empty">No NGO applications need review.</div>}
          </div>

          <div className="review-queue">
            <div className="donation-list-head"><h3>NGO item requests</h3><span>{ngoRequests.filter((item) => item.status === 'OPEN').length} open</span></div>
            {ngoRequests.length ? ngoRequests.map((request) => (
              <div className="review-row" key={request.id}>
                <span>
                  <strong>{request.ngo.ngoName}</strong>
                  <small>
                    needs {request.donationType.replaceAll('_', ' ').toLowerCase()}
                    {request.quantity ? ` · ${request.quantity} ${(request.unit ?? '').toLowerCase()}` : ''}
                    {' · '}{request.urgency.toLowerCase()} urgency
                    {request.notes ? ` · ${request.notes}` : ''}
                  </small>
                  <small>{request.ngo.city.name}, {request.ngo.state.name} · {request.ngo.contactEmail}</small>
                </span>
                <span className={`status-pill status-${request.status.toLowerCase()}`}>{request.status}</span>
                <span className="review-actions">
                  {request.status === 'OPEN' ? (
                    request.matchingCount > 0 ? (
                      <>
                        <select
                          aria-label="Matching donation"
                          value={requestAssignChoices[request.id] ?? request.matchingDonations[0]?.id ?? ''}
                          onChange={(e) => setRequestAssignChoices({ ...requestAssignChoices, [request.id]: e.target.value })}
                        >
                          {request.matchingDonations.map((donation) => (
                            <option value={donation.id} key={donation.id}>
                              {donation.donationId} · {donation.quantity} {donation.unit.toLowerCase()} · {donation.donorName}
                            </option>
                          ))}
                        </select>
                        <button
                          disabled={assigningId === (requestAssignChoices[request.id] ?? request.matchingDonations[0]?.id)}
                          onClick={() => void assignFromRequest(request)}
                        >
                          Assign match
                        </button>
                      </>
                    ) : (
                      <small>No matching CREATED donation yet</small>
                    )
                  ) : (
                    <small>{request.assignedDonation ? `Linked ${request.assignedDonation.donationId}` : 'Assigned'}</small>
                  )}
                </span>
              </div>
            )) : <div className="review-empty">No NGO item requests yet.</div>}
          </div>

          <div className="donation-list-head">
            <h3>Full inventory</h3>
            <div className="inventory-tools">
              <label className="inventory-search">
                <Search size={15} />
                <input value={inventoryQuery} onChange={(e) => setInventoryQuery(e.target.value)} placeholder="Search donor, item, city, status…" aria-label="Search inventory" />
              </label>
              <span>{filteredInventory.length} shown</span>
            </div>
          </div>

          <div className="inventory-table-wrap">
            <table className="inventory-table">
              <thead>
                <tr>
                  <th>Donor</th>
                  <th>What / how much</th>
                  <th>Place</th>
                  <th>NGO / volunteer</th>
                  <th>Assign NGO</th>
                  <th>Status</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {filteredInventory.length ? filteredInventory.map((item) => {
                  const canAssign = item.status === 'CREATED' || item.status === 'UNDER_REVIEW';
                  return (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.donorName}</strong>
                      <small>{item.donorEmail}</small>
                      <small>{item.donorPhone}</small>
                    </td>
                    <td>
                      <strong>{item.donationType.replaceAll('_', ' ').toLowerCase()}</strong>
                      <small>{item.quantity} {item.unit.toLowerCase()} · {item.donationId}</small>
                      {item.description ? <small>{item.description}</small> : null}
                    </td>
                    <td>
                      <strong>{item.city}, {item.state}</strong>
                      <small>{item.address}</small>
                      <small>PIN {item.pinCode}</small>
                    </td>
                    <td>
                      <strong>{item.ngoName ?? 'Unassigned'}</strong>
                      <small>
                        {item.awaitingNgoAccept
                          ? 'Waiting for NGO to accept'
                          : item.volunteerName
                            ? `Volunteer: ${item.volunteerName}`
                            : 'No volunteer yet'}
                      </small>
                    </td>
                    <td>
                      {canAssign ? (
                        <span className="assign-action">
                          <select
                            aria-label={`Assign NGO for ${item.donationId}`}
                            value={assignChoices[item.id] ?? item.ngoId ?? ''}
                            onChange={(event) => setAssignChoices({ ...assignChoices, [item.id]: event.target.value })}
                          >
                            <option value="">Choose NGO</option>
                            {approvedNgos.map((ngo) => (
                              <option value={ngo.id} key={ngo.id}>{ngo.ngoName} · {ngo.city.name}</option>
                            ))}
                          </select>
                          <button
                            className="row-action"
                            disabled={assigningId === item.id}
                            onClick={() => void assignDonation(item.id)}
                          >
                            {assigningId === item.id ? 'Assigning…' : item.ngoName ? 'Reassign' : 'Assign'}
                          </button>
                        </span>
                      ) : (
                        <small>{item.ngoName ?? '—'}</small>
                      )}
                    </td>
                    <td><span className={`status-pill status-${item.status.toLowerCase()}`}>{item.status.replaceAll('_', ' ')}</span></td>
                    <td><small>{new Date(item.createdAt).toLocaleString('en-IN')}</small></td>
                  </tr>
                  );
                }) : (
                  <tr>
                    <td colSpan={7}>
                      <div className="dashboard-empty"><PackageCheck size={23} /><span>No donations in inventory yet.</span></div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </main>
      )}

      {(notice || error) && (
        <div className="toast" role="status">
          <span>{error || notice}</span>
          <button aria-label="Dismiss" onClick={() => { setNotice(''); setError(''); }}><X size={15} /></button>
        </div>
      )}
    </div>
  );
}
