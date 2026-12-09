import { useEffect, useMemo, useState } from "react";
import type { ChangeEvent, FormEvent, ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRight, Bell, BriefcaseBusiness, Check, ChevronDown, CircleHelp,
  ClipboardList, Eye, EyeOff, FileText, Flame, LayoutDashboard, LogOut, Plus, Search, Sparkles, Target,
  Trash2, Upload, X,
} from "lucide-react";
import {
  Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import {
  authenticate, authenticateGoogle, clearToken, createApplication, deleteApplication, fetchApplications, fetchMe,
  createReminder, deleteReminder, fetchReminders, fetchResumes, fetchSummary, getToken, moveApplication, scoreResume, uploadResume,
  deleteResume, updateApplication,
} from "./api";
import type { Application, Reminder, Resume, ScoreResult, Stage, User } from "./types";
import { stages } from "./types";

type View = "Overview" | "Applications" | "Resume score";

const OWNER_NAME = "Akanksha Singh";

const colors: Record<Stage, string> = {
  Wishlist: "#a7adc0", Applied: "#6558e8", OA: "#e7a53d", Interview: "#25a58b", Offer: "#25a58b", Rejected: "#df6c77",
};

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [view, setView] = useState<View>("Overview");
  const [remindersOpen, setRemindersOpen] = useState(false);
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: fetchMe, enabled: Boolean(getToken()), retry: false });

  useEffect(() => {
    if (me.data) setUser(me.data);
    if (me.isError) clearToken();
  }, [me.data, me.isError]);

  const logout = () => {
    clearToken();
    setUser(null);
    queryClient.clear();
  };

  if (!user) return <AuthPage onAuthenticated={setUser} />;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" onClick={() => setView("Overview")}>
          <span className="brand-mark"><BriefcaseBusiness size={19} /></span>
          <span>jobtrackr<span className="brand-dot">.</span></span>
        </a>
        <div className="side-label">WORKSPACE</div>
        <nav className="side-nav">
          <NavButton active={view === "Overview"} icon={<LayoutDashboard size={18} />} onClick={() => setView("Overview")}>Overview</NavButton>
          <NavButton active={view === "Applications"} icon={<ClipboardList size={18} />} onClick={() => setView("Applications")}>Applications</NavButton>
          <NavButton active={view === "Resume score"} icon={<Sparkles size={18} />} onClick={() => setView("Resume score")}>Resume score</NavButton>
        </nav>
        <div className="side-tip">
          <span className="tip-icon"><Flame size={16} /></span>
          <strong>Keep the momentum</strong>
          <p>Small steps add up. Your next opportunity is out there.</p>
        </div>
        <div className="sidebar-bottom">
          <div className="user-mini"><div className="avatar">{user.name.slice(0, 1).toUpperCase()}</div><div><strong>{user.name}</strong><span>Personal workspace</span></div></div>
          <button className="icon-btn logout-btn" onClick={logout} title="Sign out"><LogOut size={17} /></button>
        </div>
      </aside>
      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb">Workspace <span>/</span> <b>{view}</b></div>
          <div className="top-actions"><span className="today-label">{new Intl.DateTimeFormat("en", { weekday: "short", month: "short", day: "numeric" }).format(new Date())}</span><button className="icon-btn" title="Reminders" onClick={() => setRemindersOpen(true)}><Bell size={17} /></button><div className="avatar small">{user.name.slice(0, 1).toUpperCase()}</div></div>
        </header>
        <div className="page-content">
          {view === "Overview" && <Dashboard setView={setView} />}
          {view === "Applications" && <ApplicationsPage />}
          {view === "Resume score" && <ScorerPage />}
        </div>
      </main>
      {remindersOpen && <ReminderModal onClose={() => setRemindersOpen(false)} />}
    </div>
  );
}

function NavButton({ active, icon, children, onClick }: { active: boolean; icon: ReactNode; children: ReactNode; onClick: () => void }) {
  return <button className={`nav-item ${active ? "active" : ""}`} onClick={onClick}>{icon}<span>{children}</span>{active && <span className="nav-indicator" />}</button>;
}

