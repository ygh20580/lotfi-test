import { FormEvent, useEffect, useMemo, useState } from "react";
import { MapContainer, Marker, Popup, TileLayer, useMapEvents } from "react-leaflet";
import L from "leaflet";
import {
  ArrowDownRight, ArrowRight, ArrowUpRight, Award, Bell, Check, ChevronDown,
  ChevronRight, CircleHelp, Clock3, Compass, Earth, FilePlus2, Filter, Leaf,
  MapPin, Menu, Plus, Search, ShieldCheck, Sparkles, TreePine,
  TrendingUp, Trophy, Users, X, LoaderCircle, LogOut, LocateFixed, SlidersHorizontal,
} from "lucide-react";

type User = { id: number; name: string; email: string; role: "citizen" | "admin"; points: number };
type Report = {
  id: number; title: string; category: string; description: string; latitude: number;
  longitude: number; location: string; status: "received" | "in_progress" | "resolved";
  created_at: string; reporter?: string;
};
type EventRow = { id: number; status: Report["status"]; note: string; created_at: string; actor?: string };
type Page = "Overview" | "My reports" | "Explore map" | "Community";
type Modal = "login" | "register" | "report" | null;
const center: [number, number] = [48.8615, 2.3575];
const statusLabels: Record<Report["status"], string> = { received: "Received", in_progress: "In progress", resolved: "Resolved" };
const categoryColors: Record<string, string> = { Waste: "#e89b3d", Water: "#4d91a9", Air: "#9678bc", Wildlife: "#438c6b", Noise: "#d67257", Other: "#7c8f87" };
const pin = L.divIcon({
  className: "eco-pin",
  html: '<span class="pin-core"></span><span class="pin-pulse"></span>',
  iconSize: [30, 30], iconAnchor: [15, 15],
});

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...init, credentials: "include",
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? "Something went wrong. Please try again.");
  return body as T;
}
const dateLabel = (date: string) => new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(new Date(date.replace(" ", "T") + (date.includes("Z") ? "" : "Z")));
const initials = (name: string) => name.split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();

function MapClick({ onPick }: { onPick: (coords: [number, number]) => void }) {
  useMapEvents({ click(event) { onPick([event.latlng.lat, event.latlng.lng]); } });
  return null;
}

