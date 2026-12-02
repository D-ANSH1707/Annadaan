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
  ngoName?: string | null; volunteerName?: string | null; createdAt: string;
};
type InventorySummary = { total: number; created: number; inProgress: number; completed: number };
type PendingNgo = {
  id: string; ngoName: string; registrationNo: string; contactEmail: string;
  city: { name: string }; state: { name: string };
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
  const [inventoryQuery, setInventoryQuery] = useState('');
  const [email, setEmail] = useState('admin@annadaan.com');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dark, setDark] = useState(false);

  const loadAdminData = useCallback(async () => {
    const [inventoryData, pendingData] = await Promise.all([
      apiRequest<{ inventory: InventoryItem[]; summary: InventorySummary }>('/admin/inventory'),
      apiRequest<{ ngos: PendingNgo[] }>('/admin/ngos/pending'),
    ]);
    setInventory(inventoryData.inventory);
    setSummary(inventoryData.summary);
    setPendingNgos(pendingData.ngos);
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
      const data = await apiRequest<{ ngos: PendingNgo[] }>('/admin/ngos/pending');
      setPendingNgos(data.ngos);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update NGO status.');
    }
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
            <p className="switch-auth">Demo: admin@annadaan.com / Admin</p>
          </div>
        </main>
      ) : (
        <main className="section dashboard-section admin-dashboard">
          <div className="dashboard-head">
            <div>
              <div className="eyebrow"><span className="eyebrow-line" /> Administrator</div>
              <h2>Donation <span className="serif-accent">inventory.</span></h2>
              <p>See who donated, what they shared, and where each item stands.</p>
            </div>
            <button className="btn btn-primary" onClick={() => void loadAdminData()}><PackageCheck size={16} /> Refresh inventory</button>
          </div>

          <div className="dash-summary">
            <div className="dash-role"><span className="role-icon"><ShieldCheck size={18} /></span><span><small>Signed in as</small><strong>{user.firstName} {user.lastName}</strong></span></div>
            <div className="dash-stat"><strong>{summary?.total ?? inventory.length}</strong><span>total donations</span></div>
            <div className="dash-stat"><strong>{summary?.inProgress ?? 0}</strong><span>in progress</span></div>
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
                  <th>Status</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {filteredInventory.length ? filteredInventory.map((item) => (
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
                      <small>{item.volunteerName ? `Volunteer: ${item.volunteerName}` : 'No volunteer yet'}</small>
                    </td>
                    <td><span className={`status-pill status-${item.status.toLowerCase()}`}>{item.status.replaceAll('_', ' ')}</span></td>
                    <td><small>{new Date(item.createdAt).toLocaleString('en-IN')}</small></td>
                  </tr>
                )) : (
                  <tr>
                    <td colSpan={6}>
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