function AuthPage({ onAuthenticated }: { onAuthenticated: (user: User) => void }) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmPasswordVisible, setConfirmPasswordVisible] = useState(false);
  const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;

  useEffect(() => {
    if (!googleClientId) return;
    const renderGoogleButton = () => {
      if (!window.google?.accounts.id) return;
      const target = document.getElementById("google-signin");
      if (!target) return;
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: async ({ credential }) => {
          setError("");
          try {
            onAuthenticated(await authenticateGoogle(credential));
          } catch (issue) {
            setError(issue instanceof Error ? issue.message : "Google sign-in failed");
          }
        },
      });
      window.google.accounts.id.renderButton(target, { theme: "outline", size: "large", shape: "rectangular", width: 350 });
    };
    const existing = document.querySelector<HTMLScriptElement>('script[src="https://accounts.google.com/gsi/client"]');
    if (existing) {
      existing.addEventListener("load", renderGoogleButton);
      renderGoogleButton();
      return () => existing.removeEventListener("load", renderGoogleButton);
    }
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = renderGoogleButton;
    document.head.appendChild(script);
    return () => script.removeEventListener("load", renderGoogleButton);
  }, [googleClientId, onAuthenticated]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (password.length < 8 || password.length > 128) {
      setError("Password must be between 8 and 128 characters.");
      return;
    }
    if (mode === "signup" && password !== confirmPassword) {
      setError("Your passwords do not match.");
      return;
    }
    setBusy(true);
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "");
    const payload = mode === "signup"
      ? { email, password, name: String(data.get("name") ?? "") }
      : { email, password };
    try {
      const user = await authenticate(mode === "login" ? "/auth/login" : "/auth/signup", payload);
      onAuthenticated(user);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "Could not sign in");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-decoration decoration-one" /><div className="auth-decoration decoration-two" />
      <div className="auth-card">
        <a className="brand auth-brand" href="#"><span className="brand-mark"><BriefcaseBusiness size={19} /></span><span>jobtrackr<span className="brand-dot">.</span></span></a>
        <div className="auth-copy"><div className="eyebrow"><span className="eyebrow-dot" /> YOUR SEARCH, IN FOCUS</div><h1>{mode === "login" ? <>Welcome<br />back <em>to your next move.</em></> : <>Make your next move<br /><em>count.</em></>}</h1><p>{mode === "login" ? "Sign in to pick up right where you left off." : "Create your account and bring every opportunity into focus."}</p></div>
        <form className="auth-form" onSubmit={submit}>
          {mode === "signup" && <label>Your name<input name="name" placeholder="Alex Morgan" autoComplete="name" minLength={1} maxLength={120} required /></label>}
          <label>Email address<input name="email" type="email" placeholder="you@example.com" autoComplete="email" required /></label>
          <div className="password-field">
            <label className="password-label" htmlFor="auth-password">Password</label>
            <span className="password-input-wrap">
              <input id="auth-password" name="password" type={passwordVisible ? "text" : "password"} placeholder="Enter your password" autoComplete={mode === "signup" ? "new-password" : "current-password"} value={password} onChange={(event) => { setPassword(event.target.value); setError(""); }} minLength={8} maxLength={128} required />
              <button className="password-visibility" type="button" aria-label={passwordVisible ? "Hide password" : "Show password"} aria-pressed={passwordVisible} onClick={() => setPasswordVisible(!passwordVisible)}>{passwordVisible ? <EyeOff size={17} /> : <Eye size={17} />}</button>
            </span>
          </div>
          {mode === "signup" && <>
            <p className="password-hint"><Check size={13} /> Use 8 to 128 characters.</p>
            <div className="password-field">
              <label className="password-label" htmlFor="confirm-password">Confirm password</label>
              <span className="password-input-wrap">
                <input id="confirm-password" name="confirm_password" type={confirmPasswordVisible ? "text" : "password"} placeholder="Enter your password again" autoComplete="new-password" value={confirmPassword} onChange={(event) => { setConfirmPassword(event.target.value); setError(""); }} minLength={8} maxLength={128} required />
                <button className="password-visibility" type="button" aria-label={confirmPasswordVisible ? "Hide confirmation password" : "Show confirmation password"} aria-pressed={confirmPasswordVisible} onClick={() => setConfirmPasswordVisible(!confirmPasswordVisible)}>{confirmPasswordVisible ? <EyeOff size={17} /> : <Eye size={17} />}</button>
              </span>
            </div>
          </>}
          {error && <div className="form-error auth-error" role="alert">{error}</div>}
          <button className="primary-btn auth-submit" disabled={busy}>{busy ? "One moment..." : mode === "login" ? "Sign in" : "Create your account"}<ArrowUpRight size={17} /></button>
        </form>
        {googleClientId && <><div className="auth-divider"><span /> or continue with <span /></div><div id="google-signin" className="google-signin" /></>}
        <div className="auth-switch">{mode === "login" ? "New around here?" : "Already have an account?"} <button onClick={() => { setError(""); setPassword(""); setConfirmPassword(""); setPasswordVisible(false); setConfirmPasswordVisible(false); setMode(mode === "login" ? "signup" : "login"); }}>{mode === "login" ? "Create an account" : "Sign in"}</button></div>
        <div className="auth-privacy"><span /> Secure sign-in. Your data stays yours.</div>
        <div className="owner-credit auth-owner">Owned by {OWNER_NAME}</div>
      </div>
      <aside className="auth-aside">
        <div className="auth-aside-copy"><span>YOUR CAREER, IN MOTION</span><h2>Every application<br />is a step <em>forward.</em></h2><p>Keep your opportunities organized and make your next move with confidence.</p></div>
        <img className="auth-illustration" src="/login-illustration.svg" alt="Job search dashboard with an application pipeline and an upward progress chart" />
        <div className="auth-art-footer"><span><Check size={15} /> One place for your job search</span><span className="auth-art-owner">Designed for your next chapter</span></div>
      </aside>
    </main>
  );
}