function EcoMap({ reports, onLocate, onPick, picked, compact = false }: {
  reports: Report[]; onLocate?: () => void; onPick?: (coords: [number, number]) => void;
  picked?: [number, number]; compact?: boolean;
}) {
  return <div className={`map-frame ${compact ? "map-compact" : ""}`}>
    <MapContainer center={center} zoom={compact ? 13 : 12} scrollWheelZoom={!compact} zoomControl={!compact}>
      <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      {reports.map(report => <Marker key={report.id} position={[report.latitude, report.longitude]} icon={pin}>
        <Popup><strong>{report.title}</strong><br />{report.location}<br /><span>{statusLabels[report.status]}</span></Popup>
      </Marker>)}
      {onPick && <Marker position={picked ?? center} icon={pin}><Popup>Selected report location</Popup></Marker>}
      {onPick && <MapClick onPick={onPick} />}
    </MapContainer>
    {onLocate && <button className="map-locate icon-button" onClick={onLocate} aria-label="Center map on Paris"><LocateFixed size={17} /></button>}
    {compact && <div className="map-legend"><span><i className="legend-dot dot-open" />Needs attention</span><span><i className="legend-dot dot-progress" />Being handled</span></div>}
  </div>;
}

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [reports, setReports] = useState<Report[]>([]);
  const [publicReports, setPublicReports] = useState<Report[]>([]);
  const [page, setPage] = useState<Page>("Overview");
  const [modal, setModal] = useState<Modal>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [toast, setToast] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All reports");
  const [selected, setSelected] = useState<Report | null>(null);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [leaderboard, setLeaderboard] = useState<{name: string; points: number}[]>([]);
  const [stats, setStats] = useState<any>(null);
  const [authBusy, setAuthBusy] = useState(false);

  useEffect(() => {
    Promise.all([
      api<{user: User}>("/auth/me").then(result => setUser(result.user)).catch(() => null),
      api<Report[]>("/reports/public").then(setPublicReports).catch(() => setError("Could not connect to the service. Start the API server and retry.")),
      api<{name:string;points:number}[]>("/leaderboard").then(setLeaderboard).catch(() => {}),
    ]).finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    if (!user) { setReports([]); setStats(null); return; }
    api<Report[]>("/reports").then(setReports).catch(err => setError(err.message));
    if (user.role === "admin") api("/analytics").then(setStats).catch(() => {});
  }, [user]);
  useEffect(() => { if (!toast) return; const timeout = window.setTimeout(() => setToast(""), 3200); return () => clearTimeout(timeout); }, [toast]);

  const isAdmin = user?.role === "admin";
  const shownReports = useMemo(() => {
    let output = page === "Explore map" || page === "Community" ? publicReports : reports;
    if (filter !== "All reports") output = output.filter(r => r.status === filter.toLowerCase().replace(" ", "_"));
    if (query.trim()) output = output.filter(r => `${r.title} ${r.location} ${r.category}`.toLowerCase().includes(query.toLowerCase()));
    return output;
  }, [reports, publicReports, page, filter, query]);

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setAuthBusy(true); setError("");
    const form = new FormData(event.currentTarget);
    const mode = modal === "register" ? "register" : "login";
    try {
      const result = await api<{user: User}>(`/auth/${mode}`, {
        method: "POST",
        body: JSON.stringify({ name: form.get("name"), email: form.get("email"), password: form.get("password") }),
      });
      setUser(result.user); setModal(null); setToast(`Welcome${mode === "register" ? " to EcoGuard" : " back"}, ${result.user.name.split(" ")[0]}.`);
    } catch (err) { setError(err instanceof Error ? err.message : "Sign-in failed."); }
    finally { setAuthBusy(false); }
  }
  async function logout() {
    await api("/auth/logout", { method: "POST" }).catch(() => {});
    setUser(null); setPage("Overview"); setToast("You’re safely signed out.");
  }
  async function submitReport(values: Omit<Report, "id" | "status" | "created_at">) {
    const created = await api<Report>("/reports", { method: "POST", body: JSON.stringify(values) });
    setReports(current => [created, ...current]); setPublicReports(current => [created, ...current]);
    setUser(current => current ? { ...current, points: current.points + 20 } : current);
    setModal(null); setToast("Report sent. You earned 20 community points.");
  }
  async function selectReport(report: Report) {
    setSelected(report); setEvents([]);
    try { setEvents(await api<EventRow[]>(`/reports/${report.id}/events`)); } catch (err) { setToast(err instanceof Error ? err.message : "Could not load updates."); }
  }
  async function updateStatus(id: number, status: Report["status"], note: string) {
    const updated = await api<Report>(`/reports/${id}/status`, { method: "PATCH", body: JSON.stringify({ status, note }) });
    setReports(current => current.map(report => report.id === id ? updated : report));
    setPublicReports(current => current.map(report => report.id === id ? updated : report));
    await selectReport(updated); setToast("Report status updated.");
  }

  const nav: {label: Page; icon: typeof Earth}[] = [
    { label: "Overview", icon: Earth }, { label: "My reports", icon: FilePlus2 },
    { label: "Explore map", icon: Compass }, { label: "Community", icon: Users },
  ];
  return <div className="app">
    <header className="topbar">
      <a className="brand" href="#" onClick={e => { e.preventDefault(); setPage("Overview"); }} aria-label="EcoGuard home">
        <span className="brand-mark"><Leaf size={19} strokeWidth={2.3} /></span>
        <span>eco<span className="brand-bold">guard</span></span>
      </a>
      <nav className={`main-nav ${menuOpen ? "nav-open" : ""}`} aria-label="Main navigation">
        {nav.map(({ label, icon: Icon }) => <button key={label} className={`nav-link ${page === label ? "nav-active" : ""}`} onClick={() => { setPage(label); setMenuOpen(false); }}>
          <Icon size={16} />{label}
        </button>)}
        {isAdmin && <button className={`nav-link ${page === "Overview" && isAdmin ? "admin-nav" : ""}`} onClick={() => { setPage("Overview"); setMenuOpen(false); }}>
          <ShieldCheck size={16} />Admin desk
        </button>}
      </nav>
      <div className="header-actions">
        {user ? <>
          <button className="icon-button notification-button" aria-label="Notifications" onClick={() => setToast("You’re all caught up.")}><Bell size={18}/><i /></button>
          <div className="user-menu">
            <span className="avatar">{initials(user.name)}</span>
            <span className="user-name">{user.name.split(" ")[0]}<small>{isAdmin ? "Coordinator" : `${user.points} points`}</small></span>
            <button className="icon-button user-chevron" onClick={logout} aria-label="Sign out"><LogOut size={16}/></button>
          </div>
        </> : <>
          <button className="text-button sign-in" onClick={() => { setError(""); setModal("login"); }}>Sign in</button>
          <button className="button button-dark header-cta" onClick={() => { setError(""); setModal("register"); }}>Join the community <ArrowRight size={15}/></button>
        </>}
      </div>
      <button className="mobile-menu icon-button" onClick={() => setMenuOpen(!menuOpen)} aria-label="Toggle navigation">{menuOpen ? <X/> : <Menu/>}</button>
    </header>

    <main>
      {loading ? <div className="loading-screen"><span className="brand-mark"><Leaf size={19}/></span><LoaderCircle className="spin" size={20}/>Getting EcoGuard ready</div> :
      page === "Overview" ? <Overview user={user} isAdmin={!!isAdmin} reports={user ? reports : publicReports} stats={stats} leaderboard={leaderboard}
        onReport={() => { if (user) setModal("report"); else setModal("login"); }} onOpen={selectReport} onNavigate={setPage} onAuth={setModal} error={error} /> :
      page === "My reports" ? <ReportsPage user={user} reports={shownReports} query={query} setQuery={setQuery} filter={filter} setFilter={setFilter} onReport={() => user ? setModal("report") : setModal("login")} onOpen={selectReport}/> :
      page === "Explore map" ? <MapPage reports={shownReports} query={query} setQuery={setQuery} onOpen={selectReport}/> :
      <CommunityPage leaderboard={leaderboard} reports={publicReports} onOpen={selectReport} />}
    </main>
    <footer className="footer"><a className="brand footer-brand" href="#" onClick={e => { e.preventDefault(); setPage("Overview"); }}><span className="brand-mark"><Leaf size={17}/></span><span>eco<span className="brand-bold">guard</span></span></a><p>Small reports. Lasting change.</p><button onClick={() => setToast("For emergencies, contact your local emergency services.")}><CircleHelp size={14}/>Need help?</button><span className="footer-copy">Built for people who care about where they live.</span></footer>
    {modal && <ModalShell onClose={() => { setModal(null); setError(""); }}>
      {modal === "login" || modal === "register" ? <AuthForm mode={modal} onToggle={() => { setError(""); setModal(modal === "login" ? "register" : "login"); }} onSubmit={submitAuth} busy={authBusy} error={error} /> :
        <ReportForm onClose={() => setModal(null)} onSubmit={submitReport} />}
    </ModalShell>}
    {selected && <ModalShell onClose={() => setSelected(null)}><ReportDetail report={selected} events={events} admin={!!isAdmin} onUpdate={updateStatus}/></ModalShell>}
    {toast && <div className="toast" role="status"><span><Check size={15}/></span>{toast}<button onClick={() => setToast("")} aria-label="Dismiss"><X size={15}/></button></div>}
  </div>;
}

