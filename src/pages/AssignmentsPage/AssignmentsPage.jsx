import { useState, useEffect, useCallback, useRef, useContext } from 'react';
import { useSearchParams } from 'react-router-dom';
import PublicationActions from '../../components/PublicationActions/PublicationActions';
import Pagination from '../../components/Pagination/Pagination';
import { allPages, pageNumber, pageSize, rows } from '../../utils/pagination';
import { errorMessage, publicationLabel } from '../../utils/errors';
import { backendApi } from '../../services/backendApi';
import { useRemote } from '../../hooks/useRemote';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import Button from '../../components/Button/Button';
import ButtonLink from '../../components/Button/ButtonLink';
import { AuthContext } from '../../contexts/auth-context';
import { canManageAssignment, canModerate, contentStatus } from '../../utils/access';
import { assignmentDueInfo, assignmentKinds, personalStatusLabels, todayInZone } from '../../utils/assignmentForm';
import { assignmentsChanged } from '../../state/assignments';
import AssignmentEditor from './AssignmentEditor';
import styles from './AssignmentsPage.module.css';

export default function AssignmentsPage({ fixedGroup, onAccessLost }) {
  const [params] = useSearchParams();
  const { user } = useContext(AuthContext);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [persistentNotice, setPersistentNotice] = useState('');
  // Query/account changes dispose pending UI work and any open editor.
  return <AssignmentsWorkspace key={`${user?.username || ''}:${fixedGroup?.id || ''}:${params.toString()}`}
    fixedGroup={fixedGroup} user={user} onAccessLost={onAccessLost} filtersOpen={filtersOpen} onFiltersOpenChange={setFiltersOpen}
    notice={persistentNotice} setNotice={setPersistentNotice} />;
}