function PageHeader({ eyebrow, title, description, action }: { eyebrow: string; title: ReactNode; description: string; action?: ReactNode }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{action}</div>;
}

function Dashboard({ setView }: { setView: (view: View) => void }) {
  const { data: summary } = useQuery({ queryKey: ["summary"], queryFn: fetchSummary });
  const { data: apps = [] } = useQuery({ queryKey: ["applications"], queryFn: fetchApplications });
  const data = summary ?? { total_applications: 0, response_rate: 0, weekly_applications: [], stage_funnel: stages.map((stage) => ({ stage, count: 0 })) };
  const recent = [...apps].slice(0, 4);
  const chartData = useMemo(() => {
    const now = new Date();
    return Array.from({ length: 5 }, (_, index) => {
      const monday = new Date(now);
      monday.setDate(now.getDate() - now.getDay() + 1 - (4 - index) * 7);
      const key = monday.toISOString().slice(0, 10);
      return { week: monday.toLocaleDateString("en", { month: "short", day: "numeric" }), count: data.weekly_applications.find((item) => item.week === key)?.count ?? 0 };
    });
  }, [data.weekly_applications]);
  const totalResponses = data.stage_funnel.filter((item) => ["OA", "Interview", "Offer", "Rejected"].includes(item.stage)).reduce((sum, item) => sum + item.count, 0);

  return <>
    <PageHeader eyebrow="YOUR JOB SEARCH" title={<>Make your next move<br className="desktop-break" /> with <em>confidence.</em></>} description="A clear view of where you are, and where you're headed." action={<button className="primary-btn" onClick={() => setView("Applications")}><Plus size={17} /> Add application</button>} />
    <div className="metric-grid">
      <MetricCard label="Applications" value={data.total_applications} detail={data.total_applications ? "Across your whole search" : "Your journey starts here"} icon={<BriefcaseBusiness size={18} />} tint="violet" />
      <MetricCard label="Response rate" value={`${data.response_rate}%`} detail={totalResponses ? `${totalResponses} companies got back to you` : "Keep showing up"} icon={<ArrowUpRight size={18} />} tint="mint" />
      <MetricCard label="In progress" value={apps.filter((item) => ["Applied", "OA", "Interview"].includes(item.status)).length} detail="Moving through the pipeline" icon={<Flame size={18} />} tint="amber" />
      <MetricCard label="Offers" value={data.stage_funnel.find((item) => item.stage === "Offer")?.count ?? 0} detail="Every step brings you closer" icon={<Sparkles size={18} />} tint="rose" />
    </div>
    <div className="chart-grid">
      <section className="panel activity-panel"><div className="panel-heading"><div><h2>Application activity</h2><p>Your applications over the last few weeks</p></div><span className="period-pill">LAST 5 WEEKS <ChevronDown size={13} /></span></div>
        <div className="activity-legend"><span><i /> Applications sent</span></div>
        <div className="activity-chart"><ResponsiveContainer width="100%" height="100%"><AreaChart data={chartData} margin={{ top: 16, right: 12, left: -20, bottom: 0 }}><defs><linearGradient id="activityFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#6558e8" stopOpacity={0.19} /><stop offset="100%" stopColor="#6558e8" stopOpacity={0} /></linearGradient></defs><CartesianGrid stroke="#eef0f6" vertical={false} /><XAxis dataKey="week" axisLine={false} tickLine={false} tick={{ fill: "#9299aa", fontSize: 11 }} dy={10} /><YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: "#9299aa", fontSize: 11 }} /><Tooltip contentStyle={{ border: "1px solid #ececf4", borderRadius: 12, boxShadow: "0 8px 24px #17203312" }} /><Area type="monotone" dataKey="count" stroke="#6558e8" strokeWidth={2.5} fill="url(#activityFill)" activeDot={{ r: 5, fill: "#6558e8", stroke: "white", strokeWidth: 3 }} /></AreaChart></ResponsiveContainer></div>
      </section>
      <section className="panel funnel-panel"><div className="panel-heading"><div><h2>Pipeline</h2><p>Where things stand today</p></div><button className="subtle-link" onClick={() => setView("Applications")}>View board <ArrowUpRight size={14} /></button></div>
        <div className="funnel-content"><div className="donut-wrap"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={data.stage_funnel.filter((item) => item.count > 0)} dataKey="count" nameKey="stage" innerRadius={51} outerRadius={69} paddingAngle={4} stroke="none">{data.stage_funnel.filter((item) => item.count > 0).map((item) => <Cell key={item.stage} fill={colors[item.stage]} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer><div className="donut-center"><strong>{data.total_applications}</strong><span>total</span></div></div><div className="funnel-legend">{data.stage_funnel.map(({ stage, count }) => <div key={stage}><span><i style={{ background: colors[stage] }} />{stage}</span><strong>{count}</strong></div>)}</div></div>
      </section>
    </div>
    <section className="panel recent-panel"><div className="panel-heading"><div><h2>Recently added</h2><p>Your latest opportunities</p></div><button className="subtle-link" onClick={() => setView("Applications")}>See all <ArrowUpRight size={14} /></button></div>
      {recent.length ? <div className="recent-list">{recent.map((item) => <RecentItem key={item.id} application={item} />)}</div> : <div className="empty-state compact"><div className="empty-icon"><BriefcaseBusiness size={20} /></div><strong>Your next opportunity belongs here</strong><p>Add an application to start building your pipeline.</p><button className="text-button" onClick={() => setView("Applications")}>Add your first role <ArrowUpRight size={14} /></button></div>}
    </section>
    <footer className="page-footer"><span>Made for the in-between moments of a job search.</span><span className="owner-credit">Owned by {OWNER_NAME}</span><button onClick={() => window.alert("Need help? Use the Applications board to track stages, or the Resume score page to compare a PDF resume with a job description.")}><CircleHelp size={14} /> Help & feedback</button></footer>
  </>;
}

function MetricCard({ label, value, detail, icon, tint }: { label: string; value: string | number; detail: string; icon: React.ReactNode; tint: string }) {
  return <div className="metric-card"><div className={`metric-icon ${tint}`}>{icon}</div><span className="metric-label">{label}</span><strong className="metric-value">{value}</strong><span className="metric-detail">{detail}</span></div>;
}

function RecentItem({ application }: { application: Application }) {
  return <div className="recent-row"><div className="company-avatar">{application.company.slice(0, 1).toUpperCase()}</div><div className="recent-name"><strong>{application.role}</strong><span>{application.company}</span></div><span className={`status-tag ${application.status.toLowerCase()}`}><i />{application.status}</span><span className="recent-date">{application.applied_date ? new Date(`${application.applied_date}T00:00:00`).toLocaleDateString("en", { month: "short", day: "numeric" }) : "Not applied"}</span></div>;
}

function ApplicationsPage() {
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<Application | null>(null);
  const [reminderFor, setReminderFor] = useState<Application | null>(null);
  const [search, setSearch] = useState("");
  const [draggedId, setDraggedId] = useState<number | null>(null);
  const queryClient = useQueryClient();
  const { data: applications = [], isLoading, error } = useQuery({ queryKey: ["applications"], queryFn: fetchApplications });
  const update = useMutation({
    mutationFn: ({ id, status }: { id: number; status: Stage }) => moveApplication(id, status),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["applications"] });
      queryClient.invalidateQueries({ queryKey: ["summary"] });
    },
  });
  const filtered = applications.filter((app) => `${app.company} ${app.role}`.toLowerCase().includes(search.toLowerCase()));

  return <>
    <PageHeader eyebrow="YOUR PIPELINE" title="Applications" description="Every opportunity, all in one place." action={<button className="primary-btn" onClick={() => setCreateOpen(true)}><Plus size={17} /> Add application</button>} />
    <div className="board-toolbar"><div className="search-wrap"><Search size={16} /><input placeholder="Search companies or roles..." value={search} onChange={(event) => setSearch(event.target.value)} /></div><span className="board-count">{applications.length} opportunities</span></div>
    {error && <div className="form-error inline-error">{error instanceof Error ? error.message : "Could not load applications"}</div>}
    {isLoading ? <div className="loading-state">Getting your board ready...</div> : <div className="kanban-board">{stages.map((stage) => {
      const cards = filtered.filter((application) => application.status === stage);
      return <section className={`kanban-column column-${stage.toLowerCase()}`} key={stage} onDragOver={(event) => event.preventDefault()} onDrop={() => { if (draggedId !== null) update.mutate({ id: draggedId, status: stage }); setDraggedId(null); }}>
        <div className="column-heading"><span className="column-dot" style={{ backgroundColor: colors[stage] }} /><strong>{stage}</strong><span className="column-count">{cards.length}</span></div>
        <div className="column-cards">
          {cards.map((item) => <ApplicationCard key={item.id} application={item} onDragStart={() => setDraggedId(item.id)} onEdit={() => setEditing(item)} onReminder={() => setReminderFor(item)} />)}
          {!cards.length && <div className="column-empty">{stage === "Wishlist" ? "Save a role to revisit" : "Drop an application here"}</div>}
        </div>
      </section>;
    })}</div>}
    {createOpen && <ApplicationModal onClose={() => setCreateOpen(false)} />}
    {editing && <ApplicationModal application={editing} onClose={() => setEditing(null)} />}
    {reminderFor && <ApplicationReminderModal application={reminderFor} onClose={() => setReminderFor(null)} />}
    <footer className="page-footer"><span>Drag a card to move it to the next stage.</span><span className="owner-credit">Owned by {OWNER_NAME}</span><button onClick={() => window.alert("Add opportunities from the Add application button, drag cards between stages, or use a card menu to edit it or set a reminder.")}><CircleHelp size={14} /> Help & feedback</button></footer>
  </>;
}