function Overview({ user, isAdmin, reports, stats, leaderboard, onReport, onOpen, onNavigate, onAuth, error }: {
  user: User | null; isAdmin: boolean; reports: Report[]; stats: any; leaderboard: {name:string;points:number}[];
  onReport: () => void; onOpen: (r: Report) => void; onNavigate: (p:Page) => void; onAuth: (m:Modal) => void; error: string;
}) {
  const activeCount = reports.filter(r => r.status !== "resolved").length;
  const resolved = reports.filter(r => r.status === "resolved").length;
  return <>
    <section className="hero">
      <div className="hero-copy">
        <div className="eyebrow"><span className="live-dot"/>{isAdmin ? "COMMUNITY RESPONSE CENTER" : "YOUR NEIGHBORHOOD, IN GOOD HANDS"}</div>
        <h1>{user ? <>Good to see you,<br/><span>{user.name.split(" ")[0]}.</span></> : <>Care for your<br/><span>corner of Earth.</span></>}</h1>
        <p>{isAdmin ? "Every report is a chance to make a visible difference. Here’s what needs your attention today." : "Notice something that needs attention? A quick report can start a real change, right where you live."}</p>
        <div className="hero-actions">
          <button className="button button-dark button-large" onClick={onReport}>{user ? <><Plus size={17}/>Make a report</> : <>Join your community <ArrowRight size={16}/></>}</button>
          <button className="button button-outline button-large" onClick={() => onNavigate("Explore map")}><MapPin size={16}/>Explore the map</button>
        </div>
        <div className="hero-proof"><div className="avatar-stack"><span>AL</span><span>JM</span><span>SR</span><span>+</span></div><span><strong>People-powered.</strong> Progress you can see.</span></div>
      </div>
      <div className="hero-visual">
        <EcoMap reports={reports} compact onLocate={() => onNavigate("Explore map")}/>
        <div className="map-tag"><span className="map-tag-icon"><MapPin size={16}/></span><span><strong>Across your community</strong><small>Reports close to home</small></span><ArrowUpRight size={16}/></div>
        <div className="hero-float float-top"><span className="float-icon"><Leaf size={15}/></span><span><strong>{resolved + (stats?.totals?.resolved ?? 0)} issues cleared</strong><small>One action at a time</small></span></div>
      </div>
    </section>
    <section className="impact-strip" aria-label="Community impact">
      <div className="impact-label"><span className="impact-icon"><TrendingUp size={16}/></span><span>Community pulse<small>Better, together</small></span></div>
      <div className="impact-stat"><strong>{stats?.totals?.total ?? reports.length}</strong><span>reports shared</span></div>
      <div className="impact-stat"><strong>{stats?.totals?.resolved ?? resolved}</strong><span>issues resolved</span></div>
      <div className="impact-stat"><strong>{leaderboard.length ? "Active" : "Growing"}</strong><span>community impact</span></div>
      <button className="strip-link" onClick={() => onNavigate("Community")}>See our impact <ArrowRight size={15}/></button>
    </section>
    {error && <div className="inline-error"><CircleHelp size={16}/>{error}</div>}
    <section className="workspace">
      <div className="section-heading"><div><div className="eyebrow">ON THE GROUND</div><h2>{isAdmin ? "Needs a closer look" : "Your neighborhood, right now"}</h2></div>
        <button className="text-link" onClick={() => onNavigate("Explore map")}>Open community map <ArrowRight size={15}/></button>
      </div>
      <div className="overview-grid">
        <div className="map-card"><div className="card-topline"><span className="card-title"><span className="live-dot"/>Live report map</span><button className="icon-button" aria-label="Open map" onClick={() => onNavigate("Explore map")}><ArrowUpRight size={17}/></button></div>
          <EcoMap reports={reports} compact onLocate={() => onNavigate("Explore map")}/><div className="map-card-foot"><span><MapPin size={14}/>{reports.length} community reports</span><button onClick={() => onNavigate("Explore map")}>View map <ArrowRight size={14}/></button></div>
        </div>
        <div className="recent-card"><div className="card-topline"><span className="card-title">Recent activity</span><button className="text-link small-link" onClick={() => onNavigate(user ? "My reports" : "Explore map")}>View all <ChevronRight size={15}/></button></div>
          {reports.length === 0 ? <div className="empty-state"><span><Sparkles size={20}/></span><strong>A clearer view starts here.</strong><p>Be the first to flag something that matters in your area.</p><button className="text-link" onClick={onReport}>Make a report <ArrowRight size={14}/></button></div> :
            reports.slice(0, 4).map(report => <button className="activity-row" key={report.id} onClick={() => onOpen(report)}>
              <span className="category-icon" style={{ "--category": categoryColors[report.category] } as React.CSSProperties}><Leaf size={16}/></span>
              <span className="activity-copy"><strong>{report.title}</strong><small><MapPin size={12}/>{report.location}</small></span>
              <span className={`status-pill status-${report.status}`}>{statusLabels[report.status]}</span>
            </button>)}
          <button className="new-report-row" onClick={onReport}><span><Plus size={16}/></span>Notice something? Add a report <ArrowRight size={14}/></button>
        </div>
      </div>
    </section>
    <section className="bottom-grid">
      <div className="points-card"><span className="points-emblem"><Award size={22}/></span><div><span className="eyebrow">{user ? "YOUR COMMUNITY CONTRIBUTION" : "A BETTER PLACE STARTS WITH US"}</span>
        <h3>{user ? `${user.points} points, ${user.points >= 100 ? "and growing." : "and counting."}` : "Make the change you want to see."}</h3>
        <p>Each verified report earns 20 points. Every small action adds up to a healthier place to call home.</p>
        <button className="text-link" onClick={() => user ? onNavigate("Community") : onAuth("register")}>{user ? "Meet your community" : "Join EcoGuard"} <ArrowRight size={14}/></button></div></div>
      <div className="admin-summary"><div className="card-topline"><span className="card-title">{isAdmin ? "Response overview" : "How reporting works"}</span><span className="summary-mark"><TreePine size={16}/></span></div>
        {isAdmin ? <><div className="admin-mini-stats"><span><strong>{stats?.totals?.received ?? 0}</strong><small>New</small></span><span><strong>{stats?.totals?.in_progress ?? activeCount}</strong><small>In progress</small></span><span><strong>{stats?.totals?.resolved ?? resolved}</strong><small>Resolved</small></span><button onClick={() => onNavigate("My reports")}>Manage reports <ArrowRight size={14}/></button></div>
          <div className="category-breakdown"><span className="breakdown-label">Reports by concern</span>{(stats?.categories ?? []).slice(0,4).map((item:{category:string;count:number})=><span className="category-bar-row" key={item.category}><small>{item.category}</small><i><b style={{width:`${Math.max(8,item.count/Math.max(1,stats?.totals?.total??1)*100)}%`,background:categoryColors[item.category]}}/></i><small>{item.count}</small></span>)}</div></> :
          <div className="steps"><span><i>1</i><span><strong>Spot something</strong><small>In your neighborhood</small></span></span><ChevronRight size={15}/><span><i>2</i><span><strong>Share the details</strong><small>It takes a minute</small></span></span><ChevronRight size={15}/><span><i>3</i><span><strong>See what changes</strong><small>Track every update</small></span></span></div>}
      </div>
    </section>
  </>;
}

