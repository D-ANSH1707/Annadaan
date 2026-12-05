'use client';

import {
  ArrowDownRight, ArrowRight, ArrowUpRight, BookOpen, Check, ChevronDown, CircleAlert, CircleHelp,
  Clock3, Heart, Leaf, LogIn, MapPin, Menu, PackageCheck, Plus, Search, ShieldCheck,
  Shirt, Sparkles, Sun, Users, Utensils, X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { apiRequest, readToken } from '../lib/api';
const categories = [
  { label: 'Fresh food', key: 'COOKED_FOOD', icon: Utensils, color: 'mint', types: ['COOKED_FOOD', 'PACKED_FOOD', 'FRUITS', 'VEGETABLES', 'MILK_PRODUCTS', 'BAKERY'] },
  { label: 'Grains & staples', key: 'DRY_RATION', icon: Leaf, color: 'gold', types: ['DRY_RATION', 'RICE', 'WHEAT', 'DAL', 'SUGAR', 'SALT', 'OIL', 'FLOUR', 'WATER_BOTTLES'] },
  { label: 'Clothing', key: 'CLOTHES', icon: Shirt, color: 'peach', types: ['CLOTHES', 'BLANKETS'] },
  { label: 'Books & learning', key: 'BOOKS', icon: BookOpen, color: 'lilac', types: ['BOOKS', 'SCHOOL_SUPPLIES', 'TOYS'] },
];
const unitLabel: Record<string, string> = {
  KG: 'kg', GRAM: 'g', LITER: 'L', NUMBER: 'items', BOX: 'boxes', PACKAGE: 'packs', OTHER: 'units',
};
const donationTypes = [
  ['COOKED_FOOD', 'Cooked food'], ['PACKED_FOOD', 'Packed food'], ['FRUITS', 'Fresh fruits'],
  ['VEGETABLES', 'Vegetables'], ['MILK_PRODUCTS', 'Milk products'], ['BAKERY', 'Bakery'],
  ['DRY_RATION', 'Dry ration'], ['WATER_BOTTLES', 'Water bottles'], ['RICE', 'Rice'],
  ['WHEAT', 'Wheat'], ['DAL', 'Dal'], ['SUGAR', 'Sugar'], ['SALT', 'Salt'],
  ['OIL', 'Oil'], ['FLOUR', 'Flour'], ['CLOTHES', 'Clothes'], ['BLANKETS', 'Blankets'],
  ['BOOKS', 'Books'], ['MEDICINES', 'Medicines'], ['SCHOOL_SUPPLIES', 'School supplies'],
  ['TOYS', 'Toys'], ['UTENSILS', 'Utensils'], ['OTHER', 'Other'],
];
type User = { id: string; firstName: string; lastName: string; email: string; phone: string; role: string; donorProfile?: { id: string; address: string; stateId: string; districtId: string; cityId: string; pinCode: string; latitude?: number | null; longitude?: number | null } | null };
type Location = { id: string; name: string };
type Donation = { id: string; donationId: string; donationType: string; quantity: number; unit: string; status: string; createdAt: string; description?: string; claim?: { ngo?: { ngoName: string } } };
type Ngo = { id: string; ngoName: string; website?: string | null; contactEmail: string; contactPhone: string; address: string; pinCode: string; rating: number; totalDonationsAccepted: number; city: { name: string }; district: { name: string }; state: { name: string } };
type Volunteer = { id: string; pickupsCompleted: number; user: { firstName: string; lastName: string; phone: string } };
type InventoryRow = { donationType: string; unit: string; quantity: number; listings: number };
type Impact = {
  totalDonations: number; completed: number; foodSavedKg: number; mealsServed: number; volunteers: number; ngos: number;
  availableListings?: number; availableInventory?: InventoryRow[];
};
type AppNotification = { id: string; title: string; message: string; isRead: boolean; createdAt: string; type: string };
type NgoItemRequest = {
  id: string; donationType: string; quantity?: number | null; unit?: string | null; notes?: string | null;
  urgency: string; status: string; createdAt: string;
  assignedDonation?: { donationId: string; status: string; quantity: number; unit: string } | null;
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  return apiRequest<T>(path, init);
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>;
}

function FormErrorToast({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return (
    <div className="form-toast form-toast-error" role="alert">
      <CircleAlert size={15} />
      <span>{message}</span>
      <button type="button" aria-label="Dismiss" onClick={onDismiss}><X size={14} /></button>
    </div>
  );
}

export default function Home() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [impact, setImpact] = useState<Impact | null>(null);
  const [ngos, setNgos] = useState<Ngo[]>([]);
  const [donations, setDonations] = useState<Donation[]>([]);
  const [volunteers, setVolunteers] = useState<Volunteer[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [ngoRequests, setNgoRequests] = useState<NgoItemRequest[]>([]);
  const [requestType, setRequestType] = useState('COOKED_FOOD');
  const [requestQty, setRequestQty] = useState('');
  const [requestUnit, setRequestUnit] = useState('KG');
  const [requestNotes, setRequestNotes] = useState('');
  const [requestUrgency, setRequestUrgency] = useState('NORMAL');
  const [volunteerChoices, setVolunteerChoices] = useState<Record<string, string>>({});
  const [states, setStates] = useState<Location[]>([]);
  const [districts, setDistricts] = useState<Location[]>([]);
  const [cities, setCities] = useState<Location[]>([]);
  const [stateId, setStateId] = useState('');
  const [districtId, setDistrictId] = useState('');
  const [cityId, setCityId] = useState('');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [showAllNgos, setShowAllNgos] = useState(false);
  const [panel, setPanel] = useState<'login' | 'register' | 'donate' | 'profile' | null>(null);
  const [registerRole, setRegisterRole] = useState<'DONOR' | 'NGO' | 'VOLUNTEER'>('DONOR');
  const [loginRole, setLoginRole] = useState<'DONOR' | 'NGO' | 'VOLUNTEER' | 'ADMIN'>('DONOR');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [dark, setDark] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const loadImpact = useCallback(async () => {
    try { setImpact(await request<Impact>('/analytics')); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to load impact statistics.'); }
  }, []);
  const loadDirectory = useCallback(async (term = '') => {
    try {
      const data = await request<{ ngos: Ngo[] }>(`/ngos?q=${encodeURIComponent(term)}`);
      setNgos(data.ngos);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to load the NGO directory.'); }
  }, []);
  const loadDonations = useCallback(async () => {
    try {
      const data = await request<{ donations: Donation[] }>('/donations');
      setDonations(data.donations);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to load donations.'); }
  }, []);
  const loadVolunteers = useCallback(async () => {
    try {
      const data = await request<{ volunteers: Volunteer[] }>('/volunteers');
      setVolunteers(data.volunteers);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to load volunteers.'); }
  }, []);
  const loadNotifications = useCallback(async () => {
    try {
      const data = await request<{ notifications: AppNotification[] }>('/notifications');
      setNotifications(data.notifications);
    } catch { setNotifications([]); }
  }, []);
  const loadNgoRequests = useCallback(async () => {
    try {
      const data = await request<{ requests: NgoItemRequest[] }>('/ngo/requests');
      setNgoRequests(data.requests);
    } catch { setNgoRequests([]); }
  }, []);
  useEffect(() => {
    try { setDark(localStorage.getItem('annadaan-theme') === 'dark'); } catch { setDark(false); }
    void loadImpact();
    void loadDirectory();
    void request<{ states: Location[] }>('/locations/states')
      .then((data) => setStates(data.states))
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'Unable to load locations.'));
    if (readToken()) {
      void request<{ user: User }>('/auth/me').then(({ user: current }) => {
        if (current.role === 'ADMIN' || current.role === 'SUPER_ADMIN') {
          router.replace('/admin');
          return;
        }
        setUser(current);
        if (current.donorProfile) {
          setStateId(current.donorProfile.stateId);
          setDistrictId(current.donorProfile.districtId);
          setCityId(current.donorProfile.cityId);
        }
        void loadDonations();
        if (current.role === 'NGO') {
          void loadVolunteers();
          void loadNotifications();
          void loadNgoRequests();
        }
      }).catch((reason) => {
        localStorage.removeItem('annadaan-token');
        setError(reason instanceof Error ? reason.message : 'Your session has expired. Please sign in again.');
      });
    }
  }, [loadDirectory, loadDonations, loadImpact, loadNgoRequests, loadNotifications, loadVolunteers, router]);

  useEffect(() => {
    if (!stateId) { setDistricts([]); setCities([]); return; }
    void request<{ districts: Location[] }>(`/locations/states/${stateId}/districts`)
      .then(({ districts: next }) => setDistricts(next)).catch(() => setDistricts([]));
  }, [stateId]);
  useEffect(() => {
    if (!districtId) { setCities([]); return; }
    void request<{ cities: Location[] }>(`/locations/districts/${districtId}/cities`)
      .then(({ cities: next }) => setCities(next)).catch(() => setCities([]));
  }, [districtId]);

  const filteredNgos = useMemo(() => ngos.filter((ngo) =>
    `${ngo.ngoName} ${ngo.city.name} ${ngo.district.name} ${ngo.state.name}`.toLowerCase().includes(query.toLowerCase())), [ngos, query]);

  const categoryInventory = useMemo(() => {
    const rows = impact?.availableInventory ?? [];
    return Object.fromEntries(categories.map((category) => {
      const matches = rows.filter((row) => category.types.includes(row.donationType));
      const listings = matches.reduce((sum, row) => sum + row.listings, 0);
      const primary = [...matches].sort((a, b) => b.quantity - a.quantity)[0];
      return [category.key, {
        listings,
        quantity: primary?.quantity ?? 0,
        unit: primary ? (unitLabel[primary.unit] ?? primary.unit.toLowerCase()) : 'items',
      }];
    }));
  }, [impact]);

  const unreadNotifications = useMemo(
    () => notifications.filter((item) => !item.isRead).slice(0, 5),
    [notifications],
  );
  const isNgo = user?.role === 'NGO';
  const assignedPickups = useMemo(
    () => donations.filter((item) => item.status === 'UNDER_REVIEW'),
    [donations],
  );
  const activeClaims = useMemo(
    () => donations.filter((item) => !['CREATED', 'UNDER_REVIEW', 'COMPLETED', 'CANCELLED', 'EXPIRED'].includes(item.status)),
    [donations],
  );
  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(''); setLoading(true);
    const form = new FormData(event.currentTarget);
    const payload: Record<string, string> = Object.fromEntries(
      [...form.entries()].map(([key, value]) => [key, String(value)]),
    );
    if (panel === 'register' && (registerRole === 'NGO' || registerRole === 'VOLUNTEER')) {
      payload.stateId = stateId;
      payload.districtId = districtId;
      payload.cityId = cityId;
      payload.role = registerRole;
    }
    if (panel === 'register' && registerRole === 'NGO' && payload.panNumber) {
      payload.panNumber = payload.panNumber.trim().toUpperCase();
    }
    try {
      const path = panel === 'register' ? '/auth/register' : '/auth/login';
      const result = await request<{ token?: string; user: User }>(path, { method: 'POST', body: JSON.stringify(payload) });
      if (result.token) localStorage.setItem('annadaan-token', result.token);
      setUser(result.user);
      setNotice(panel === 'register' && result.user.role === 'NGO'
        ? 'NGO application submitted. An admin can verify it from the inventory page.'
        : `Welcome${result.user.firstName ? `, ${result.user.firstName}` : ''}!`);
      setPanel(null);
      if (result.user.role === 'ADMIN' || result.user.role === 'SUPER_ADMIN') {
        router.push('/admin');
        return;
      }
      if (result.user.role === 'NGO') {
        void loadVolunteers();
        void loadNotifications();
        void loadNgoRequests();
      }
      if (result.user.role === 'DONOR') {
        const current = await request<{ user: User }>('/auth/me');
        setUser(current.user);
        if (current.user.donorProfile) {
          setStateId(current.user.donorProfile.stateId);
          setDistrictId(current.user.donorProfile.districtId);
          setCityId(current.user.donorProfile.cityId);
        }
      }
      await loadDonations();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to sign in.'); }
    finally { setLoading(false); }
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setLoading(true);
    const form = new FormData(event.currentTarget);
    const payload = Object.fromEntries(form.entries());
    try {
      await request('/auth/profile', { method: 'PUT', body: JSON.stringify({
        ...payload, latitude: payload.latitude ? Number(payload.latitude) : undefined,
        longitude: payload.longitude ? Number(payload.longitude) : undefined,
      }) });
      const current = await request<{ user: User }>('/auth/me');
      setUser(current.user);
      if (current.user.donorProfile) {
        setStateId(current.user.donorProfile.stateId);
        setDistrictId(current.user.donorProfile.districtId);
        setCityId(current.user.donorProfile.cityId);
      }
      setPanel(null); setNotice('Your pickup profile is ready. Make your first donation.');
      await loadDonations();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save your profile.'); }
    finally { setLoading(false); }
  }

  async function createDonation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setLoading(true);
    const form = new FormData(event.currentTarget);
    const payload = Object.fromEntries(form.entries());
    const imageUrls = String(payload.imageUrls ?? '').split(',').map((url) => url.trim()).filter(Boolean);
    try {
      const hasDonorProfile = user?.role === 'DONOR' && Boolean(user.donorProfile);
      const result = await request<{ matchedNgos: number; awaitingAdminAssignment?: boolean }>(hasDonorProfile ? '/donations' : '/donations/guest', {
        method: 'POST',
        body: JSON.stringify({
          ...payload, quantity: Number(payload.quantity),
          latitude: payload.latitude ? Number(payload.latitude) : undefined,
          longitude: payload.longitude ? Number(payload.longitude) : undefined,
          foodPrepTime: payload.foodPrepTime ? new Date(String(payload.foodPrepTime)).toISOString() : undefined,
          expiryTime: payload.expiryTime ? new Date(String(payload.expiryTime)).toISOString() : undefined,
          imageUrls,
        }),
      });
      setPanel(null);
      setNotice(result.awaitingAdminAssignment
        ? 'Donation listed in inventory. An admin will assign an NGO next.'
        : `Donation listed${result.matchedNgos ? ` and shared with ${result.matchedNgos} NGOs` : ''}.`);
      if (hasDonorProfile) await loadDonations();
      await loadImpact();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not create donation.'); }
    finally { setLoading(false); }
  }

  async function logOut() {
    localStorage.removeItem('annadaan-token');
    setUser(null);
    setDonations([]);
    setNotifications([]);
    setPanel(null);
    setNotice('You have signed out.');
  }

  async function markNotificationRead(id: string) {
    try {
      await request(`/notifications/${id}/read`, { method: 'PATCH' });
      setNotifications((current) => current.map((item) => (item.id === id ? { ...item, isRead: true } : item)));
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not update notification.'); }
  }

  async function submitNgoRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      await request('/ngo/requests', {
        method: 'POST',
        body: JSON.stringify({
          donationType: requestType,
          quantity: requestQty ? Number(requestQty) : undefined,
          unit: requestQty ? requestUnit : undefined,
          notes: requestNotes.trim() || undefined,
          urgency: requestUrgency,
        }),
      });
      setNotice('Request sent to admin. They can assign matching inventory to your NGO.');
      setRequestQty('');
      setRequestNotes('');
      setRequestUrgency('NORMAL');
      await loadNgoRequests();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not submit request.');
    } finally {
      setLoading(false);
    }
  }

  async function cancelNgoRequest(id: string) {
    setError('');
    try {
      await request(`/ngo/requests/${id}/cancel`, { method: 'POST' });
      setNotice('Request cancelled.');
      await loadNgoRequests();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not cancel request.');
    }
  }

  async function acceptDonation(id: string) {
    setError('');
    try {
      await request(`/donations/${id}/accept`, { method: 'POST' });
      setNotice('Assignment accepted. Choose a volunteer to arrange collection.');
      await loadDonations();
      await loadImpact();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not accept donation.'); }
  }

  async function assignVolunteer(id: string) {
    const volunteerId = volunteerChoices[id];
    if (!volunteerId) { setError('Choose a volunteer before assigning the pickup.'); return; }
    setError('');
    try {
      await request(`/donations/${id}/assign`, { method: 'POST', body: JSON.stringify({ volunteerId }) });
      setNotice('Pickup assigned. The volunteer can now update its progress.');
      await loadDonations();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not assign pickup.'); }
  }

  async function advanceDonation(id: string, status: 'PICKED_UP' | 'DELIVERED' | 'COMPLETED') {
    setError('');
    try {
      await request(`/donations/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
      setNotice(`Donation marked ${status.replaceAll('_', ' ').toLowerCase()}.`);
      await loadDonations();
      await loadImpact();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not update tracking.'); }
  }

  function setTheme(next: boolean) {
    setDark(next);
    localStorage.setItem('annadaan-theme', next ? 'dark' : 'light');
  }

  function startDonation() {
    setError('');
    setStateId(user?.donorProfile?.stateId ?? '');
    setDistrictId(user?.donorProfile?.districtId ?? '');
    setCityId(user?.donorProfile?.cityId ?? '');
    setPanel('donate');
  }

  return (
    <main className={dark ? 'app dark' : 'app'}>
      <div className="announcement"><Sparkles size={14} /> Every useful thing deserves a second life <span className="announcement-dot">·</span> <a href="#impact">See our impact <ArrowRight size={13} /></a></div>
      <header className="navbar">
        <a className="brand" href="#" aria-label="Annadaan India home"><span className="brand-mark"><Heart size={20} fill="currentColor" /></span><span>annadaan<span className="brand-india">india</span></span></a>
        <nav className={menuOpen ? 'nav-links nav-open' : 'nav-links'}>
          {isNgo ? (
            <><a href="#ops">Open pickups</a><a href="#dashboard">Operations</a><a href="#impact">Live inventory</a></>
          ) : (
            <><a href="#how">How it works</a><a href="#directory">NGO directory</a><a href="#impact">Our impact</a></>
          )}
        </nav>
        <div className="nav-actions">
          <button className="icon-btn theme-toggle" onClick={() => setTheme(!dark)} aria-label="Toggle dark mode"><Sun size={18} /></button>
          {user ? (
            <>
              <button className="user-chip" onClick={() => document.getElementById(isNgo ? 'ops' : 'dashboard')?.scrollIntoView({ behavior: 'smooth' })}>
                <span className="avatar">{user.firstName.slice(0, 1).toUpperCase()}</span>
                <span className="user-chip-meta">
                  <strong>{user.firstName}</strong>
                  <small>{user.role.replaceAll('_', ' ')}</small>
                </span>
                <ChevronDown size={14} />
              </button>
              <button className="text-btn" onClick={logOut}>Sign out</button>
            </>
          ) : (
            <><button className="text-btn" onClick={() => { setError(''); setPanel('login'); }}>Log in</button><button className="btn btn-primary nav-cta" onClick={() => { setError(''); setPanel('register'); }}>Join the movement <ArrowRight size={15} /></button></>
          )}
        </div>
        <button className="mobile-menu" onClick={() => setMenuOpen(!menuOpen)} aria-label="Toggle navigation">{menuOpen ? <X /> : <Menu />}</button>
      </header>

      <section className="hero">
        <div className="hero-copy">
          {isNgo ? (
            <>
              <div className="eyebrow"><span className="eyebrow-line" /> NGO operations desk</div>
              <h1>Pickups ready<br />for your <span className="serif-accent">team.</span></h1>
              <p className="hero-text">Claim open donations, assign volunteers, and move cooked food quickly before it expires. Alerts land here the moment something becomes available.</p>
              <div className="hero-actions">
                <a className="btn btn-primary btn-large" href="#ops">Review open pickups <ArrowRight size={17} /></a>
                <a className="link-arrow" href="#dashboard">Go to operations <ArrowDownRight size={16} /></a>
              </div>
              <div className="hero-proof"><div className="avatar-stack"><span>N</span><span>G</span><span>O</span><span>+</span></div><div><strong>{assignedPickups.length} assigned pickup{assignedPickups.length === 1 ? '' : 's'}</strong><span>{unreadNotifications.length} unread alert{unreadNotifications.length === 1 ? '' : 's'}</span></div><div className="proof-star">✳</div></div>
            </>
          ) : (
            <>
              <div className="eyebrow"><span className="eyebrow-line" /> A little more care. A lot less waste.</div>
              <h1>Good things<br />should <span className="serif-accent">go further.</span></h1>
              <p className="hero-text">Turn surplus food and everyday essentials into a reason to smile. We connect what you can give with communities who need it.</p>
              <div className="hero-actions"><button className="btn btn-primary btn-large" onClick={startDonation}>Give something good <ArrowRight size={17} /></button><a className="link-arrow" href="#how">See how it works <ArrowDownRight size={16} /></a></div>
              <div className="hero-proof"><div className="avatar-stack"><span>R</span><span>A</span><span>M</span><span>+</span></div><div><strong>Small acts, shared widely.</strong><span>Join a growing community of givers.</span></div><div className="proof-star">✳</div></div>
            </>
          )}
        </div>
        <div className="hero-art">
          <div className="sun-disc" />
          <div className="hero-image"><div className="image-grain" /><div className="photo-caption"><span className="caption-dot" /> A table with room for everyone</div></div>
          <div className="floating-note note-top"><span className="note-icon"><PackageCheck size={17} /></span><span><b>Picked up, with care</b><small>By a nearby volunteer</small></span><Check className="note-check" size={17} /></div>
          <div className="floating-note note-bottom"><span className="note-icon note-heart"><Heart size={17} /></span><span><b>12 meals made possible</b><small>Your surplus can do this</small></span></div>
          <div className="art-sparkle sparkle-one">✳</div><div className="art-sparkle sparkle-two">✦</div>
        </div>
      </section>

      <section id="impact" className="impact-strip">
        <div className="impact-intro"><span className="impact-overline">Kindness, in motion</span><h2>It adds up.</h2><p>Every contribution makes a real difference, right where it matters.</p></div>
        <div className="impact-stat"><span className="stat-icon mint"><PackageCheck size={17} /></span><strong>{impact?.availableListings ?? impact?.totalDonations ?? '—'}</strong><span>active inventory</span><small><ArrowUpRight size={13} /> {impact?.totalDonations ?? 0} total donations</small></div>
        <div className="impact-stat"><span className="stat-icon gold"><Utensils size={17} /></span><strong>{impact ? impact.mealsServed.toLocaleString('en-IN') : '—'}</strong><span>meals made possible</span><small title="Estimate: 1 kg cooked / dry food ≈ 5 meals"><ArrowUpRight size={13} /> Est. 1 kg food ≈ 5 meals</small></div>
        <div className="impact-stat"><span className="stat-icon lilac"><Users size={17} /></span><strong>{impact?.ngos ?? '—'}</strong><span>verified NGO partners</span><small><ShieldCheck size={13} /> Helping locally</small></div>
      </section>

      {!isNgo && (
        <section className="section categories-section">
          <div className="section-heading"><div><div className="eyebrow"><span className="eyebrow-line" /> Make it matter</div><h2>What would you like<br />to <span className="serif-accent">pass along?</span></h2></div><p>Live available quantities from open donations. From a warm meal to a well-loved book, there’s more than one way to make someone’s day.</p></div>
          <div className="category-grid">{categories.map(({ label, key, icon: Icon, color }, index) => {
            const stock = categoryInventory[key] ?? { listings: 0, quantity: 0, unit: 'items' };
            return (
              <button className={`category-card category-${color}`} key={key} onClick={startDonation}>
                <span className="category-icon"><Icon size={22} strokeWidth={1.7} /></span>
                <span className="category-number">0{index + 1}</span>
                <h3>{label}</h3>
                <p className="category-stock">
                  <strong>{stock.quantity > 0 ? stock.quantity.toLocaleString('en-IN') : '0'}</strong>
                <span>{stock.unit} in inventory</span>
                <small>{stock.listings} active listing{stock.listings === 1 ? '' : 's'}</small>
                </p>
                <span className="category-link">Offer a donation <ArrowUpRight size={15} /></span>
              </button>
            );
          })}</div>
        </section>
      )}

      {!isNgo && (
        <section id="how" className="how-section">
          <div className="how-intro"><div className="eyebrow"><span className="eyebrow-line" /> Simple by design</div><h2>Goodness,<br /><span className="serif-accent">without the guesswork.</span></h2><p>We make it easy to give with confidence, and easy for trusted local organizations to get help where it’s needed.</p><a className="link-arrow" href="#directory">Meet our NGO partners <ArrowRight size={15} /></a></div>
          <div className="steps">
            <div className="step"><span className="step-count">01</span><div className="step-symbol"><Plus size={19} /></div><div><h3>List what you can share</h3><p>Tell us what it is, how much you have, and where it can be collected.</p></div></div>
            <div className="step"><span className="step-count">02</span><div className="step-symbol"><MapPin size={19} /></div><div><h3>We find a nearby match</h3><p>Verified organizations in your area can accept and arrange a pickup.</p></div></div>
            <div className="step"><span className="step-count">03</span><div className="step-symbol"><Heart size={19} /></div><div><h3>Follow the good along</h3><p>Track every handoff from pickup through delivery to the community.</p></div></div>
          </div>
        </section>
      )}

      {isNgo ? (
        <section id="ops" className="section ngo-ops-section">
          <div className="directory-heading">
            <div>
              <div className="eyebrow"><span className="eyebrow-line" /> Your desk</div>
              <h2>Assigned <span className="serif-accent">pickups.</span></h2>
              <p>Admin assigns inventory to your NGO first. Then you accept and arrange pickup.</p>
            </div>
            <button className="btn btn-primary" onClick={() => { void loadDonations(); void loadNotifications(); void loadNgoRequests(); void loadImpact(); }}>
              <PackageCheck size={16} /> Refresh board
            </button>
          </div>
          <div className="ngo-ops-card" style={{ marginBottom: 18 }}>
            <h3>Request items from admin</h3>
            <p className="ngo-ops-empty" style={{ border: 0, padding: '0 0 12px' }}>Tell admin what your NGO needs. They will assign matching donations from inventory.</p>
            <form className="form-stack" onSubmit={submitNgoRequest}>
              <div className="form-row">
                <label className="field"><span>What do you need?</span>
                  <select value={requestType} onChange={(e) => setRequestType(e.target.value)}>
                    {donationTypes.map(([key, label]) => <option value={key} key={key}>{label}</option>)}
                  </select>
                </label>
                <label className="field"><span>Urgency</span>
                  <select value={requestUrgency} onChange={(e) => setRequestUrgency(e.target.value)}>
                    <option value="LOW">Low</option>
                    <option value="NORMAL">Normal</option>
                    <option value="HIGH">High</option>
                  </select>
                </label>
              </div>
              <div className="form-row">
                <label className="field"><span>Quantity (optional)</span>
                  <input type="number" min="0.01" step="any" value={requestQty} onChange={(e) => setRequestQty(e.target.value)} placeholder="e.g. 20" />
                </label>
                <label className="field"><span>Unit</span>
                  <select value={requestUnit} onChange={(e) => setRequestUnit(e.target.value)}>
                    <option value="KG">Kilograms</option>
                    <option value="NUMBER">Items</option>
                    <option value="LITER">Litres</option>
                    <option value="BOX">Boxes</option>
                    <option value="PACKAGE">Packages</option>
                  </select>
                </label>
              </div>
              <label className="field"><span>Notes for admin</span>
                <textarea rows={2} value={requestNotes} onChange={(e) => setRequestNotes(e.target.value)} placeholder="Who will benefit, preferred pickup window, etc." />
              </label>
              {error && isNgo && <FormErrorToast message={error} onDismiss={() => setError('')} />}
              <button className="btn btn-primary" disabled={loading}>{loading ? 'Sending…' : 'Send request to admin'} <ArrowRight size={16} /></button>
            </form>
            <div className="donation-list-head" style={{ marginTop: 18 }}><h3>Your requests</h3><span>{ngoRequests.length}</span></div>
            <div className="ngo-ops-list">
              {ngoRequests.length ? ngoRequests.slice(0, 6).map((item) => (
                <div className="ngo-ops-row" key={item.id}>
                  <span className="donation-item-name">
                    <strong>{item.donationType.replaceAll('_', ' ').toLowerCase()}</strong>
                    <small>
                      {item.quantity ? `${item.quantity} ${(item.unit ?? '').toLowerCase()} · ` : ''}
                      {item.urgency.toLowerCase()} · {new Date(item.createdAt).toLocaleDateString('en-IN')}
                      {item.assignedDonation ? ` · linked ${item.assignedDonation.donationId}` : ''}
                    </small>
                  </span>
                  <span className={`status-pill status-${item.status.toLowerCase()}`}>{item.status.replaceAll('_', ' ')}</span>
                  {item.status === 'OPEN' && <button className="row-action" onClick={() => void cancelNgoRequest(item.id)}>Cancel</button>}
                </div>
              )) : <div className="ngo-ops-empty">No requests yet.</div>}
            </div>
          </div>
          <div className="ngo-ops-grid">
            <div className="ngo-ops-card">
              <h3>Assigned to you · {assignedPickups.length}</h3>
              <div className="ngo-ops-list">
                {assignedPickups.length ? assignedPickups.map((item) => (
                  <div className="ngo-ops-row" key={item.id}>
                    <span className="donation-symbol">{item.donationType === 'COOKED_FOOD' ? <Utensils size={17} /> : <PackageCheck size={17} />}</span>
                    <span className="donation-item-name">
                      <strong>{item.donationType.replaceAll('_', ' ').toLowerCase()}</strong>
                      <small>{item.quantity} {item.unit.toLowerCase()} · {item.donationId}</small>
                    </span>
                    <span className={`status-pill status-${item.status.toLowerCase()}`}>{item.status.replaceAll('_', ' ')}</span>
                    <button className="row-action" onClick={() => void acceptDonation(item.id)}>Accept</button>
                  </div>
                )) : <div className="ngo-ops-empty">Nothing assigned yet. When an admin assigns a donation, it will show here for acceptance.</div>}
              </div>
            </div>
            <div className="ngo-ops-card">
              <h3>Assignment alerts · {unreadNotifications.length}</h3>
              <div className="ngo-ops-list">
                {unreadNotifications.length ? unreadNotifications.map((item) => (
                  <div className="ngo-ops-row" key={item.id}>
                    <span className="donation-symbol"><Utensils size={17} /></span>
                    <span className="donation-item-name"><strong>{item.title}</strong><small>{item.message}</small></span>
                    <button className="row-action" onClick={() => void markNotificationRead(item.id)}>Mark read</button>
                  </div>
                )) : <div className="ngo-ops-empty">You’re caught up. Admin assignments will notify you here.</div>}
              </div>
              <div className="donation-list-head" style={{ marginTop: 18 }}><h3>In progress</h3><span>{activeClaims.length}</span></div>
              <div className="ngo-ops-list">
                {activeClaims.length ? activeClaims.slice(0, 4).map((item) => (
                  <div className="ngo-ops-row" key={item.id}>
                    <span className="donation-item-name"><strong>{item.donationType.replaceAll('_', ' ').toLowerCase()}</strong><small>{item.donationId}</small></span>
                    <span className={`status-pill status-${item.status.toLowerCase()}`}>{item.status.replaceAll('_', ' ')}</span>
                  </div>
                )) : <div className="ngo-ops-empty">Accepted pickups will show here.</div>}
              </div>
            </div>
          </div>
        </section>
      ) : (
        <section id="directory" className="section directory-section">
          <div className="directory-heading"><div><div className="eyebrow"><span className="eyebrow-line" /> Good people, close by</div><h2>Meet the <span className="serif-accent">doers.</span></h2><p>Local organizations working with care, every single day.</p></div><div className="directory-search"><Search size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && loadDirectory(search)} placeholder="Search by name or place" /><button onClick={() => { setQuery(search); void loadDirectory(search); }}>Search</button></div></div>
          <div className="ngo-grid">{(showAllNgos ? filteredNgos : filteredNgos.slice(0, 3)).map((ngo) => <article className="ngo-card" key={ngo.id}><div className="ngo-card-top"><div className="ngo-monogram">{ngo.ngoName.slice(0, 1)}</div><span className="verified"><ShieldCheck size={13} /> Verified</span></div><h3>{ngo.ngoName}</h3><div className="ngo-place"><MapPin size={14} /> {ngo.city.name}, {ngo.state.name}</div>        <div className="ngo-footer"><span>★ {ngo.rating.toFixed(1)} <span className="muted">· {ngo.totalDonationsAccepted} donations</span></span><span className="ngo-actions"><a href={`mailto:${ngo.contactEmail}`} aria-label={`Email ${ngo.ngoName}`}><ArrowUpRight size={17} /></a><a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${ngo.address}, ${ngo.city.name}, ${ngo.state.name} ${ngo.pinCode}`)}`} target="_blank" rel="noreferrer" aria-label={`Map ${ngo.ngoName}`}><MapPin size={15} /></a></span></div></article>)}
            {filteredNgos.length === 0 && <div className="empty-directory"><div className="empty-icon"><Users size={22} /></div><h3>Your community is growing.</h3><p>We’re welcoming trusted organizations. Check back soon or help us spread the word.</p></div>}
          </div>
          {filteredNgos.length > 3 && (
            <button
              className="directory-more"
              onClick={() => {
                const next = !showAllNgos;
                setShowAllNgos(next);
                if (next) {
                  setQuery(search);
                  void loadDirectory(search);
                }
              }}
            >
              {showAllNgos ? 'Show fewer NGO partners' : 'Explore all NGO partners'} <ArrowRight size={15} />
            </button>
          )}
        </section>
      )}

      {user && <section id="dashboard" className="section dashboard-section">
        <div className="dashboard-head"><div><div className="eyebrow"><span className="eyebrow-line" /> {isNgo ? 'Operations' : 'Your giving space'}</div><h2>Hello, <span className="serif-accent">{user.firstName}.</span></h2><p>{isNgo ? 'Track accepted donations, assign volunteers, and close the loop.' : 'Every contribution you make has a story. Keep following it.'}</p></div>{user.role === 'DONOR' && <button className="btn btn-primary" onClick={startDonation}><Plus size={16} /> New donation</button>}</div>
        <div className="dash-summary"><div className="dash-role"><span className="role-icon"><Heart size={18} /></span><span><small>Signed in as</small><strong>{user.role.replace('_', ' ')}</strong></span></div><div className="dash-stat"><strong>{donations.length}</strong><span>{isNgo ? 'assigned donations' : 'your donations'}</span></div><div className="dash-stat"><strong>{donations.filter((item) => item.status === 'COMPLETED').length}</strong><span>completed</span></div><div className="dash-stat"><strong>{isNgo ? assignedPickups.length : (impact?.foodSavedKg ?? 0)}</strong><span>{isNgo ? 'awaiting accept' : 'food rescued kg'}</span></div></div>
        <div className="donation-list-head"><h3>Recent activity</h3><span>{donations.length} total</span></div>
        <div className="donation-list">{donations.length ? donations.slice(0, 5).map((item) => <div className="donation-row" key={item.id}><span className="donation-symbol"><PackageCheck size={17} /></span><span className="donation-item-name"><strong>{item.donationType.replaceAll('_', ' ').toLowerCase()}</strong><small>{new Date(item.createdAt).toLocaleDateString('en-IN')} · {item.donationId}</small></span><span className="donation-quantity">{item.quantity} {item.unit.toLowerCase()}</span><span className={`status-pill status-${item.status.toLowerCase()}`}>{item.status.replaceAll('_', ' ')}</span>
          {user.role === 'NGO' && item.status === 'UNDER_REVIEW' && <button className="row-action" onClick={() => void acceptDonation(item.id)}>Accept</button>}
          {user.role === 'NGO' && item.status === 'ACCEPTED' && <span className="assign-action"><select aria-label="Assign volunteer" value={volunteerChoices[item.id] ?? ''} onChange={(event) => setVolunteerChoices({ ...volunteerChoices, [item.id]: event.target.value })}><option value="">Volunteer</option>{volunteers.map((volunteer) => <option value={volunteer.id} key={volunteer.id}>{volunteer.user.firstName} {volunteer.user.lastName}</option>)}</select><button className="row-action" onClick={() => void assignVolunteer(item.id)}>Assign</button></span>}
          {user.role === 'VOLUNTEER' && item.status === 'VOLUNTEER_ASSIGNED' && <button className="row-action" onClick={() => void advanceDonation(item.id, 'PICKED_UP')}>Mark picked up</button>}
          {user.role === 'VOLUNTEER' && item.status === 'PICKED_UP' && <button className="row-action" onClick={() => void advanceDonation(item.id, 'DELIVERED')}>Mark delivered</button>}
          {user.role === 'NGO' && item.status === 'DELIVERED' && <button className="row-action" onClick={() => void advanceDonation(item.id, 'COMPLETED')}>Complete</button>}
          <Clock3 size={15} className="row-clock" /></div>) : <div className="dashboard-empty"><PackageCheck size={23} /><span>Your next good thing starts here.</span>{user.role === 'DONOR' && <button onClick={startDonation}>Create a donation <ArrowRight size={14} /></button>}</div>}</div>
      </section>}

      <section className="closing-cta"><div className="cta-flower">✳</div><div><div className="eyebrow"><span className="eyebrow-line" /> {isNgo ? 'Keep food moving' : 'The good you can do'}</div><h2>{isNgo ? <>Claim what you can<br /><span className="serif-accent">deliver today.</span></> : <>It doesn’t have to be<br /><span className="serif-accent">a big thing.</span></>}</h2><p>{isNgo ? 'Open pickups and cooked-food alerts are waiting on your operations board.' : 'Just the right thing, in the right hands.'}</p></div>{isNgo ? <a className="btn btn-light btn-large" href="#ops">Back to open pickups <ArrowRight size={17} /></a> : <button className="btn btn-light btn-large" onClick={startDonation}>Start with what you have <ArrowRight size={17} /></button>}</section>

      <footer className="footer"><a className="brand" href="#"><span className="brand-mark"><Heart size={18} fill="currentColor" /></span><span>annadaan<span className="brand-india">india</span></span></a><span>Made with care, for all of us.</span><div>{isNgo ? <><a href="#ops">Open pickups</a><a href="#dashboard">Operations</a></> : <><a href="#how">How it works</a><a href="#directory">Find an NGO</a></>}<Link href="/admin">Admin</Link><a href="mailto:hello@annadaan.in">Get in touch</a></div><small>© 2025 Annadaan India</small></footer>

      {(panel === 'login' || panel === 'register' || panel === 'profile' || panel === 'donate') && <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && panel !== 'profile' && setPanel(null)}>
        <section className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
          <button className="modal-close" onClick={() => panel !== 'profile' && setPanel(null)} aria-label="Close"><X size={19} /></button>
          {panel === 'login' || panel === 'register' ? <><div className="modal-icon"><Heart size={20} /></div><div className="eyebrow"><span className="eyebrow-line" /> Join the circle</div><h2 id="modal-title">{panel === 'login' ? 'Welcome back.' : 'Make room for good.'}</h2><p className="modal-description">{panel === 'login' ? 'Sign in to pick up where your kindness left off.' : 'Create your free donor account and start sharing.'}</p>
            <form className="form-stack" onSubmit={submitAuth}>
              {panel === 'login' && (
                <Field label="I’m signing in as">
                  <select
                    name="role"
                    value={loginRole}
                    onChange={(event) => {
                      const value = event.target.value;
                      if (value === 'DONOR' || value === 'NGO' || value === 'VOLUNTEER' || value === 'ADMIN') {
                        setLoginRole(value);
                      }
                    }}
                  >
                    <option value="DONOR">A donor</option>
                    <option value="NGO">An NGO</option>
                    <option value="VOLUNTEER">A volunteer</option>
                    <option value="ADMIN">An administrator</option>
                  </select>
                </Field>
              )}
              {panel === 'register' && <div className="form-row"><Field label="First name"><input required name="firstName" placeholder="Aarav" autoComplete="given-name" /></Field><Field label="Last name"><input required name="lastName" placeholder="Sharma" autoComplete="family-name" /></Field></div>}
              {panel === 'register' && <Field label="I’m joining as"><select name="role" value={registerRole} onChange={(event) => { const value = event.target.value; if (value === 'DONOR' || value === 'NGO' || value === 'VOLUNTEER') setRegisterRole(value); }}><option value="DONOR">A donor</option><option value="NGO">An NGO</option><option value="VOLUNTEER">A volunteer</option></select></Field>}
              {panel === 'register' && registerRole === 'NGO' && <><Field label="Organization name"><input required name="ngoName" placeholder="Community Kitchen Foundation" /></Field><div className="form-row"><Field label="Registration number"><input required name="registrationNo" placeholder="NGO registration ID" /></Field><Field label="PAN"><input required name="panNumber" placeholder="ABCDE1234F" /></Field></div><Field label="Contact person"><input required name="contactPerson" placeholder="Full name" /></Field><div className="form-row"><Field label="Contact email"><input required type="email" name="contactEmail" placeholder="team@example.org" /></Field><Field label="Contact phone"><input required name="contactPhone" placeholder="+91 98765 43210" /></Field></div></>}
              {panel === 'register' && registerRole === 'VOLUNTEER' && <Field label="Verified NGO you volunteer with"><select required name="ngoId" defaultValue=""><option value="" disabled>Choose an NGO</option>{ngos.map((ngo) => <option value={ngo.id} key={ngo.id}>{ngo.ngoName} · {ngo.city.name}</option>)}</select></Field>}
              <Field label="Email address"><input required type="email" name="email" placeholder="you@example.com" autoComplete="email" /></Field>
              {panel === 'register' && <Field label="Phone number"><input required name="phone" placeholder="+91 98765 43210" autoComplete="tel" /></Field>}
              <Field label="Password"><input required type="password" name="password" minLength={panel === 'register' ? 10 : 1} placeholder={panel === 'register' ? 'At least 10 characters' : 'Your password'} autoComplete={panel === 'register' ? 'new-password' : 'current-password'} /></Field>
              {panel === 'register' && registerRole !== 'DONOR' && <><Field label="Organization / volunteer address"><input required name="address" placeholder="House, street, landmark" /></Field><div className="form-row"><Field label="State / UT"><select required name="stateId" value={stateId} onChange={(event) => { setStateId(event.target.value); setDistrictId(''); setCityId(''); }}><option value="">Select state</option>{states.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field><Field label="PIN code"><input required name="pinCode" inputMode="numeric" pattern="[0-9]{6}" placeholder="400001" /></Field></div><div className="form-row"><Field label="District"><select required name="districtId" value={districtId} disabled={!stateId} onChange={(event) => { setDistrictId(event.target.value); setCityId(''); }}><option value="">Select district</option>{districts.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field><Field label="City"><select required name="cityId" value={cityId} disabled={!districtId} onChange={(event) => setCityId(event.target.value)}><option value="">Select city</option>{cities.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field></div></>}
              {error && <FormErrorToast message={error} onDismiss={() => setError('')} />}
              <button className="btn btn-primary modal-submit" disabled={loading}>{loading ? 'Please wait…' : panel === 'login' ? 'Sign in' : registerRole === 'NGO' ? 'Submit NGO application' : registerRole === 'VOLUNTEER' ? 'Join as a volunteer' : 'Create donor account'} <ArrowRight size={16} /></button>
            </form><p className="switch-auth">{panel === 'login' ? 'New to Annadaan?' : 'Already part of the circle?'} <button onClick={() => { setError(''); setPanel(panel === 'login' ? 'register' : 'login'); }}>{panel === 'login' ? 'Create an account' : 'Sign in'}</button></p>
          </> : panel === 'profile' ? <><div className="modal-icon"><MapPin size={20} /></div><div className="eyebrow"><span className="eyebrow-line" /> One last thing</div><h2 id="modal-title">Where can we<br /><span className="serif-accent">pick up the good?</span></h2><p className="modal-description">Your address helps nearby NGOs find and collect your donations.</p>
            <form className="form-stack" onSubmit={saveProfile}>
              <Field label="Pickup address"><input required name="address" placeholder="House, street, landmark" /></Field>
              <div className="form-row"><Field label="State / UT"><select required value={stateId} name="stateId" onChange={(event) => { setStateId(event.target.value); setDistrictId(''); setCityId(''); }}><option value="">Select state</option>{states.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field><Field label="PIN code"><input required name="pinCode" inputMode="numeric" pattern="[0-9]{6}" placeholder="400001" /></Field></div>
              <div className="form-row"><Field label="District"><select required value={districtId} name="districtId" disabled={!stateId} onChange={(event) => { setDistrictId(event.target.value); setCityId(''); }}><option value="">Select district</option>{districts.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field><Field label="City"><select required value={cityId} name="cityId" disabled={!districtId} onChange={(event) => setCityId(event.target.value)}><option value="">Select city</option>{cities.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field></div>
              <Field label="Map coordinates (optional)"><div className="form-row"><input name="latitude" type="number" step="any" min="-90" max="90" placeholder="Latitude" /><input name="longitude" type="number" step="any" min="-180" max="180" placeholder="Longitude" /></div></Field>
              {error && <FormErrorToast message={error} onDismiss={() => setError('')} />}
              <button className="btn btn-primary modal-submit" disabled={loading}>{loading ? 'Saving…' : 'Save pickup details'} <ArrowRight size={16} /></button>
            </form>
          </> : <><div className="modal-icon"><PackageCheck size={20} /></div><div className="eyebrow"><span className="eyebrow-line" /> Pass it forward</div><h2 id="modal-title">List a <span className="serif-accent">donation.</span></h2><p className="modal-description">No account needed. Share your contact details and we’ll connect your donation with verified organizations nearby.</p>
            <form className="form-stack" onSubmit={createDonation}>
              {!(user?.role === 'DONOR' && user.donorProfile) && <><Field label="Your name"><input required name="donorName" defaultValue={user ? `${user.firstName} ${user.lastName}`.trim() : ''} placeholder="Full name" autoComplete="name" /></Field><div className="form-row"><Field label="Email address"><input required type="email" name="donorEmail" defaultValue={user?.email ?? ''} placeholder="you@example.com" autoComplete="email" /></Field><Field label="Phone number"><input required name="donorPhone" defaultValue={user?.phone ?? ''} placeholder="+91 98765 43210" autoComplete="tel" /></Field></div></>}
              <div className="form-row"><Field label="What are you sharing?"><select required name="donationType" defaultValue=""><option value="" disabled>Choose an item</option>{donationTypes.map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></Field><Field label="Quantity"><input required name="quantity" type="number" min="0.01" step="any" placeholder="e.g. 10" /></Field></div>
              <div className="form-row"><Field label="Unit"><select name="unit"><option value="KG">Kilograms</option><option value="NUMBER">Items</option><option value="LITER">Litres</option><option value="BOX">Boxes</option><option value="PACKAGE">Packages</option><option value="GRAM">Grams</option><option value="OTHER">Other</option></select></Field><Field label="PIN code"><input required name="pinCode" defaultValue={user?.donorProfile?.pinCode ?? ''} inputMode="numeric" pattern="[0-9]{6}" placeholder="400001" /></Field></div>
              <input type="hidden" name="latitude" value={user?.donorProfile?.latitude ?? ''} /><input type="hidden" name="longitude" value={user?.donorProfile?.longitude ?? ''} />
              <Field label="Pickup address"><input required name="address" defaultValue={user?.donorProfile?.address ?? ''} placeholder="House, street, landmark" /></Field>
              <div className="form-row"><Field label="State / UT"><select required value={stateId} name="stateId" onChange={(event) => { setStateId(event.target.value); setDistrictId(''); setCityId(''); }}><option value="">Select state</option>{states.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field><Field label="District"><select required value={districtId} name="districtId" disabled={!stateId} onChange={(event) => { setDistrictId(event.target.value); setCityId(''); }}><option value="">Select district</option>{districts.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field></div>
              <Field label="City"><select required value={cityId} name="cityId" disabled={!districtId} onChange={(event) => setCityId(event.target.value)}><option value="">Select city</option>{cities.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field>
              <Field label="A little more about it"><textarea name="description" rows={3} placeholder="Condition, serving size, or anything else we should know." /></Field>
              <Field label="Image links (optional, comma separated)"><input name="imageUrls" placeholder="https://…" /></Field>
              <div className="form-row"><Field label="Prepared / collected at"><input name="foodPrepTime" type="datetime-local" /></Field><Field label="Use by / expiry"><input name="expiryTime" type="datetime-local" /></Field></div>
              {error && <FormErrorToast message={error} onDismiss={() => setError('')} />}
              <button className="btn btn-primary modal-submit" disabled={loading}>{loading ? 'Sharing…' : 'Share this donation'} <ArrowRight size={16} /></button>
            </form>
          </>}
        </section>
      </div>}
      {notice && !error && <div className="toast"><Check size={16} />{notice}<button onClick={() => setNotice('')} aria-label="Dismiss"><X size={15} /></button></div>}
      {error && !panel && <div className="toast toast-error"><CircleAlert size={16} />{error}<button onClick={() => setError('')} aria-label="Dismiss"><X size={15} /></button></div>}
      <button className="help-button" title="Need help? Email hello@annadaan.in" onClick={() => { window.location.href = 'mailto:hello@annadaan.in'; }}><CircleHelp size={19} /></button>
      <span className="sr-only"><LogIn />{loading ? 'Loading' : ''}</span>
    </main>
  );
}