function ApplicationCard({ application, onDragStart, onEdit, onReminder }: { application: Application; onDragStart: () => void; onEdit: () => void; onReminder: () => void }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: () => deleteApplication(application.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["applications"] });
      queryClient.invalidateQueries({ queryKey: ["summary"] });
    },
  });
  return <article className="application-card" draggable onDragStart={onDragStart}>
    <div className="card-top"><div className="company-avatar">{application.company.slice(0, 1).toUpperCase()}</div><button className="card-menu-trigger" onClick={() => setMenuOpen(!menuOpen)} aria-label="Application menu">···</button>{menuOpen && <div className="card-menu"><button onClick={() => { onEdit(); setMenuOpen(false); }}>Edit</button><button onClick={() => { onReminder(); setMenuOpen(false); }}>Set reminder</button><button onClick={() => { if (window.confirm(`Remove ${application.role} at ${application.company}?`)) remove.mutate(); setMenuOpen(false); }}><Trash2 size={14} /> Delete</button></div>}</div>
    <strong className="card-role">{application.role}</strong><span className="card-company">{application.company}</span>
    {application.salary && <span className="card-salary">{application.salary}</span>}
    <div className="card-footer"><span className="card-date">{application.applied_date ? new Date(`${application.applied_date}T00:00:00`).toLocaleDateString("en", { month: "short", day: "numeric" }) : "No date yet"}</span>{application.job_url && <a className="card-link" href={application.job_url} target="_blank" rel="noreferrer" aria-label="Open job posting"><ArrowUpRight size={14} /></a>}</div>
    {remove.isError && <span className="card-error">Could not delete</span>}
  </article>;
}