function ReportsPage({ user, reports, query, setQuery, filter, setFilter, onReport, onOpen }: {
  user: User|null; reports: Report[]; query: string; setQuery: (v:string)=>void; filter:string; setFilter:(v:string)=>void; onReport:()=>void; onOpen:(r:Report)=>void;
}) {
  if (!user) return <SignInPrompt title="Keep an eye on the things you care about." text="Sign in to follow your reports, see every status update, and know when your community takes action." onSignIn={onReport}/>;
  return <section className="page-content"><div className="page-intro"><div><div className="eyebrow">YOUR CONTRIBUTION</div><h1>{user.role === "admin" ? "Community reports" : "Reports you’ve made"}</h1><p>{user.role === "admin" ? "Review incoming reports and keep your community informed." : "Every report is a small act of care. Here’s how yours are doing."}</p></div><button className="button button-dark" onClick={onReport}><Plus size={16}/>New report</button></div>
    <div className="list-toolbar"><label className="searchbox"><Search size={16}/><input placeholder="Find a report or place" value={query} onChange={e=>setQuery(e.target.value)}/></label><label className="filter-select"><SlidersHorizontal size={15}/><select value={filter} onChange={e=>setFilter(e.target.value)}><option>All reports</option><option>Received</option><option>In progress</option><option>Resolved</option></select><ChevronDown size={14}/></label></div>
    {reports.length ? <div className="reports-list">{reports.map(report=><ReportRow key={report.id} report={report} onClick={()=>onOpen(report)}/>)}</div> :
      <div className="empty-panel"><span className="empty-illustration"><FilePlus2 size={28}/></span><h3>{query || filter !== "All reports" ? "No reports match that search." : "Your first report can make a difference."}</h3><p>{query || filter !== "All reports" ? "Try a different search or status filter." : "Share what you notice and help your community take action."}</p>{!query && filter === "All reports" && <button className="button button-dark" onClick={onReport}><Plus size={16}/>Make a report</button>}</div>}
  </section>;
}
function ReportRow({report,onClick}:{report:Report;onClick:()=>void}) {
  return <button className="report-row" onClick={onClick}><span className="report-category" style={{"--category":categoryColors[report.category]} as React.CSSProperties}><Leaf size={18}/></span><span className="report-main"><strong>{report.title}</strong><span>{report.category}<i/> <MapPin size={12}/>{report.location}<i/>Reported {dateLabel(report.created_at)}</span></span><span className={`status-pill status-${report.status}`}>{statusLabels[report.status]}</span><ChevronRight className="report-chevron" size={18}/></button>;
}
function MapPage({reports,query,setQuery,onOpen}:{reports:Report[];query:string;setQuery:(v:string)=>void;onOpen:(r:Report)=>void}) {
  const [category,setCategory]=useState("All categories");
  const filtered=reports.filter(r=>(category==="All categories"||r.category===category)&&(!query||`${r.title} ${r.location}`.toLowerCase().includes(query.toLowerCase())));
  return <section className="page-content map-page"><div className="page-intro"><div><div className="eyebrow">A SHARED VIEW OF OUR ENVIRONMENT</div><h1>See what’s happening nearby.</h1><p>Each pin is a neighbor asking for a little help from their community.</p></div><span className="map-live-label"><i className="live-dot"/>Live community map</span></div>
    <div className="map-tools"><label className="searchbox"><Search size={16}/><input placeholder="Search places or reports" value={query} onChange={e=>setQuery(e.target.value)}/></label><label className="filter-select"><Filter size={15}/><select value={category} onChange={e=>setCategory(e.target.value)}><option>All categories</option>{["Waste","Water","Air","Wildlife","Noise","Other"].map(c=><option key={c}>{c}</option>)}</select><ChevronDown size={14}/></label><span className="map-result-count"><span className="live-dot"/>{filtered.length} reports on the map</span></div>
    <div className="explore-map"><EcoMap reports={filtered}/></div>
    <div className="map-results"><div className="section-heading compact-heading"><div><div className="eyebrow">RECENT NEARBY</div><h2>Reports from the community</h2></div></div>{filtered.slice(0,4).map(report=><ReportRow key={report.id} report={report} onClick={()=>onOpen(report)}/>)}</div>
  </section>;
}
function CommunityPage({leaderboard,reports,onOpen}:{leaderboard:{name:string;points:number}[];reports:Report[];onOpen:(r:Report)=>void}) {
  const maxPoints=Math.max(1,...leaderboard.map(person=>person.points));
  return <section className="page-content"><div className="page-intro"><div><div className="eyebrow">GOOD THINGS GROW TOGETHER</div><h1>Care is contagious.</h1><p>Meet the neighbors turning small acts into a healthier community.</p></div><span className="community-badge"><Users size={16}/>People powered</span></div>
    <div className="community-grid"><div className="leaderboard-card"><div className="card-topline"><span className="card-title"><Trophy size={17}/>Community contributors</span><span className="leader-caption">All-time points</span></div>
      {leaderboard.length ? leaderboard.map((person,index)=><div className={`leader-row ${index===0?"leader-first":""}`} key={person.name}><span className={`leader-rank rank-${index+1}`}>{index<3?<Award size={17}/>:String(index+1).padStart(2,"0")}</span><span className="leader-avatar">{initials(person.name)}</span><span className="leader-person"><strong>{person.name}</strong><span><i style={{width:`${Math.max(8,person.points/maxPoints*100)}%`}}/></span></span><strong className="leader-points">{person.points}<small>pts</small></strong></div>) :
        <div className="empty-state"><span><Sparkles size={20}/></span><strong>The first points are yours to earn.</strong><p>Submit a report to be the first name on the board.</p></div>}
      <div className="points-note"><Award size={17}/><span><strong>20 points for every report</strong><small>Thoughtful contributions help the whole neighborhood.</small></span></div></div>
      <div className="community-side"><div className="community-note"><span className="note-stamp"><Leaf size={22}/></span><span className="eyebrow">A LITTLE GOES A LONG WAY</span><h3>Better places<br/>begin with us.</h3><p>Every voice makes the picture clearer. Every report gives local teams a chance to act.</p><div className="community-note-foot"><span><span className="live-dot"/>{reports.length} neighbors have spoken up</span><ArrowDownRight size={19}/></div></div>
        <div className="latest-community"><div className="card-topline"><span className="card-title">Recently shared</span></div>{reports.slice(0,3).map(r=><button className="latest-row" onClick={()=>onOpen(r)} key={r.id}><span className="latest-mark" style={{"--category":categoryColors[r.category]} as React.CSSProperties}><Leaf size={14}/></span><span><strong>{r.title}</strong><small>{r.location}</small></span><ChevronRight size={15}/></button>)}</div></div>
    </div>
  </section>;
}
function SignInPrompt({title,text,onSignIn}:{title:string;text:string;onSignIn:()=>void}) {
  return <section className="sign-in-prompt"><span className="prompt-icon"><ShieldCheck size={23}/></span><div className="eyebrow">YOUR COMMUNITY, IN THE LOOP</div><h1>{title}</h1><p>{text}</p><button className="button button-dark" onClick={onSignIn}>Sign in to your account <ArrowRight size={15}/></button></section>;
}
function ModalShell({children,onClose}:{children:React.ReactNode;onClose:()=>void}) {
  useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==="Escape")onClose();};window.addEventListener("keydown",key);document.body.style.overflow="hidden";return()=>{window.removeEventListener("keydown",key);document.body.style.overflow="";};},[onClose]);
  return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><div className="modal" role="dialog" aria-modal="true">{children}</div></div>;
}
function AuthForm({mode,onToggle,onSubmit,busy,error}:{mode:"login"|"register";onToggle:()=>void;onSubmit:(e:FormEvent<HTMLFormElement>)=>void;busy:boolean;error:string}) {
  return <div className="auth-modal"><button className="modal-close icon-button" onClick={()=>window.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}))} aria-label="Close"><X size={19}/></button><span className="brand-mark auth-mark"><Leaf size={21}/></span><div className="eyebrow">{mode==="register"?"A PLACE FOR PEOPLE WHO CARE":"WELCOME BACK"}</div><h2>{mode==="register"?"Good things grow together.":"Pick up where you left off."}</h2><p>{mode==="register"?"Join your neighbors and help make the places you love a little better.":"Sign in to follow your reports and see what’s changing nearby."}</p>
    <form onSubmit={onSubmit} className="form-stack">{mode==="register"&&<label>Your name<input name="name" type="text" autoComplete="name" placeholder="How should we call you?" minLength={2} maxLength={60} required/></label>}
      <label>Email address<input name="email" type="email" autoComplete="email" placeholder="you@example.com" maxLength={254} required/></label>
      <label>Password<input name="password" type="password" autoComplete={mode==="register"?"new-password":"current-password"} placeholder={mode==="register"?"At least 8 characters":"Your password"} minLength={8} maxLength={128} required/></label>
      {error&&<div className="form-error" role="alert">{error}</div>}<button className="button button-dark submit-button" disabled={busy}>{busy?<><LoaderCircle className="spin" size={16}/>One moment</>:mode==="register"?"Create your account":"Sign in"} {!busy&&<ArrowRight size={15}/>}</button>
    </form>
    {mode==="login"&&<div className="demo-access"><strong>Coordinator demo access</strong><span>admin@ecoguard.local · EcoGuard2026!</span></div>}
    <div className="auth-switch">{mode==="register"?"Already part of the community?":"New to EcoGuard?"}<button onClick={onToggle}>{mode==="register"?"Sign in":"Create an account"}</button></div>
    <div className="privacy-note"><ShieldCheck size={14}/>Your information stays protected and private.</div>
  </div>;
}
function ReportForm({onClose,onSubmit}:{onClose:()=>void;onSubmit:(v:Omit<Report,"id"|"status"|"created_at">)=>Promise<void>}) {
  const [coords,setCoords]=useState<[number,number]>(center);
  const [busy,setBusy]=useState(false); const [error,setError]=useState("");
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault(); const f=new FormData(e.currentTarget);setBusy(true);setError("");
    try{await onSubmit({title:String(f.get("title")),category:String(f.get("category")),description:String(f.get("description")),latitude:coords[0],longitude:coords[1],location:String(f.get("location"))});}
    catch(err){setError(err instanceof Error?err.message:"Your report could not be sent.");}finally{setBusy(false);}
  }
  return <div className="report-modal"><div className="modal-heading"><span className="form-icon"><FilePlus2 size={19}/></span><button className="icon-button" onClick={onClose} aria-label="Close"><X size={19}/></button></div><div className="eyebrow">A SMALL THING THAT MATTERS</div><h2>Tell us what you noticed.</h2><p>Share a few details so the right people know where to look.</p>
    <form onSubmit={submit} className="form-stack report-form"><label>What’s happening?<input name="title" placeholder="A short, clear description" minLength={5} maxLength={100} required/></label>
      <label>Type of concern<select name="category" defaultValue="Waste">{["Waste","Water","Air","Wildlife","Noise","Other"].map(c=><option key={c}>{c}</option>)}</select></label>
      <label>What did you see?<textarea name="description" placeholder="Tell us a little more. When did you notice it? Is anything at risk?" minLength={15} maxLength={1200} rows={3} required/></label>
      <label>Nearby place<input name="location" placeholder="Street, park or landmark" minLength={2} maxLength={120} required/></label>
      <div className="location-picker-label"><span><MapPin size={15}/>Pin the location</span><small>Click the map to adjust</small></div>
      <div className="picker-map"><EcoMap reports={[]} picked={coords} onPick={setCoords} compact/><span className="coords-label">{coords[0].toFixed(4)}, {coords[1].toFixed(4)}</span></div>
      {error&&<div className="form-error" role="alert">{error}</div>}<div className="form-actions"><button type="button" className="button button-outline" onClick={onClose}>Not now</button><button className="button button-dark" disabled={busy}>{busy?<><LoaderCircle className="spin" size={16}/>Sending</>:<>Send report <ArrowRight size={15}/></>}</button></div>
    </form>
  </div>;
}
function ReportDetail({report,events,admin,onUpdate}:{report:Report;events:EventRow[];admin:boolean;onUpdate:(id:number,status:Report["status"],note:string)=>Promise<void>}) {
  const [next,setNext]=useState<Report["status"]>(report.status);const [note,setNote]=useState("");const [busy,setBusy]=useState(false);
  useEffect(()=>setNext(report.status),[report.status]);
  return <div className="detail-modal"><div className="modal-heading"><span className="report-category detail-category" style={{"--category":categoryColors[report.category]} as React.CSSProperties}><Leaf size={19}/></span><span className={`status-pill status-${report.status}`}>{statusLabels[report.status]}</span></div><div className="eyebrow">{report.category.toUpperCase()} · REPORT #{String(report.id).padStart(4,"0")}</div><h2>{report.title}</h2><div className="detail-location"><MapPin size={15}/>{report.location}<i/>Shared {dateLabel(report.created_at)}</div><p className="detail-description">{report.description}</p>
    <div className="detail-map"><EcoMap reports={[report]} compact/></div><div className="timeline-heading"><Clock3 size={16}/>Updates <span>{events.length}</span></div>
    <div className="timeline">{events.length?events.map((event,i)=><div className="timeline-item" key={event.id}><i className={i===events.length-1?"timeline-current":""}/><span><strong>{statusLabels[event.status]}</strong><small>{event.note}</small><small>{event.actor?`By ${event.actor} · `:""}{dateLabel(event.created_at)}</small></span></div>):<div className="timeline-empty">Updates will appear here as this report is reviewed.</div>}</div>
    {admin&&<form className="admin-update" onSubmit={async e=>{e.preventDefault();setBusy(true);await onUpdate(report.id,next,note);setNote("");setBusy(false);}}><div className="eyebrow">COORDINATOR UPDATE</div><label>Update status<select value={next} onChange={e=>setNext(e.target.value as Report["status"])}><option value="received">Received</option><option value="in_progress">In progress</option><option value="resolved">Resolved</option></select></label><label>Note for the reporter<input value={note} onChange={e=>setNote(e.target.value)} minLength={3} maxLength={240} placeholder="Share what happens next" required/></label><button className="button button-dark" disabled={busy}>{busy?"Saving update":"Save update"}<ArrowRight size={14}/></button></form>}
  </div>;
}

export default App;