function AssignmentsWorkspace({ fixedGroup, user, onAccessLost, filtersOpen, onFiltersOpenChange, notice, setNotice }) {
  const [params, setParams] = useSearchParams();
  const isMobile = useMediaQuery('(max-width: 600px)');
  const groupFilter = fixedGroup ? String(fixedGroup.id) : params.get('group') || '';
  const subjectFilter = params.get('subject') || '';
  const kindFilter = Object.hasOwn(assignmentKinds, params.get('kind')) ? params.get('kind') : '';
  const publication = ['published', 'pending', 'draft', 'rejected'].includes(params.get('publication_status')) ? params.get('publication_status') : 'published';
  const personalFilter = publication === 'published' && Object.hasOwn(personalStatusLabels, params.get('status')) ? params.get('status') : '';
  const page = pageNumber(params.get('page'));
  const size = pageSize(params.get('page_size'));
  const [pageData, setPageData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionLoading, setActionLoading] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [editor, setEditor] = useState(null);
  const [celebratingId, setCelebratingId] = useState(null);
  const celebrateTimer = useRef(null);
  const actionLock = useRef(false);
  const requestVersion = useRef(0);
  const alive = useRef(true);
  const loadGroups = useCallback(() => fixedGroup ? Promise.resolve([fixedGroup]) : allPages(backendApi.groups.list), [fixedGroup]);
  const { data: groupData, loading: groupsLoading, error: groupsError, refresh: retryGroups } = useRemote(loadGroups);
  const groups = (groupData || []).filter((group) => group.is_member);
  const loadSubjects = useCallback(() => allPages(backendApi.subjects.list, groupFilter ? { group: groupFilter } : {}), [groupFilter]);
  const { data: subjects, loading: subjectsLoading, error: subjectsError, refresh: retrySubjects } = useRemote(loadSubjects);
  const busy = Boolean(actionLoading);

  const changeFilters = (changes) => {
    const next = new URLSearchParams(params);
    next.delete('page');
    if (Object.hasOwn(changes, 'group')) next.delete('subject');
    if (changes.publication_status && changes.publication_status !== 'published') next.delete('status');
    Object.entries(changes).forEach(([name, value]) => { if (value) next.set(name, value); else next.delete(name); });
    if (next.toString() === params.toString()) return false;
    setParams(next);
    return true;
  };
  const fetchAssignments = useCallback(async () => {
    if (!alive.current) return;
    const version = ++requestVersion.current;
    setLoading(true); setError(null);
    try {
      const data = await backendApi.assignments.list({ page, page_size: size, group: groupFilter, subject: subjectFilter,
        kind: kindFilter, publication_status: publication, status: personalFilter });
      if (!alive.current || version !== requestVersion.current) return;
      setPageData(data);
      if (!rows(data).length && page > 1 && !Array.isArray(data)) {
        const next = new URLSearchParams(params);
        next.set('page', String(Math.max(1, Math.ceil(data.count / size))));
        setParams(next, { replace: true });
      }
    } catch (failure) {
      if (!alive.current || version !== requestVersion.current) return;
      if (page > 1 && failure.status === 404 && /invalid page/i.test(failure.message || '')) {
        const next = new URLSearchParams(params); next.delete('page'); setParams(next, { replace: true }); return;
      }
      setError(failure); setPageData(null);
      if (fixedGroup && [403, 404].includes(failure.status) && !/invalid page/i.test(failure.message || '')) onAccessLost?.();
    } finally {
      if (alive.current && version === requestVersion.current) setLoading(false);
    }
  }, [page, size, groupFilter, subjectFilter, kindFilter, publication, personalFilter, params, setParams, fixedGroup, onAccessLost]);

  useEffect(() => {
    alive.current = true;
    let active = true;
    Promise.resolve().then(() => { if (active) fetchAssignments(); });
    return () => { active = false; alive.current = false; requestVersion.current += 1; clearTimeout(celebrateTimer.current); };
  }, [fetchAssignments]);

  const handleAccessLost = (failure) => {
    setEditor(null); setPageData(null); setError(failure || { status: 403 }); retryGroups(); onAccessLost?.();
  };
  const perform = async (task, action) => {
    const group = groups.find((item) => String(item.id) === String(task.group));
    if (actionLock.current || !group?.is_member || !user) return;
    if (action === 'delete' && !window.confirm(`«${task.title}» حذف شود؟`)) return;
    actionLock.current = true; setActionLoading({ id: task.id, action }); setActionError(null); setNotice('');
    const markingDone = action === 'progress' && task.personal_status !== 'done';
    try {
      if (action === 'progress') {
        if (contentStatus(task) !== 'published') return;
        await backendApi.assignments.progress(task.id, task.personal_status !== 'done');
      } else if (action === 'delete') {
        if (!canModerate(task, group) && !canManageAssignment(task, user, group)) return;
        await backendApi.assignments.destroy(task.id);
      }
      assignmentsChanged();
      if (!alive.current) return;
      setNotice(action === 'delete' ? 'کار کلاس حذف شد.' : markingDone ? 'آفرین! این کار انجام شد ✨' : 'کار به انجام‌نشده برگشت.');
      if (markingDone) {
        setCelebratingId(task.id);
        clearTimeout(celebrateTimer.current);
        celebrateTimer.current = setTimeout(() => { if (alive.current) setCelebratingId(null); }, 1400);
      }
      // Re-read server status, order and pagination; never infer overdue in the browser.
      await fetchAssignments();
    } catch (failure) {
      if (!alive.current) return;
      setActionError({ id: task.id, failure });
      if ([403, 404].includes(failure.status)) handleAccessLost(failure);
    } finally {
      actionLock.current = false;
      if (alive.current) setActionLoading(null);
    }
  };
  const closeEditor = useCallback(() => setEditor(null), []);
  const saved = (task) => {
    const created = !editor?.task;
    setEditor(null); setNotice(created && task?.id && contentStatus(task) === 'draft'
      ? 'پیش‌نویس ذخیره شد؛ برای دیده‌شدن در کلاس، آن را منتشر کنید.'
      : 'کار ذخیره شد.');
    if (created && task?.id) {
      const changed = changeFilters({ group: String(task.group), subject: '', kind: '', status: '', publication_status: contentStatus(task) });
      if (!changed) fetchAssignments();
    } else fetchAssignments();
  };

  const taskRows = rows(pageData);
  const total = pageData && !Array.isArray(pageData) ? pageData.count : taskRows.length;
  const publishedView = publication === 'published';
  const doneOnPage = taskRows.filter((task) => task.personal_status === 'done').length;
  const pageTaskCount = taskRows.length;
  const progressPercent = pageTaskCount ? Math.round((doneOnPage / pageTaskCount) * 100) : 0;
  const allDone = pageTaskCount > 0 && doneOnPage === pageTaskCount;
  const partialPage = total > pageTaskCount;
  const heroMessage = allDone
    ? 'آفرین! همهٔ کارهای این صفحه انجام شده 🎉'
    : doneOnPage === 0 ? 'شروع کن؛ اولین قدم همیشه سخت‌ترینه!'
      : 'خوب پیش می‌ری، ادامه بده!';
  const ringCircumference = 2 * Math.PI * 30;
  const activeFilters = [];
  if (!fixedGroup && groupFilter) activeFilters.push({ key: 'group', label: 'کلاس', value: groups.find((group) => String(group.id) === groupFilter)?.name || 'کلاس انتخاب‌شده' });
  if (subjectFilter) activeFilters.push({ key: 'subject', label: 'درس', value: subjects?.find((subject) => String(subject.id) === subjectFilter)?.name || 'درس انتخاب‌شده' });
  if (kindFilter) activeFilters.push({ key: 'kind', label: 'نوع کار', value: assignmentKinds[kindFilter] });
  if (publication === 'published') {
    if (personalFilter) activeFilters.push({ key: 'status', label: 'وضعیت من', value: personalStatusLabels[personalFilter] });
  } else if (publication !== 'pending') {
    activeFilters.push({ key: 'publication_status', label: 'وضعیت انتشار', value: publicationLabel(publication) });
  }
  const hasFilters = activeFilters.length > 0;
  const filtersExpanded = !isMobile || filtersOpen;
  const noGroups = !groupsLoading && !groupsError && !groups.length;
  const showPageSize = Boolean(pageData) && !Array.isArray(pageData) && total > 20;
  const clearFilters = () => changeFilters({ group: '', subject: '', kind: '', status: '', publication_status: publication === 'published' ? 'published' : 'pending' });
  const removeFilter = (key) => changeFilters(key === 'publication_status' ? { publication_status: 'pending' } : { [key]: '' });
  const scopeSubject = subjectFilter ? subjects?.find((subject) => String(subject.id) === subjectFilter) : null;
  const scopeGroup = groups.find((group) => String(group.id) === (groupFilter || (scopeSubject ? String(scopeSubject.group) : '')));
  const scopeOnly = publication === 'published' && hasFilters && activeFilters.every((filter) => ['group', 'subject'].includes(filter.key));
  let emptyScope = null;
  if (scopeOnly && scopeGroup?.is_member) {
    if (subjectFilter && scopeSubject) emptyScope = { kind: 'subject', label: 'درس', name: scopeSubject.name };
    else if (!subjectFilter && groupFilter && scopeGroup) emptyScope = { kind: 'group', label: 'کلاس', name: scopeGroup.name };
  }
  const createForScope = () => {
    setNotice('');
    setEditor({ task: null, group: scopeGroup ? String(scopeGroup.id) : '', subject: subjectFilter && scopeSubject ? String(scopeSubject.id) : '' });
  };
  const filterToggleLabel = activeFilters.length
    ? `فیلترها (${activeFilters.length.toLocaleString('fa-IR')})`
    : 'فیلترها';

  return <section className={styles.container} dir="rtl" aria-labelledby="assignments-heading">
    <h2 id="assignments-heading" className={styles.srOnly}>کارهای کلاس</h2>
    <div className={styles.viewBar}>
      <div className={styles.tabs} aria-label="نمای کارها">
        <button type="button" className={`${styles.tab} ${publication === 'published' ? styles.activeTab : ''}`} aria-pressed={publication === 'published'} onClick={() => changeFilters({ publication_status: 'published' })}>کارهای منتشرشده</button>
        <button type="button" className={`${styles.tab} ${publication !== 'published' ? styles.activeTab : ''}`} aria-pressed={publication !== 'published'} onClick={() => changeFilters({ publication_status: 'pending' })}>پیش‌نویس‌ها و پیشنهادها</button>
      </div>
      <div className={styles.viewMeta}>
        {!loading && !error && total > 0 && <p className={styles.count} aria-live="polite">{total.toLocaleString('fa-IR')} کار</p>}
        <Button size="sm" fullWidth={false} className={styles.newButton} disabled={busy || groupsLoading || Boolean(groupsError) || !groups.length} onClick={() => { setNotice(''); setEditor({ task: null }); }}>
          <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
          کار جدید
        </Button>
      </div>
    </div>

    {isMobile && <div className={styles.filterBar}>
      <button type="button" className={styles.filterToggle} aria-expanded={filtersOpen} aria-controls="assignment-filters" onClick={() => onFiltersOpenChange(!filtersOpen)}>
        <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 5h18l-7 8v6l-4 2v-8Z" /></svg>
        <span>{filterToggleLabel}</span>
        <svg className={styles.filterChevron} aria-hidden="true" data-open={filtersOpen} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {!filtersOpen && activeFilters.length > 0 && taskRows.length > 0 && <ul className={styles.chips} aria-label="فیلترهای فعال">
        {activeFilters.map((filter) => <li key={filter.key} className={styles.chip}>
          <span>{filter.label}: {filter.value}</span>
          <button type="button" className={styles.chipRemove} aria-label={`حذف فیلتر ${filter.label}: ${filter.value}`} onClick={() => removeFilter(filter.key)}>×</button>
        </li>)}
      </ul>}
    </div>}

    {publishedView && !loading && !error && pageTaskCount > 0 && <section className={styles.hero} data-complete={allDone} aria-label="پیشرفت کارها">
      <div className={styles.heroRing} aria-hidden="true">
        <svg viewBox="0 0 72 72" width="72" height="72">
          <circle className={styles.heroRingTrack} cx="36" cy="36" r="30" />
          <circle className={styles.heroRingValue} cx="36" cy="36" r="30"
            style={{ strokeDasharray: ringCircumference, strokeDashoffset: ringCircumference * (1 - progressPercent / 100) }} />
        </svg>
        <span className={styles.heroPercent}>{allDone ? '✓' : `${progressPercent.toLocaleString('fa-IR')}٪`}</span>
      </div>
      <div className={styles.heroText}>
        <p className={styles.heroTitle}>{doneOnPage.toLocaleString('fa-IR')} از {pageTaskCount.toLocaleString('fa-IR')} کار انجام شده</p>
        <p className={styles.heroHint}>{heroMessage}{partialPage ? ' (این صفحه)' : ''}</p>
      </div>
    </section>}

    {filtersExpanded && <fieldset id="assignment-filters" className={styles.filters} disabled={busy}>
      <legend className={styles.srOnly}>فیلتر کارهای کلاس</legend>
      <div className={styles.filterGrid}>
        {!fixedGroup && <label className={styles.filter}><span className={styles.srOnly}>کلاس</span><select value={groupFilter} disabled={groupsLoading || Boolean(groupsError)} onChange={(event) => changeFilters({ group: event.target.value })}>
          <option value="">همهٔ کلاس‌ها</option>
          {groupFilter && !groups.some((group) => String(group.id) === groupFilter) && <option value={groupFilter}>کلاس انتخاب‌شده</option>}
          {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
        </select></label>}
        <label className={styles.filter}><span className={styles.srOnly}>درس</span><select value={subjectFilter} disabled={subjectsLoading || Boolean(subjectsError)} onChange={(event) => changeFilters({ subject: event.target.value })}>
          <option value="">همهٔ درس‌ها</option>
          {subjectFilter && !subjects?.some((subject) => String(subject.id) === subjectFilter) && <option value={subjectFilter}>درس انتخاب‌شده</option>}
          {(subjects || []).map((subject) => <option key={subject.id} value={subject.id}>{subject.name}{!groupFilter ? ` — ${groups.find((group) => group.id === subject.group)?.name || 'کلاس'}` : ''}{subject.is_archived ? ' (بایگانی)' : ''}</option>)}
        </select></label>
        <label className={styles.filter}><span className={styles.srOnly}>نوع کار</span><select value={kindFilter} onChange={(event) => changeFilters({ kind: event.target.value })}><option value="">همهٔ انواع</option>{Object.entries(assignmentKinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        {publication === 'published' ? <label className={styles.filter}><span className={styles.srOnly}>وضعیت من</span><select value={personalFilter} onChange={(event) => changeFilters({ status: event.target.value })}><option value="">همهٔ وضعیت‌ها</option>{Object.entries(personalStatusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label> : <label className={styles.filter}><span className={styles.srOnly}>وضعیت انتشار</span><select value={publication} onChange={(event) => changeFilters({ publication_status: event.target.value })}>{['draft', 'pending', 'rejected'].map((value) => <option key={value} value={value}>{publicationLabel(value)}</option>)}</select></label>}
      </div>
      {hasFilters && taskRows.length > 0 && <div className={styles.filterFoot}>
        <button type="button" className={styles.clearFilters} onClick={clearFilters}>پاک کردن فیلترها</button>
      </div>}
    </fieldset>}

    {filtersExpanded && (groupsLoading || subjectsLoading) && <p role="status" className={styles.hint}>در حال آماده‌سازی فیلترها…</p>}
    {(groupsError || subjectsError) && <div role="alert" className={styles.errorBox}>{errorMessage(groupsError || subjectsError)}<Button size="sm" fullWidth={false} disabled={busy} onClick={() => { retryGroups(); retrySubjects(); }}>دریافت دوبارهٔ فیلترها</Button></div>}
    {notice && <p role="status" className={styles.notice}>{notice}</p>}
    {actionError && <p role="alert" className={styles.errorBox}>{errorMessage(actionError.failure)} وضعیت قبلی حفظ شده است؛ می‌توانید دوباره تلاش کنید.</p>}

    {loading ? <AssignmentListSkeleton /> : error ? <div role="alert" className={styles.errorBox}>
      {errorMessage(error)}
      <Button fullWidth={false} disabled={busy} onClick={fetchAssignments}>تلاش دوباره</Button>
      {page > 1 && <Button fullWidth={false} variant="outline" disabled={busy} onClick={() => changeFilters({})}>رفتن به صفحهٔ اول</Button>}
    </div> : <>
      {!taskRows.length ? <EmptyAssignments publication={publication} hasFilters={hasFilters} noGroups={noGroups} fixedGroup={fixedGroup}
        activeFilters={activeFilters} emptyScope={emptyScope} onClearFilters={clearFilters} onRemoveFilter={removeFilter}
        onCreate={createForScope} onCreateFixedGroup={() => { setNotice(''); setEditor({ task: null }); }} /> : <div className={styles.list}>
        {taskRows.map((task) => {
          const group = groups.find((item) => String(item.id) === String(task.group));
          const subject = subjects?.find((item) => item.id === task.subject);
          const published = contentStatus(task) === 'published';
          const manageable = group?.is_member && user && (canModerate(task, group) || canManageAssignment(task, user, group));
          const timezone = group?.timezone || 'Asia/Tehran';
          const due = task.due_date || group || !task.ends_at ? assignmentDueInfo(task, timezone) : null;
          const dueUnknown = Boolean(task.ends_at && !task.due_date && !group);
          const isToday = Boolean(due?.dateKey && due.dateKey === todayInZone(timezone));
          const personal = personalStatusLabels[task.personal_status];
          const showPublication = !published || task.approved_at || task.last_edited_by || task.rejection_reason;
          return <article key={task.id} className={styles.item} data-status={task.personal_status || undefined} data-celebrate={celebratingId === task.id ? 'true' : undefined} aria-labelledby={`assignment-${task.id}-title`}>
            {celebratingId === task.id && <span className={styles.confetti} aria-hidden="true">
              {Array.from({ length: 12 }, (_, index) => <i key={index} style={{ '--angle': `${index * 30}deg`, '--delay': `${(index % 3) * 30}ms` }} />)}
            </span>}
            <div className={styles.due} data-overdue={published && task.personal_status === 'overdue'} data-today={isToday} aria-hidden="true">
              {due ? <>
                <span className={styles.dueWeekday}>{isToday ? 'امروز' : due.weekday}</span>
                <span className={styles.dueDay}>{due.day}</span>
                <span className={styles.dueMonth}>{due.month}</span>
                {due.time && <span className={styles.dueTime}>{due.time}</span>}
              </> : <span className={styles.dueNone}>{dueUnknown ? 'نامشخص' : 'بدون موعد'}</span>}
            </div>
            <div className={styles.body}>
              <div className={styles.titleRow}>
                <h3 id={`assignment-${task.id}-title`}>{task.title}</h3>
                {published && personal && ['overdue', 'done'].includes(task.personal_status) && <span className={styles.status} data-status={task.personal_status}>
                  <span aria-hidden="true">{task.personal_status === 'done' ? '✓' : '!'}</span>
                  <span className={styles.srOnly}>وضعیت من: </span>{personal}
                </span>}
                <span className={styles.kind}>{assignmentKinds[task.kind] || 'تکلیف'}</span>
              </div>
              {due ? <time className={styles.srOnly} dateTime={due.dateKey}>{isToday ? 'امروز، ' : ''}موعد: {due.label}</time> : <span className={styles.srOnly}>{dueUnknown ? 'موعد نامشخص است؛ اطلاعات کلاس دریافت نشد.' : 'بدون موعد'}</span>}
              {published && personal && !['overdue', 'done'].includes(task.personal_status) && <span className={styles.srOnly}>وضعیت من: {personal}</span>}
              {(group || subject) && <div className={styles.context}>
                {group && <span>{group.name}</span>}
                {subject && <span>درس {subject.name}</span>}
              </div>}
              {task.description && <details className={styles.descriptionDetails}>
                <summary className={styles.description}>{task.description}</summary>
              </details>}
            </div>
            <fieldset className={styles.itemActions} disabled={busy}>
              <legend className={styles.srOnly}>عملیات {task.title}</legend>
              {published && group?.is_member && personal && <Button size="sm" fullWidth={false} variant={task.personal_status === 'done' ? 'outline' : 'primary'} className={styles.doneButton}
                aria-label={`${task.personal_status === 'done' ? 'بازگرداندن به انجام‌نشده' : 'علامت‌گذاری انجام‌شده'}: ${task.title}`}
                loading={actionLoading?.id === task.id && actionLoading.action === 'progress'} onClick={() => perform(task, 'progress')}>
                <span className={styles.buttonLabel}>
                  {task.personal_status === 'done'
                    ? <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7v6h6" /><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13" /></svg>
                    : <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 5 5L20 7" /></svg>}
                  {task.personal_status === 'done' ? 'برگرداندن' : 'انجام دادم'}
                </span>
              </Button>}
              {manageable && <details className={styles.moreActions}>
                <summary aria-label={`عملیات بیشتر برای ${task.title}`} title="عملیات بیشتر"><span aria-hidden="true">⋯</span><span className={styles.srOnly}>عملیات بیشتر</span></summary>
                <div className={styles.moreActionsMenu}>
                  <Button size="sm" fullWidth={false} variant="outline" onClick={() => setEditor({ task })}>ویرایش</Button>
                  <Button size="sm" fullWidth={false} variant="outline" className={styles.deleteButton} loading={actionLoading?.id === task.id && actionLoading.action === 'delete'} onClick={() => perform(task, 'delete')}>حذف</Button>
                </div>
              </details>}
            </fieldset>
            {showPublication && <details className={styles.publicationSlot}>
              <summary>جزئیات و انتشار</summary>
              <PublicationActions content={task} resource="assignments" group={group} disabled={busy} onChange={fetchAssignments}
                onBusyChange={(value) => { actionLock.current = value; setActionLoading(value ? { id: task.id, action: 'publication' } : null); }} onAccessLost={handleAccessLost} />
            </details>}
          </article>;
        })}
      </div>}
      {(taskRows.length > 0 || showPageSize) && <footer className={styles.listFooter}>
        {showPageSize && <label className={styles.pageSize}>تعداد در صفحه<select value={size} disabled={busy} onChange={(event) => changeFilters({ page_size: event.target.value })}>{[...new Set([20, 50, 100, size])].sort((a, b) => a - b).map((value) => <option key={value} value={value}>{value.toLocaleString('fa-IR')}</option>)}</select></label>}
        <Pagination data={pageData} page={page} disabled={busy} onChange={(value) => { const next = new URLSearchParams(params); next.set('page', String(value)); setParams(next); }} />
      </footer>}
    </>}
    {editor && <AssignmentEditor task={editor.task} groups={groups} initialGroup={editor.group || groupFilter || (groups.length === 1 ? groups[0].id : '')}
      initialSubject={editor.subject || ''} onClose={closeEditor} onSaved={saved} onAccessLost={handleAccessLost} />}
  </section>;
}

function AssignmentListSkeleton() {
  return <>
    <p role="status" className={styles.srOnly}>در حال دریافت کارهای کلاس…</p>
    <div className={styles.skeleton} aria-hidden="true">
      {[0, 1, 2].map((row) => <div key={row} className={styles.skeletonItem}>
        <span className={styles.skeletonDue} />
        <div className={styles.skeletonBody}><span /><span /><span /></div>
      </div>)}
    </div>
  </>;
}

function EmptyAssignments({ publication, hasFilters, noGroups, fixedGroup, activeFilters, emptyScope, onClearFilters, onRemoveFilter, onCreate, onCreateFixedGroup }) {
  if (noGroups) return <div className={styles.empty}>
    <strong>هنوز در کلاسی نیستی.</strong>
    <p>با پیوستن به کلاس، کارهای معلم را همین‌جا می‌بینی.</p>
    <ButtonLink to="/groups" variant="primary">پیوستن به کلاس</ButtonLink>
  </div>;
  if (hasFilters) return <div className={styles.empty}>
    <strong>{emptyScope ? `برای ${emptyScope.label} «${emptyScope.name}» کاری ثبت نشده.` : 'کاری با این فیلترها پیدا نشد.'}</strong>
    <p>{emptyScope ? 'اولین کار را ثبت کن؛ بعد از انتشار همین‌جا نمایش داده می‌شود.' : 'فیلترها را پاک کن یا محدودهٔ دیگری را ببین.'}</p>
    {activeFilters.length > 0 && <ul className={styles.chips} aria-label="فیلترهای فعال">
      {activeFilters.map((filter) => <li key={filter.key} className={styles.chip}>
        <span>{filter.label}: {filter.value}</span>
        <button type="button" className={styles.chipRemove} aria-label={`حذف فیلتر ${filter.label}: ${filter.value}`} onClick={() => onRemoveFilter(filter.key)}>×</button>
      </li>)}
    </ul>}
    <div className={styles.emptyActions}>
      {emptyScope && <Button size="sm" fullWidth={false} onClick={onCreate}>کار جدید برای این {emptyScope.kind === 'subject' ? 'درس' : 'کلاس'}</Button>}
      <Button size="sm" fullWidth={false} variant={emptyScope ? 'outline' : 'primary'} onClick={onClearFilters}>پاک کردن فیلترها</Button>
    </div>
  </div>;
  const proposals = publication !== 'published';
  return <div className={styles.empty}>
    <strong>{proposals ? `کاری با وضعیت «${publicationLabel(publication)}» نیست.` : fixedGroup ? 'برای این کلاس کاری ثبت نشده.' : 'هنوز کاری ثبت نشده.'}</strong>
    <p>{proposals ? 'پیشنهادها و پیش‌نویس‌ها بعد از ثبت همین‌جا نمایش داده می‌شوند.' : 'کارهای تازه بعد از انتشار همین‌جا نمایش داده می‌شوند.'}</p>
    {!proposals && fixedGroup && <div className={styles.emptyActions}>
      <Button size="sm" fullWidth={false} onClick={onCreateFixedGroup}>کار جدید برای این کلاس</Button>
    </div>}
  </div>;
}