function ApplicationModal({ application, onClose }: { application?: Application; onClose: () => void }) {
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: (payload: Partial<Application>) => application ? updateApplication(application.id, payload) : createApplication(payload),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["applications"] }); queryClient.invalidateQueries({ queryKey: ["summary"] }); onClose(); },
  });
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    save.mutate({ ...values, status: values.status as Stage, applied_date: values.applied_date ? String(values.applied_date) : null } as Partial<Application>);
  }
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><div className="modal-card"><div className="modal-heading"><div><div className="eyebrow">{application ? "UPDATE OPPORTUNITY" : "A NEW OPPORTUNITY"}</div><h2>{application ? "Edit application" : "Add application"}</h2></div><button className="icon-btn" onClick={onClose}><X size={18} /></button></div>
    <form className="application-form" onSubmit={submit}>
      <label>Company<input name="company" defaultValue={application?.company ?? ""} placeholder="e.g. Linear" required maxLength={160} /></label>
      <label>Role title<input name="role" defaultValue={application?.role ?? ""} placeholder="e.g. Product Designer" required maxLength={160} /></label>
      <div className="form-row"><label>Stage<select name="status" defaultValue={application?.status ?? "Wishlist"}>{stages.map((stage) => <option key={stage}>{stage}</option>)}</select></label><label>Applied date<input name="applied_date" type="date" defaultValue={application?.applied_date ?? ""} /></label></div>
      <div className="form-row"><label>Salary range<input name="salary" defaultValue={application?.salary ?? ""} placeholder="$100k–$130k" maxLength={80} /></label><label>Job URL<input name="job_url" type="url" defaultValue={application?.job_url ?? ""} placeholder="https://" /></label></div>
      <label>Notes<textarea name="notes" defaultValue={application?.notes ?? ""} placeholder="Anything you want to remember..." rows={3} maxLength={5000} /></label>
      {save.isError && <div className="form-error">{save.error.message}</div>}
      <div className="modal-actions"><button type="button" className="secondary-btn" onClick={onClose}>Cancel</button><button className="primary-btn" disabled={save.isPending}>{save.isPending ? "Saving..." : "Save application"}<ArrowUpRight size={16} /></button></div>
    </form>
  </div></div>;
}

