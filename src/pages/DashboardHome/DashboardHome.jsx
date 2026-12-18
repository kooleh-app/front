import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { backendApi } from '../../services/backendApi';
import { useRemote } from '../../hooks/useRemote';
import { rows } from '../../utils/pagination';
import { assignmentsChanged } from '../../state/assignments';
import { assignmentDueInfo, legacyDeadlineParts, personalStatusLabels, todayInZone } from '../../utils/assignmentForm';
import Button from '../../components/Button/Button';
import ButtonLink from '../../components/Button/ButtonLink';
import DeckCard from '../../components/DeckCard/DeckCard';
import Skeleton from '../../components/Skeleton/Skeleton';
import TodayScheduleModal from '../../components/Classroom/TodayScheduleModal';
import styles from './DashboardHome.module.css';

const loadHome = async () => ({ summary: await backendApi.home() });
const loadGroups = () => backendApi.groups.list();
const onlineSnapshot = () => navigator.onLine;
const subscribeOnline = (notify) => {
  window.addEventListener('online', notify);
  window.addEventListener('offline', notify);
  return () => {
    window.removeEventListener('online', notify);
    window.removeEventListener('offline', notify);
  };
};
const errorCopy = 'دریافت اطلاعات انجام نشد. دوباره تلاش کنید.';