function ApplicationReminderModal({ application, onClose }: { application: Application; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: (payload: { application_id: number; remind_at: string; kind: string }) => createReminder(payload),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["reminders"] }); onClose(); },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const data = new FormData(event.currentTarget);
    const localDate = String(data.get("remind_at"));
    const remindAt = new Date(localDate);
    if (Number.isNaN(remindAt.getTime()) || remindAt <= new Date()) {
      setError("Choose a future date and time.");
      return;
    }
    save.mutate({ application_id: application.id, remind_at: remindAt.toISOString(), kind: String(data.get("kind")) });
  }

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><div className="modal-card reminder-modal"><div className="modal-heading"><div><div className="eyebrow">FOLLOW-UP</div><h2>Set a reminder</h2></div><button className="icon-btn" onClick={onClose}><X size={18} /></button></div><p className="reminder-context">{application.role} at {application.company}</p><form className="application-form" onSubmit={submit}><div className="form-row"><label>Reminder type<select name="kind"><option>Follow-up</option><option>Interview</option><option>Application deadline</option></select></label><label>Date and time<input name="remind_at" type="datetime-local" required /></label></div>{error && <div className="form-error">{error}</div>}{save.isError && <div className="form-error">{save.error.message}</div>}<div className="modal-actions"><button type="button" className="secondary-btn" onClick={onClose}>Cancel</button><button className="primary-btn" disabled={save.isPending}>{save.isPending ? "Saving..." : "Save reminder"}</button></div></form></div></div>;
}