export default function DashboardHome() {
  const location = useLocation();
  const [params] = useSearchParams();
  const { data, loading, error, refresh } = useRemote(loadHome);
  const groupsRemote = useRemote(loadGroups);
  const online = useSyncExternalStore(subscribeOnline, onlineSnapshot);
  const [refreshingFrom, setRefreshingFrom] = useState(null);
  const [showSchedule, setShowSchedule] = useState(false);
  const [pointerSeen, setPointerSeen] = useState(() => localStorage.getItem('kooleh:onboarding:create-fab') === '1');
  const [scheduleHintSeen, setScheduleHintSeen] = useState(() => localStorage.getItem('kooleh:onboarding:today-schedule') === '1');
  const [guideDismissed, setGuideDismissed] = useState(() => localStorage.getItem('kooleh:onboarding:deck-guide') === '1');
  const openSchedule = () => {
    localStorage.setItem('kooleh:onboarding:today-schedule', '1');
    setScheduleHintSeen(true);
    setShowSchedule(true);
  };
  const refreshHome = () => { setRefreshingFrom(data); refresh(); };
  const home = data?.summary;
  useEffect(() => {
    const changed = () => { setRefreshingFrom(data); refresh(); };
    window.addEventListener('assignments:changed', changed);
    return () => window.removeEventListener('assignments:changed', changed);
  }, [data, refresh]);
  if (params.get('view') === 'discover' || params.get('search') || params.get('category')) {
    const next = new URLSearchParams(params); next.delete('view');
    if (params.get('view') === 'discover') next.set('visibility', 'public');
    return <Navigate to={`/decks?${next}`} replace />;
  }
  if (error?.status === 401 || groupsRemote.error?.status === 401) return <Navigate to="/login" replace />;
  const groups = rows(groupsRemote.data).filter((item) => item.is_member);
  const refreshing = Boolean(data && data === refreshingFrom && !error);
  const denied = error?.status === 403;
  const create = { to: '/deck/new', state: { backgroundLocation: location } };
  const dismissPointer = () => { localStorage.setItem('kooleh:onboarding:create-fab', '1'); setPointerSeen(true); };
  const dismissGuide = () => { localStorage.setItem('kooleh:onboarding:deck-guide', '1'); setGuideDismissed(true); };
  const retryAll = () => { refreshHome(); groupsRemote.refresh(); };
  return <div className={styles.container} dir="rtl">
    {!online && <div className={styles.offline}><span role="status">اتصال قطع است</span><Button variant="outline" size="sm" fullWidth={false} onClick={retryAll}>تلاش دوباره</Button></div>}
    <div aria-live="polite" className={refreshing ? styles.refreshing : styles.visuallyHidden}>{refreshing ? 'در حال به‌روزرسانی اطلاعات…' : ''}</div>
    {loading ? <>
      <p role="status" className={styles.visuallyHidden}>در حال دریافت اطلاعات خانه…</p>
      <div className={styles.dashboardGrid}>
        <div className={styles.mainColumn}>
          <section aria-busy="true" aria-label="دسته‌ها" className={styles.panel}><h2>دسته‌ها</h2><Skeleton /><Skeleton /></section>
        </div>
        <aside className={styles.sidebar}>
          <section aria-busy="true" className={styles.panel}><h2>کارهای پیش رو</h2><Skeleton /></section>
        </aside>
      </div>
    </> : denied || (error && !home) ? <div className={styles.panel}><RequestError error={error} onRetry={retryAll} /></div> : home && <>
      <div className={styles.dashboardGrid}>
        <div className={styles.mainColumn}>
          <section aria-label="دسته‌ها">
            {!home.decks?.length ? <div className={styles.emptyState}>
              <p>هنوز دسته‌ای نداری. به یک کلاس بپیوند یا با دکمهٔ + پایین صفحه دستهٔ تازه بساز.</p>
              <div className={styles.inlineActions}><ButtonLink to="/groups">پیوستن به کلاس</ButtonLink><ButtonLink to="/decks?visibility=public">انتخاب از دسته‌ها</ButtonLink></div>
            </div> : <div className={styles.deckGrid}>{home.decks.map((deck) => <DeckCard key={deck.code} variant="dashboard" deck={deck} group={groups.find((item) => String(item.id) === String(deck.group))} onChange={refreshHome} />)}</div>}
          </section>
        </div>
        <aside className={styles.sidebar}>
          <UpcomingAssignments assignments={home.assignments || []} groups={groups} remote={groupsRemote} onOpenSchedule={openSchedule} showScheduleHint={!scheduleHintSeen} />
          {!guideDismissed && <FirstDeckGuide decks={home.decks || []} hasClass={groups.length > 0} onDismiss={dismissGuide} />}
        </aside>
      </div>
      {showSchedule && <TodayScheduleModal groups={groups} groupsLoading={groupsRemote.loading} groupsError={groupsRemote.error} onRetryGroups={groupsRemote.refresh} onClose={() => setShowSchedule(false)} />}
      <ButtonLink {...create} variant="primary" aria-label="ساخت دسته" title="ساخت دسته" className={styles.createFab} onClick={dismissPointer}><span aria-hidden="true">+</span></ButtonLink>
      {!pointerSeen && !home?.decks?.length && <svg aria-hidden="true" data-testid="onboarding-pointer" className={styles.onboardingPointer} viewBox="0 0 120 114" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M114 18 C 88 0, 62 7, 51 25 C 39 44, 53 57, 63 50 C 76 41, 60 25, 39 34 C 16 44, 8 76, 18 108" />
        <path d="M6 90 Q 13 102, 18 108 Q 24 101, 28 89" />
      </svg>}
    </>}
  </div>;
}
const guideSteps = [
  { key: 'class', title: 'کلاس بساز', hint: 'کلاس، جای دانش‌آموزهای توست.', cta: 'ساخت کلاس', to: '/groups?create=1' },
  { key: 'deck', title: 'دسته بساز', hint: 'دسته، مجموعه‌ای از کارت‌هاست.', cta: 'شروع ساخت دسته', to: '/deck/new' },
  { key: 'cards', title: 'کارت اضافه کن', hint: 'پرسش و پاسخ‌ها را وارد کن.', cta: 'افزودن کارت' },
  { key: 'publish', title: 'برای کلاس منتشر کن', hint: 'تا دانش‌آموزها دسته را ببینند.', cta: 'انتشار دسته برای کلاس' },
];
function FirstDeckGuide({ decks, hasClass, onDismiss }) {
  const guideDeck = decks.find((deck) => deck.group) || decks[0];
  const done = {
    class: hasClass,
    deck: decks.length > 0,
    cards: decks.some((deck) => (deck.card_count || 0) > 0),
    publish: decks.some((deck) => deck.publication_status === 'published'),
  };
  const completed = guideSteps.filter((step) => done[step.key]).length;
  if (completed === guideSteps.length) return null;
  const current = guideSteps.find((step) => !done[step.key])?.key;
  const deckLink = guideDeck ? `/deck/${guideDeck.code}/edit` : '/deck/new';
  const links = { class: '/groups?create=1', deck: '/deck/new', cards: guideDeck ? `${deckLink}?section=cards` : '/deck/new', publish: deckLink };
  return <section className={styles.guide} aria-labelledby="first-deck-guide-heading">
    <header className={styles.guideHeader}>
      <div>
        <h2 id="first-deck-guide-heading">از کجا شروع کنم؟</h2>
        <p>چهار قدم تا رساندن اولین دسته به کلاس.</p>
      </div>
      <button type="button" className={styles.guideDismiss} onClick={onDismiss} aria-label="بستن راهنمای شروع">×</button>
    </header>
    <div className={styles.guideProgress} role="progressbar" aria-label="پیشرفت راهنمای شروع" aria-valuemin={0} aria-valuemax={guideSteps.length} aria-valuenow={completed} aria-valuetext={`${completed} از ${guideSteps.length} قدم`}>
      <span style={{ width: `${(completed / guideSteps.length) * 100}%` }} />
    </div>
    <ol className={styles.guideSteps}>
      {guideSteps.map((step, index) => {
        const isDone = done[step.key];
        const isCurrent = step.key === current;
        return <li key={step.key} className={styles.guideStep} data-state={isDone ? 'done' : isCurrent ? 'current' : 'upcoming'} aria-current={isCurrent ? 'step' : undefined}>
          <span className={styles.guideNumber} aria-hidden="true">{isDone ? '✓' : (index + 1).toLocaleString('fa-IR')}</span>
          <div className={styles.guideText}>
            <strong>{step.title}</strong>
            <span>{isDone ? 'انجام شد' : step.hint}</span>
          </div>
          {!isDone && <ButtonLink to={links[step.key]} variant={isCurrent ? 'primary' : 'outline'} size="sm" className={styles.guideCta} aria-label={step.cta} title={step.cta}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
          </ButtonLink>}
        </li>;
      })}
    </ol>
  </section>;
}
function RequestError({ error, onRetry }) {
  const alert = useRef(null);
  useEffect(() => { alert.current?.focus(); }, [error]);
  const denied = error?.status === 403;
  return <div className={styles.requestError}>
    <p ref={alert} role="alert" tabIndex={-1}>{denied ? 'دسترسی شما تغییر کرده' : errorCopy}</p>
    <Button size="sm" variant="outline" fullWidth={false} onClick={onRetry}>{denied ? 'بررسی دوباره' : 'تلاش دوباره'}</Button>
  </div>;
}
function UpcomingAssignments({ assignments, groups, remote, onOpenSchedule, showScheduleHint }) {
  const [pending, setPending] = useState(() => new Set());
  const [completed, setCompleted] = useState(() => new Set());
  const [actionError, setActionError] = useState('');
  const markDone = async (event, item) => {
    event.preventDefault();
    event.stopPropagation();
    setPending((current) => new Set(current).add(item.id));
    setActionError('');
    try {
      await backendApi.assignments.progress(item.id, true);
      setCompleted((current) => new Set(current).add(item.id));
      window.setTimeout(assignmentsChanged, 450);
    } catch {
      setActionError('ثبت انجام کار انجام نشد. دوباره تلاش کنید.');
    } finally {
      setPending((current) => { const next = new Set(current); next.delete(item.id); return next; });
    }
  };
  const open = assignments.map((item) => {
    const group = groups.find((entry) => String(entry.id) === String(item.group));
    const legacy = item.ends_at && !item.due_date ? legacyDeadlineParts(item.ends_at, group?.timezone) : null;
    const date = item.due_date || legacy?.date;
    const deadline = date ? `${date}T${item.due_time || legacy?.time || '23:59:59'}` : '';
    return { item, group, date, deadline };
  }).filter(({ item }) => item.personal_status !== 'done');
  const dated = open.filter(({ date }) => Boolean(date)).sort((first, second) => first.deadline.localeCompare(second.deadline)).slice(0, 3);
  const undated = open.filter(({ date }) => !date).slice(0, 3);
  const openCount = open.filter(({ item }) => !completed.has(item.id)).length;
  const task = ({ item, group }) => {
    const timezone = group?.timezone || 'Asia/Tehran';
    const due = item.due_date || group || !item.ends_at ? assignmentDueInfo(item, timezone) : null;
    const dueUnknown = Boolean(item.ends_at && !item.due_date && !group);
    const isToday = Boolean(due?.dateKey && due.dateKey === todayInZone(timezone));
    const hasStatus = Object.hasOwn(personalStatusLabels, item.personal_status);
    const isCompleted = completed.has(item.id);
    return <li key={item.id} className={isCompleted ? styles.taskCompleted : undefined}>
      <Link className={styles.task} to={item.group ? `/assignments?group=${item.group}` : '/assignments'} data-status={hasStatus ? item.personal_status : undefined}>
        <span className={styles.taskDate} data-today={isToday} data-overdue={item.personal_status === 'overdue'} aria-hidden="true">
          {due ? <>
            <span className={styles.taskWeekday}>{isToday ? 'امروز' : due.weekday}</span>
            <span className={styles.taskDay}>{due.day}</span>
            <span className={styles.taskMonth}>{due.month}</span>
            {due.time && <span className={styles.taskTime}>{due.time}</span>}
          </> : <span className={styles.taskNoDate}>{dueUnknown ? 'نامشخص' : 'بدون موعد'}</span>}
        </span>
        <span className={styles.taskBody}>
          <strong className={styles.taskTitle}>{item.title}</strong>
          {due ? <time className={styles.visuallyHidden} dateTime={due.dateKey}>{isToday ? 'امروز، ' : ''}موعد: {due.label}</time> : <span className={styles.visuallyHidden}>{dueUnknown ? 'موعد نامشخص است؛ اطلاعات کلاس دریافت نشد.' : 'بدون موعد'}</span>}
          {(item.group_name || group?.name) && <span className={styles.taskMeta}>{item.group_name || group?.name}</span>}
          {isCompleted ? <span className={styles.taskStatus} data-status="done"><span aria-hidden="true">✓</span> انجام‌شده</span> : hasStatus && <span className={styles.taskStatus} data-status={item.personal_status}><span aria-hidden="true">{item.personal_status === 'overdue' ? '!' : '○'}</span> {personalStatusLabels[item.personal_status]}</span>}
        </span>
        <svg className={styles.taskChevron} aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6" /></svg>
      </Link>
      {!isCompleted && <Button className={styles.markDone} variant="outline" size="sm" fullWidth={false} disabled={pending.has(item.id)} loading={pending.has(item.id)} loadingText="در حال ثبت…" aria-label={`انجام شد: ${item.title}`} title="انجام شد" onClick={(event) => markDone(event, item)}><span aria-hidden="true">✓</span></Button>}
    </li>;
  };
  return <section className={styles.panel} aria-labelledby="assignments-heading">
    <header className={styles.panelHeader}>
      <h2 id="assignments-heading">کارهای پیش رو <span className={styles.taskCount}>({openCount.toLocaleString('fa-IR')})</span></h2>
      <div className={styles.panelTools}>
        <div className={styles.scheduleWrap}>
          <Button variant="outline" size="sm" fullWidth={false} onClick={onOpenSchedule} className={styles.scheduleButton} aria-label="برنامهٔ امروز" title="برنامهٔ امروز">
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></svg>
          </Button>
          {showScheduleHint && <span className={styles.scheduleHint} role="note">برنامهٔ امروز</span>}
        </div>
      </div>
    </header>
    {remote.error && <div className={styles.requestError}>
      <p role="alert">{errorCopy}</p>
      <Button size="sm" variant="outline" fullWidth={false} onClick={remote.refresh}>تلاش دوباره</Button>
    </div>}
    {actionError && <p role="alert" className={styles.actionError}>{actionError}</p>}
    {open.length ? <>
      {dated.length > 0 && <ul className={styles.taskList}>{dated.map(task)}</ul>}
      {undated.length > 0 && <div className={styles.undatedGroup}>
        <h3 className={styles.groupTitle}>بدون موعد</h3>
        <ul className={styles.taskList}>{undated.map(task)}</ul>
      </div>}
    </> : <div className={styles.tasksEmpty}>
      <p>کاری برای انجام نداری.</p>
    </div>}
  </section>;
}