function ReminderModal({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const { data: reminders = [], isLoading } = useQuery({ queryKey: ["reminders"], queryFn: fetchReminders });
  const { data: applications = [] } = useQuery({ queryKey: ["applications"], queryFn: fetchApplications });
  const remove = useMutation({ mutationFn: deleteReminder, onSuccess: () => queryClient.invalidateQueries({ queryKey: ["reminders"] }) });
  const [error, setError] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const data = new FormData(event.currentTarget);
    const remindAt = new Date(String(data.get("remind_at")));
    if (Number.isNaN(remindAt.getTime()) || remindAt <= new Date()) {
      setError("Choose a future date and time.");
      return;
    }
    createReminder({ application_id: Number(data.get("application_id")), remind_at: remindAt.toISOString(), kind: String(data.get("kind")) })
      .then(() => queryClient.invalidateQueries({ queryKey: ["reminders"] }))
      .catch((issue) => setError(issue instanceof Error ? issue.message : "Could not create reminder"));
  }

  const names = new Map(applications.map((item) => [item.id, `${item.role} at ${item.company}`]));

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><div className="modal-card reminder-modal"><div className="modal-heading"><div><div className="eyebrow">YOUR SCHEDULE</div><h2>Reminders</h2></div><button className="icon-btn" onClick={onClose}><X size={18} /></button></div>
    {applications.length > 0 && <form className="application-form reminder-create" onSubmit={submit}><div className="form-row"><label>Application<select name="application_id">{applications.map((item) => <option value={item.id} key={item.id}>{item.role} at {item.company}</option>)}</select></label><label>Type<select name="kind"><option>Follow-up</option><option>Interview</option><option>Application deadline</option></select></label></div><label>Date and time<input name="remind_at" type="datetime-local" required /></label>{error && <div className="form-error">{error}</div>}<button className="primary-btn" type="submit">Add reminder</button></form>}
    <div className="reminder-list">{isLoading ? <div className="loading-state">Loading reminders...</div> : reminders.length ? reminders.map((reminder: Reminder) => <div className="reminder-row" key={reminder.id}><div><strong>{reminder.kind}</strong><span>{names.get(reminder.application_id) ?? "Application"}</span><small>{new Date(reminder.remind_at).toLocaleString()}</small></div><button className="icon-btn" title="Delete reminder" onClick={() => remove.mutate(reminder.id)}><Trash2 size={14} /></button></div>) : <div className="reminder-empty">No reminders scheduled.</div>}</div>
  </div></div>;
}

function ScorerPage() {
  const queryClient = useQueryClient();
  const { data: resumes = [], isLoading } = useQuery({ queryKey: ["resumes"], queryFn: fetchResumes });
  const [selected, setSelected] = useState("");
  const [result, setResult] = useState<ScoreResult | null>(null);
  const [error, setError] = useState("");
  const score = useMutation({ mutationFn: ({ resume_id, text }: { resume_id: number; text: string }) => scoreResume(resume_id, text), onSuccess: setResult });
  const upload = useMutation({ mutationFn: uploadResume, onSuccess: () => queryClient.invalidateQueries({ queryKey: ["resumes"] }) });
  const remove = useMutation({
    mutationFn: (resumeId: number) => deleteResume(resumeId),
    onSuccess: () => {
      setSelected("");
      setResult(null);
      queryClient.invalidateQueries({ queryKey: ["resumes"] });
    },
  });
  async function handleUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setError("");
    try { const resume = await upload.mutateAsync(file); setSelected(String(resume.id)); }
    catch (issue) { setError(issue instanceof Error ? issue.message : "Upload failed"); }
    event.target.value = "";
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const text = new FormData(event.currentTarget).get("job_description")?.toString() ?? "";
    try { await score.mutateAsync({ resume_id: Number(selected), text }); }
    catch (issue) { setError(issue instanceof Error ? issue.message : "Scoring failed"); }
  }

  return <>
    <PageHeader eyebrow="A BETTER FIT, STARTS HERE" title={<>Make your resume<br className="desktop-break" /> work <em>for this role.</em></>} description="See what already aligns, and where you can make a stronger case." />
    <div className="scorer-layout"><section className="panel scorer-form-panel"><div className="scorer-intro"><div className="scorer-icon"><Sparkles size={20} /></div><div><h2>Resume match</h2><p>Compare your experience with a job description.</p></div></div>
      <div className="resume-picker"><label className="field-label">Choose a resume</label><div className="resume-select-wrap"><FileText size={17} /><select value={selected} onChange={(event) => setSelected(event.target.value)} disabled={isLoading || resumes.length === 0}><option value="">{isLoading ? "Loading resumes..." : resumes.length ? "Select a resume" : "Upload a resume to begin"}</option>{resumes.map((resume: Resume) => <option key={resume.id} value={resume.id}>{resume.file_name}</option>)}</select><ChevronDown size={15} /></div><div className="resume-actions"><label className="upload-link"><input type="file" accept="application/pdf,.pdf" onChange={handleUpload} /><Upload size={15} />{upload.isPending ? "Uploading and reading..." : "Upload a PDF resume"}</label>{selected && <button type="button" className="resume-delete" disabled={remove.isPending} onClick={() => { if (window.confirm("Delete this resume? Saved scores remain available in the API, but this resume can no longer be scored.")) remove.mutate(Number(selected)); }}><Trash2 size={14} />{remove.isPending ? "Deleting..." : "Delete"}</button>}</div>{remove.isError && <div className="form-error">Could not delete resume</div>}</div>
      <form className="score-form" onSubmit={submit}><label className="field-label" htmlFor="job-description">Job description</label><textarea id="job-description" name="job_description" minLength={80} maxLength={30000} required placeholder="Paste the full job description here. The more detail you share, the more useful your match insights will be." rows={11} /><div className="textarea-meta"><span>At least 80 characters</span><span>Private to your account</span></div>{error && <div className="form-error">{error}</div>}<button className="primary-btn score-btn" disabled={!selected || score.isPending || upload.isPending}>{score.isPending ? "Finding your match..." : "Score my resume"}<Sparkles size={16} /></button></form>
      <div className="privacy-note"><Check size={14} /> Your resume is only visible to you.</div>
    </section>
    <section className="panel score-result-panel">{result ? <ScoreResultView result={result} /> : <div className="score-placeholder"><div className="placeholder-art"><div className="placeholder-ring ring-one" /><div className="placeholder-ring ring-two" /><div className="placeholder-center"><Target size={29} /></div><span className="placeholder-star star-one">✦</span><span className="placeholder-star star-two">✦</span></div><div className="eyebrow">YOUR NEXT INSIGHT</div><h2>Clarity is a<br /><em>competitive edge.</em></h2><p>Choose your resume, add a job description, and get a thoughtful look at how well they line up.</p><div className="placeholder-points"><span><Check size={14} /> Match score</span><span><Check size={14} /> Keyword gaps</span><span><Check size={14} /> Practical suggestions</span></div></div>}</section></div>
    <footer className="page-footer"><span>AI suggestions are a starting point. Keep your resume truthful to your experience.</span><span className="owner-credit">Owned by {OWNER_NAME}</span><button onClick={() => window.alert("The match score combines keyword overlap and, when configured, semantic similarity. Missing keywords are suggestions only—include skills only when you can support them with real experience.")}><CircleHelp size={14} /> How scoring works</button></footer>
  </>;
}

function ScoreResultView({ result }: { result: ScoreResult }) {
  const scoreTone = result.score >= 70 ? "good" : result.score >= 45 ? "fair" : "low";
  const gaugeColor = scoreTone === "good" ? "#26a58c" : scoreTone === "fair" ? "#e4a344" : "#df7180";
  const gaugeTrack = scoreTone === "good" ? "#edf4f2" : scoreTone === "fair" ? "#f6f2e9" : "#f6eef0";
  return <div className="result-content"><div className="result-topline"><span className="eyebrow">YOUR MATCH REPORT</span><span className="result-source">{result.generated_by === "llm" ? "AI suggestions" : "Personalized insights"}</span></div><div className="score-summary"><div className={`score-gauge ${scoreTone}`} style={{ background: `conic-gradient(${gaugeColor} ${result.score}%, ${gaugeTrack} 0)` }}><div><strong>{Math.round(result.score)}</strong><span>/ 100</span></div></div><div><h2>{result.score >= 70 ? "Strong alignment" : result.score >= 45 ? "A promising start" : "Room to strengthen"}</h2><p>{result.matched_keywords.length} relevant terms found in your resume.</p></div></div>
    <div className="keyword-section"><div className="keyword-heading"><h3>What already aligns</h3><span>{result.matched_keywords.length} matched</span></div><div className="keyword-list">{result.matched_keywords.length ? result.matched_keywords.map((keyword) => <span className="keyword matched" key={keyword}><Check size={12} />{keyword}</span>) : <span className="keyword-empty">No direct keyword matches found yet.</span>}</div></div>
    <div className="keyword-section missing-section"><div className="keyword-heading"><h3>Potential gaps</h3><span>{result.missing_keywords.length} to consider</span></div><div className="keyword-list">{result.missing_keywords.slice(0, 18).map((keyword) => <span className="keyword missing" key={keyword}>{keyword}</span>)}</div><p className="microcopy">Only include skills you can genuinely support with experience.</p></div>
    <div className="suggestion-section"><h3><Sparkles size={15} /> Ideas to make your case</h3><ol>{result.suggestions.map((suggestion, index) => <li key={`${index}-${suggestion}`}><span>{String(index + 1).padStart(2, "0")}</span><p>{suggestion}</p></li>)}</ol></div>
  </div>;
}

export default App;
