import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { AuthContext } from '../../src/contexts/auth-context';
import { backendApi } from '../../src/services/backendApi';
import { AuthProvider } from '../../src/contexts/AuthContext';
import { pendingInvite, rememberInvite } from '../../src/utils/destination';
import Account from '../../src/pages/Account/Account';
import Invite from '../../src/pages/Invite/Invite';
import Login from '../../src/pages/Login/Login';
import DecksPage from '../../src/pages/DecksPage/DecksPage';
import DeckEdit from '../../src/pages/DeckEdit/DeckEdit';
import DashboardHome from '../../src/pages/DashboardHome/DashboardHome';
import Study from '../../src/pages/Study/Study';
import PageHeader from '../../src/components/Layout/PageHeader';
import Sidebar from '../../src/components/Layout/Sidebar';
import BottomNav from '../../src/components/Layout/BottomNav';
import { ThemeContext } from '../../src/contexts/theme-context';
import PublicationActions from '../../src/components/PublicationActions/PublicationActions';
import InviteLinks from '../../src/components/InviteLinks/InviteLinks';
import GroupMembersModal from '../../src/components/GroupMembersModal/GroupMembersModal';
import ClassPage from '../../src/pages/ClassPage/ClassPage';
import GroupsPage from '../../src/pages/GroupsPage/GroupsPage';
import { ToastProvider } from '../../src/contexts/ToastContext';

vi.mock('../../src/services/backendApi', () => ({ backendApi: {
  auth: { register: vi.fn(), verifyEmail: vi.fn(), resendEmail: vi.fn(), token: vi.fn(), google: vi.fn() },
  profile: { me: vi.fn() }, home: vi.fn(), assignments: { progress: vi.fn() },
  inviteLinks: { preview: vi.fn(), accept: vi.fn() },
  groups: { list: vi.fn(), retrieve: vi.fn(), create: vi.fn(), day: vi.fn(), inviteLinks: vi.fn(), createInviteLink: vi.fn(), revokeInviteLink: vi.fn() },
  invitations: { list: vi.fn(), accept: vi.fn(), revoke: vi.fn() },
  categories: { list: vi.fn(), decks: vi.fn() }, subjects: { list: vi.fn() },
  flashcards: { list: vi.fn(), create: vi.fn(), bulkAdd: vi.fn(), partialUpdate: vi.fn() },
  decks: { list: vi.fn(), retrieve: vi.fn(), create: vi.fn(), partialUpdate: vi.fn(), submit: vi.fn(), publish: vi.fn(), reject: vi.fn(), toggleFollow: vi.fn(), reading: vi.fn() },
  study: { enrollment: vi.fn(), dueCards: vi.fn(), dueCardsByDeck: vi.fn() },
} }));
const token = 'a'.repeat(43);
const member = { id: 1, name: 'کلاس اول', current_role: 'member', is_member: true };
const manager = { ...member, current_role: 'admin' };
const deck = { code: 'ABC', title: 'دستهٔ آزمایشی', creator: 'student', visibility: 'class', group: 1, publication_status: 'draft', card_count: 0, categories: [] };
function Location() { const location = useLocation(); return <output data-testid="location">{location.pathname}{location.search}</output>; }
function mount(element, { path = '/', route = '*', auth = { token: 'access', user: { username: 'student' } } } = {}) {
  return render(<MemoryRouter initialEntries={[path]}><AuthContext.Provider value={auth}><ToastProvider><Routes><Route path={route} element={element} /><Route path="*" element={<Location />} /></Routes><Location /></ToastProvider></AuthContext.Provider></MemoryRouter>);
}
beforeEach(() => {
  vi.resetAllMocks();
  backendApi.profile.me.mockResolvedValue({ username: 'student', name: 'دانش‌آموز' });
  backendApi.groups.list.mockResolvedValue([member]);
  backendApi.groups.retrieve.mockResolvedValue(member);
  backendApi.subjects.list.mockResolvedValue({ count: 0, results: [], next: null });
  backendApi.categories.list.mockResolvedValue({ count: 0, results: [], next: null });
  backendApi.flashcards.list.mockResolvedValue({ count: 0, results: [], next: null });
});

describe('dashboard acceptance', () => {
  const home = { due_count: 42, review_count: 8, new_remaining: 7, assignments: [], decks: [] };
  const publishedDeck = { ...deck, creator: 'another-user', publication_status: 'published' };
  function openDashboard() {
    return render(<MemoryRouter><AuthContext.Provider value={{ user: { username: 'student' } }}><Routes>
      <Route path="/" element={<><PageHeader /><DashboardHome /></>} />
      <Route path="/study/:code?" element={<Study />} />
      <Route path="/deck/new" element={<p>مودال ساخت دسته</p>} />
    </Routes><Location /></AuthContext.Provider></MemoryRouter>);
  }
  beforeEach(() => {
    localStorage.clear();
    backendApi.home.mockResolvedValue(home);
    backendApi.groups.list.mockResolvedValue([]);
  });
  it('opens a deck review from the card and reloads home on return', async () => {
    const studyingDeck = { ...publishedDeck, is_studying: true };
    backendApi.home.mockResolvedValue({ ...home, decks: [studyingDeck] });
    backendApi.study.dueCardsByDeck.mockResolvedValue([]);
    openDashboard();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('خانه');
    await screen.findByRole('heading', { name: studyingDeck.title });
    await userEvent.click(screen.getByRole('button', { name: 'مرور' }));
    expect(screen.getByTestId('location').textContent).toBe('/study/ABC');
    await screen.findByText('کارتی برای مرور باقی نمانده');
    await userEvent.click(screen.getByRole('link', { name: 'بازگشت' }));
    await screen.findByRole('heading', { name: studyingDeck.title });
    expect(backendApi.home).toHaveBeenCalledTimes(2);
  });
  it('opens practice from the header link with no disabled review action', async () => {
    backendApi.home.mockResolvedValue({ ...home, due_count: 0, new_remaining: 0 });
    backendApi.decks.list.mockResolvedValue([{ ...publishedDeck, is_following: true }]);
    backendApi.decks.reading.mockResolvedValue([{ id: 1, position: 0, front: 'پرسش تمرینی', back: 'پاسخ تمرینی' }]);
    openDashboard();
    const practice = await screen.findByRole('link', { name: 'مرور آزاد' });
    expect(practice.getAttribute('href')).toBe('/study?mode=practice');
    await userEvent.click(practice);
    expect(screen.getByTestId('location').textContent).toBe('/study?mode=practice');
    await screen.findByText('پرسش تمرینی');
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it('removes the review hero and exposes practice in the header', async () => {
    openDashboard();
    await screen.findByText(/هنوز دسته‌ای نداری/);
    expect(screen.queryByRole('region', { name: /مرور امروز/ })).toBeNull();
    expect(screen.queryByText('وقت مرور کارت‌هاست')).toBeNull();
    expect(screen.getByRole('link', { name: 'مرور آزاد' })).toBeTruthy();
  });
  it('shows the empty deck links, the create FAB and the onboarding pointer', async () => {
    openDashboard();
    const empty = (await screen.findByText(/هنوز دسته‌ای نداری/)).parentElement;
    expect(within(empty).getByRole('link', { name: 'پیوستن به کلاس' }).getAttribute('href')).toBe('/groups');
    expect(within(empty).getByRole('link', { name: 'انتخاب از دسته‌ها' }).getAttribute('href')).toBe('/decks?visibility=public');
    expect(within(empty).queryByRole('link', { name: 'ساخت دسته' })).toBeNull();
    const fab = screen.getByRole('link', { name: 'ساخت دسته' });
    expect(fab.getAttribute('href')).toBe('/deck/new');
    expect(screen.getByTestId('onboarding-pointer')).toBeTruthy();
    await userEvent.click(await screen.findByRole('button', { name: 'برنامهٔ امروز' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('هنوز عضو کلاسی نیستی.')).toBeTruthy();
    expect(within(dialog).getByRole('link', { name: 'پیوستن به کلاس' }).getAttribute('href')).toBe('/groups');
  });
  it('dismisses the onboarding pointer for good when the FAB is clicked', async () => {
    openDashboard();
    const fab = await screen.findByRole('link', { name: 'ساخت دسته' });
    expect(screen.getByTestId('onboarding-pointer')).toBeTruthy();
    await userEvent.click(fab);
    expect(localStorage.getItem('kooleh:onboarding:create-fab')).toBe('1');
    expect(screen.queryByTestId('onboarding-pointer')).toBeNull();
    expect(screen.getByTestId('location').textContent).toBe('/deck/new');
  });
  it('keeps the author class draft on the dashboard with a draft badge and next actions', async () => {
    backendApi.home.mockResolvedValue({ ...home, decks: [deck] });
    openDashboard();
    await screen.findByRole('heading', { name: /دستهٔ آزمایشی/ });
    expect(screen.getByText('پیش‌نویس')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'ادامهٔ ویرایش' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'انتشار برای کلاس' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'انتشار برای کلاس' }));
    await screen.findByRole('button', { name: 'ارسال برای تأیید' });
    await userEvent.click(screen.getByRole('button', { name: 'ادامهٔ ویرایش' }));
    expect(screen.getByTestId('location').textContent).toBe('/deck/ABC/edit?section=details');
  });
  it('hides the onboarding pointer once the user has a deck', async () => {
    backendApi.home.mockResolvedValue({ ...home, decks: [publishedDeck] });
    openDashboard();
    await screen.findByRole('heading', { name: publishedDeck.title });
    expect(screen.getByRole('link', { name: 'ساخت دسته' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('onboarding-pointer')).toBeNull());
  });
  it('hides the onboarding pointer when the key is already set', async () => {
    localStorage.setItem('kooleh:onboarding:create-fab', '1');
    openDashboard();
    await screen.findByText(/هنوز دسته‌ای نداری/);
    expect(screen.queryByTestId('onboarding-pointer')).toBeNull();
  });
  it('guides a new user through class, deck, cards and publishing', async () => {
    openDashboard();
    await screen.findByRole('heading', { name: 'از کجا شروع کنم؟' });
    const progress = screen.getByRole('progressbar', { name: 'پیشرفت راهنمای شروع' });
    expect(progress.getAttribute('aria-valuenow')).toBe('0');
    expect(screen.getByRole('link', { name: 'ساخت کلاس' }).getAttribute('href')).toBe('/groups?create=1');
    expect(screen.getByRole('link', { name: 'شروع ساخت دسته' }).getAttribute('href')).toBe('/deck/new');
    expect(screen.getByText('کلاس بساز').closest('li').getAttribute('aria-current')).toBe('step');
  });
  it('marks the class step done and points to deck creation next', async () => {
    backendApi.groups.list.mockResolvedValue([member]);
    openDashboard();
    await screen.findByRole('heading', { name: 'از کجا شروع کنم؟' });
    await waitFor(() => expect(screen.getByRole('progressbar', { name: 'پیشرفت راهنمای شروع' }).getAttribute('aria-valuenow')).toBe('1'));
    expect(screen.getByText('کلاس بساز').closest('li').getAttribute('aria-current')).toBeNull();
    expect(screen.getByText('دسته بساز').closest('li').getAttribute('aria-current')).toBe('step');
    expect(screen.queryByRole('link', { name: 'ساخت کلاس' })).toBeNull();
  });
  it('hides the start guide once all four steps are complete', async () => {
    backendApi.groups.list.mockResolvedValue([member]);
    backendApi.home.mockResolvedValue({ ...home, decks: [{ ...publishedDeck, card_count: 3, publication_status: 'published' }] });
    openDashboard();
    await screen.findByRole('heading', { name: publishedDeck.title });
    expect(screen.queryByRole('heading', { name: 'از کجا شروع کنم؟' })).toBeNull();
  });
  it('dismisses the start guide for good', async () => {
    openDashboard();
    await screen.findByRole('heading', { name: 'از کجا شروع کنم؟' });
    await userEvent.click(screen.getByRole('button', { name: 'بستن راهنمای شروع' }));
    expect(localStorage.getItem('kooleh:onboarding:deck-guide')).toBe('1');
    expect(screen.queryByRole('heading', { name: 'از کجا شروع کنم؟' })).toBeNull();
  });
  it('isolates groups failure and retries only that section', async () => {
    backendApi.home.mockResolvedValue({ ...home, decks: [publishedDeck] });
    backendApi.groups.list.mockRejectedValueOnce(new Error('groups unavailable')).mockResolvedValue([member]);
    openDashboard();
    const tasks = await screen.findByRole('region', { name: /کارهای پیش رو/ });
    const alert = await within(tasks).findByRole('alert');
    expect(alert.textContent).toContain('دریافت اطلاعات انجام نشد');
    expect(screen.getByRole('heading', { name: publishedDeck.title })).toBeTruthy();
    expect(screen.queryByText('۴۲')).toBeNull();
    expect(backendApi.groups.day).not.toHaveBeenCalled();
    await userEvent.click(within(tasks).getByRole('button', { name: 'تلاش دوباره' }));
    await waitFor(() => expect(within(tasks).queryByRole('alert')).toBeNull());
    expect(backendApi.groups.list).toHaveBeenCalledTimes(2);
    expect(backendApi.home).toHaveBeenCalledTimes(1);
  });
  it('loads the day schedule only when the modal opens and restores focus on Escape', async () => {
    backendApi.groups.list.mockResolvedValue([member]);
    backendApi.groups.day.mockResolvedValue({ date: '2026-11-25', slots: [{ period: 1, subject: null }, { period: 2, subject: 10, subject_name: 'ریاضی' }] });
    openDashboard();
    const tasks = await screen.findByRole('region', { name: /کارهای پیش رو/ });
    expect(backendApi.groups.day).not.toHaveBeenCalled();
    const opener = within(tasks).getByRole('button', { name: 'برنامهٔ امروز' });
    await userEvent.click(opener);
    const dialog = await screen.findByRole('dialog');
    expect(document.activeElement).toBe(dialog);
    expect(backendApi.groups.day).toHaveBeenCalledWith(1);
    await within(dialog).findByText('ریاضی');
    expect(within(dialog).getByText('کلاس اول')).toBeTruthy();
    expect(within(dialog).getByText('۴ آذر ۱۴۰۵')).toBeTruthy();
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(1);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
  it('switches the class inside the modal when more than one group exists', async () => {
    backendApi.groups.list.mockResolvedValue([member, { id: 2, name: 'کلاس دوم', is_member: true }]);
    backendApi.groups.day.mockImplementation((id) => Promise.resolve({ date: '2026-11-25', slots: [{ period: 1, subject: id, subject_name: id === 1 ? 'ریاضی' : 'علوم' }] }));
    openDashboard();
    await userEvent.click(await screen.findByRole('button', { name: 'برنامهٔ امروز' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('ریاضی');
    await userEvent.selectOptions(within(dialog).getByLabelText('کلاس برنامهٔ امروز'), '2');
    await within(dialog).findByText('علوم');
    expect(backendApi.groups.day).toHaveBeenCalledWith(2);
  });
  it('lists only open tasks, counts them all and groups undated ones separately', async () => {
    backendApi.home.mockResolvedValue({ ...home, assignments: [
      { id: 6, group: 1, title: 'بدون تاریخ', due_date: null },
      { id: 5, group: 1, title: 'موعد چهارم', due_date: '2026-11-29' },
      { id: 4, group: 1, title: 'موعد سوم', due_date: '2026-11-28' },
      { id: 3, group: 1, title: 'موعد دوم', due_date: '2026-11-27' },
      { id: 2, group: 1, title: 'انجام‌شده', due_date: '2026-11-25', personal_status: 'done' },
      { id: 1, group: 1, title: 'موعد اول', due_date: '2026-11-26', personal_status: 'overdue' },
    ] });
    openDashboard();
    const tasks = await screen.findByRole('region', { name: /کارهای پیش رو/ });
    expect(within(tasks).getByRole('heading', { level: 2 }).textContent).toContain('(۵)');
    expect(within(tasks).getByRole('link', { name: 'مشاهدهٔ همه' }).getAttribute('href')).toBe('/assignments');
    expect(within(tasks).getByText('عقب‌افتاده').closest('a').getAttribute('href')).toBe('/assignments?group=1');
    expect(within(tasks).getByRole('heading', { name: 'بدون موعد' })).toBeTruthy();
    expect(within(tasks).getByText('بدون تاریخ')).toBeTruthy();
    expect(within(tasks).queryByText('انجام‌شده')).toBeNull();
    expect(within(tasks).queryByText('موعد چهارم')).toBeNull();
    expect(within(tasks).queryByText('انجام‌نشده')).toBeNull();
    expect(within(tasks).getAllByRole('listitem')).toHaveLength(4);
  });
  it('keeps the all-tasks link in the panel header when there are no open tasks', async () => {
    backendApi.home.mockResolvedValue({ ...home, assignments: [
      { id: 2, group: 1, title: 'کار تمام‌شده', due_date: '2026-11-25', personal_status: 'done' },
    ] });
    openDashboard();
    const tasks = await screen.findByRole('region', { name: /کارهای پیش رو/ });
    expect(within(tasks).getByRole('heading', { level: 2 }).textContent).toContain('(۰)');
    expect(within(tasks).getByRole('link', { name: 'مشاهدهٔ همه' }).getAttribute('href')).toBe('/assignments');
    expect(within(tasks).getByText('کاری برای انجام نداری.')).toBeTruthy();
    expect(within(tasks).queryAllByRole('listitem')).toHaveLength(0);
  });
  it('marks a dashboard task done without navigating away', async () => {
    backendApi.home.mockResolvedValue({ ...home, assignments: [{ id: 9, group: 1, title: 'تمرین امروز', due_date: '2026-11-28' }] });
    backendApi.assignments.progress.mockResolvedValue({ is_done: true });
    openDashboard();
    const tasks = await screen.findByRole('region', { name: /کارهای پیش رو/ });
    await userEvent.click(within(tasks).getByRole('button', { name: 'انجام شد: تمرین امروز' }));
    await waitFor(() => expect(backendApi.assignments.progress).toHaveBeenCalledWith(9, true));
    expect(within(tasks).getByText('انجام‌شده')).toBeTruthy();
    expect(within(tasks).getByRole('heading', { level: 2 }).textContent).toContain('(۰)');
    expect(screen.getByTestId('location').textContent).toBe('/');
  });
  it('shows an error and keeps a dashboard task when marking it done fails', async () => {
    backendApi.home.mockResolvedValue({ ...home, assignments: [{ id: 10, group: 1, title: 'تمرین علوم', due_date: '2026-11-28' }] });
    backendApi.assignments.progress.mockRejectedValue(new Error('offline'));
    openDashboard();
    const tasks = await screen.findByRole('region', { name: /کارهای پیش رو/ });
    await userEvent.click(within(tasks).getByRole('button', { name: 'انجام شد: تمرین علوم' }));
    expect(await within(tasks).findByRole('alert')).toBeTruthy();
    expect(within(tasks).getByText('تمرین علوم')).toBeTruthy();
  });
  it('supports menu keyboard navigation, excludes unauthorized actions and enrolls before study', async () => {
    backendApi.home.mockResolvedValue({ ...home, decks: [{ ...publishedDeck, is_studying: true }, { ...publishedDeck, code: 'NEW', title: 'دستهٔ تازه' }] });
    backendApi.study.enrollment.mockResolvedValue({ is_active: true });
    backendApi.study.dueCardsByDeck.mockResolvedValue([]);
    openDashboard();
    const user = userEvent.setup();
    const trigger = await screen.findByRole('button', { name: `گزینه‌های ${publishedDeck.title}` });
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('searchbox'));
    trigger.focus();
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement.textContent).toBe('دنبال‌کردن');
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['دنبال‌کردن', 'توقف مطالعه']);
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement.textContent).toBe('توقف مطالعه');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    await user.click(screen.getByRole('button', { name: 'شروع مطالعه' }));
    await screen.findByRole('heading', { name: 'مرور دسته' });
    expect(backendApi.study.enrollment).toHaveBeenCalledWith('NEW', true);
    expect(screen.getByTestId('location').textContent).toBe('/study/NEW');
  });
  it('renders the day schedule trigger as an icon-only button and hints it once', async () => {
    localStorage.removeItem('kooleh:onboarding:today-schedule');
    openDashboard();
    const button = await screen.findByRole('button', { name: 'برنامهٔ امروز' });
    expect(button.textContent.trim()).toBe('');
    expect(button.getAttribute('title')).toBe('برنامهٔ امروز');
    expect(screen.getByRole('note').textContent).toBe('برنامهٔ امروز');
    await userEvent.click(button);
    await screen.findByRole('dialog');
    expect(localStorage.getItem('kooleh:onboarding:today-schedule')).toBe('1');
    expect(screen.queryByRole('note')).toBeNull();
    localStorage.removeItem('kooleh:onboarding:today-schedule');
  });
});
describe('invitation and account flows', () => {
  it('preserves destination through registration and email verification without joining or signing in', async () => {
    rememberInvite(`/invite/${token}`);
    const user = userEvent.setup();
    const view = mount(<Account />, { path: '/register', route: '/register', auth: {} });
    await user.type(screen.getByLabelText('ایمیل'), 'student@example.test');
    await user.type(screen.getByLabelText('رمز عبور'), 'test-password');
    await user.click(screen.getByRole('button', { name: 'ثبت‌نام' }));
    await screen.findByText(/لینک تأیید برای ایمیل شما/);
    expect(backendApi.auth.register).toHaveBeenCalledWith({ email: 'student@example.test', password: 'test-password' });
    expect(localStorage.getItem('access_token')).toBe(null);
    expect(pendingInvite()).toBe(`/invite/${token}`);
    view.unmount();
    mount(<Account mode="verify" />, { path: '/verify-email/email-key', route: '/verify-email/:key', auth: {} });
    await user.click(screen.getByRole('button', { name: 'تأیید ایمیل' }));
    await screen.findByText(/ایمیل تأیید شد/);
    expect(backendApi.auth.verifyEmail).toHaveBeenCalledWith('email-key');
    expect(backendApi.inviteLinks.accept).not.toHaveBeenCalled();
    expect(pendingInvite()).toBe(`/invite/${token}`);
  });
  it('shows password rules before typing and translates backend password errors without technical keys', async () => {
    backendApi.auth.register.mockRejectedValue({
      status: 400,
      message: 'non_field_errors: This password is too common.، This password is entirely numeric.',
      details: { non_field_errors: ['This password is too common.', 'This password is entirely numeric.'] },
    });
    const user = userEvent.setup();
    mount(<Account />, { path: '/register', route: '/register', auth: {} });
    expect(screen.getByText('حداقل ۸ نویسه باشد.')).toBeTruthy();
    await user.type(screen.getByLabelText('ایمیل'), 'student@example.test');
    await user.type(screen.getByLabelText('رمز عبور'), '12345678');
    await user.click(screen.getByRole('button', { name: 'ثبت‌نام' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('این رمز بسیار رایج است');
    expect(alert.textContent).toContain('رمز نباید فقط عدد باشد');
    expect(alert.textContent).not.toContain('non_field_errors');
    expect(alert.textContent).not.toContain('This password');
  });
  it('previews only; accepts once after an explicit click and clears return destination', async () => {
    backendApi.inviteLinks.preview.mockResolvedValue({ group_name: 'کلاس اول', group_description: '<b>متن ساده</b>', invite_destination: `/invite/${token}` });
    let resolveAccept;
    backendApi.inviteLinks.accept.mockImplementation(() => new Promise((resolve) => { resolveAccept = resolve; }));
    mount(<Invite />, { path: `/invite/${token}`, route: '/invite/:token' });
    await screen.findByText('کلاس اول');
    expect(screen.getByText('<b>متن ساده</b>').querySelector('b')).toBe(null);
    expect(backendApi.inviteLinks.accept).not.toHaveBeenCalled();
    const accept = screen.getByRole('button', { name: /پذیرش دعوت/ });
    fireEvent.click(accept); fireEvent.click(accept);
    expect(backendApi.inviteLinks.accept).toHaveBeenCalledTimes(1);
    resolveAccept({ group: 1, role: 'member' });
    await waitFor(() => expect(pendingInvite()).toBe(null));
    expect(screen.getAllByTestId('location').some((node) => node.textContent === '/groups/1')).toBe(true);
  });
  it('presents terminal invitation errors and never allows acceptance', async () => {
    backendApi.inviteLinks.preview.mockRejectedValue({ code: 'exhausted_invitation' });
    mount(<Invite />, { path: `/invite/${token}`, route: '/invite/:token' });
    expect((await screen.findByRole('alert')).textContent).toContain('ظرفیت');
    expect(screen.queryByRole('button', { name: /پذیرش/ })).toBe(null);
  });
  it('shows persistent labels for both login fields instead of placeholder-only', () => {
    mount(<Login />, { path: '/login', route: '/login', auth: {} });
    expect(screen.getByText('نام کاربری یا ایمیل')).toBeTruthy();
    expect(screen.getByText('رمز عبور')).toBeTruthy();
    expect(screen.getByLabelText('نام کاربری یا ایمیل')).toBeTruthy();
    expect(screen.getByLabelText('رمز عبور')).toBeTruthy();
  });
  it('logs in with email and returns to invitation; renders no private destination externally', async () => {
    rememberInvite(`/invite/${token}`);
    backendApi.auth.token.mockResolvedValue({ access: 'access', refresh: 'refresh', user: { username: 'student' } });
    render(<MemoryRouter initialEntries={['/login']}><AuthProvider><ToastProvider><Routes><Route path="/login" element={<Login />} /><Route path="/invite/:token" element={<Location />} /></Routes></ToastProvider></AuthProvider></MemoryRouter>);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('نام کاربری یا ایمیل'), 'student@example.test');
    await user.type(screen.getByLabelText('رمز عبور'), 'existing-password');
    await user.click(screen.getByRole('button', { name: 'ورود', exact: true }));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe(`/invite/${token}`));
    expect(backendApi.auth.token).toHaveBeenCalledWith({ email: 'student@example.test', password: 'existing-password' });
  });
});
describe('publication and lists', () => {
  it('allows authors to submit a draft but hides manager actions', async () => {
    backendApi.decks.submit.mockResolvedValue({ ...deck, publication_status: 'pending' });
    const onChange = vi.fn();
    mount(<PublicationActions content={deck} group={member} onChange={onChange} />);
    expect(screen.queryByRole('button', { name: 'انتشار', exact: true })).toBe(null);
    await userEvent.click(screen.getByRole('button', { name: 'ارسال برای تأیید' }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ publication_status: 'pending' })));
  });
  it('shows owners only the publish action for their own draft', () => {
    mount(<PublicationActions content={deck} group={manager} />);
    expect(screen.getByRole('button', { name: 'انتشار', exact: true })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'ارسال برای تأیید' })).toBe(null);
  });
  it('requires rejection reason and exposes publish/reject only to managers', async () => {
    backendApi.decks.reject.mockResolvedValue({ ...deck, publication_status: 'rejected' });
    mount(<PublicationActions content={{ ...deck, publication_status: 'pending' }} group={manager} />);
    await userEvent.click(screen.getByRole('button', { name: 'رد پیشنهاد', exact: true }));
    await userEvent.type(screen.getByLabelText('دلیل رد'), 'سؤال را روشن‌تر بنویسید');
    await userEvent.click(screen.getByRole('button', { name: 'ثبت رد پیشنهاد' }));
    await waitFor(() => expect(backendApi.decks.reject).toHaveBeenCalledWith('ABC', 'سؤال را روشن‌تر بنویسید'));
  });
  it('renders approver and editor usernames instead of numeric ids', () => {
    mount(<PublicationActions content={{ ...deck, publication_status: 'published', approved_at: '2026-12-06T00:00:00Z', approved_by: 'teacher', last_edited_by: 'editor', updated_at: '2026-12-06T00:00:00Z' }} group={manager} />);
    expect(screen.getByText(/تأیید:/).textContent).toContain('teacher');
    expect(screen.getByText(/آخرین ویرایش:/).textContent).toContain('editor');
  });
  it('retains filters across pages and resets page when filter changes', async () => {
    backendApi.decks.list.mockResolvedValue({ count: 42, results: [], previous: 'page=1', next: 'page=3' });
    mount(<DecksPage />, { path: '/decks?page=2&group=1&search=math' });
    await screen.findByRole('button', { name: 'بعدی' });
    await userEvent.click(screen.getByRole('button', { name: 'بعدی' }));
    await waitFor(() => expect(backendApi.decks.list).toHaveBeenLastCalledWith(expect.objectContaining({ group: '1', search: 'math', page: 3 })));
    await userEvent.selectOptions(screen.getByLabelText('انتشار'), 'pending');
    await waitFor(() => expect(backendApi.decks.list).toHaveBeenLastCalledWith(expect.objectContaining({ publication_status: 'pending', page: 1 })));
  });
  it('loads all card pages from flashcards and renders card text without HTML', async () => {
    backendApi.decks.retrieve.mockResolvedValue(deck);
    backendApi.flashcards.list.mockImplementation(async ({ page }) => page === '2' ? { results: [{ id: 2, position: 1, front: 'پرسش دوم', back: 'پاسخ دوم' }], next: null } : { results: [{ id: 1, position: 0, front: '<img src=x onerror=alert(1)>', back: '<b>پاسخ</b>' }], next: '?page=2' });
    mount(<DeckEdit />, { path: '/deck/ABC', route: '/deck/:code' });
    await screen.findByText('پرسش دوم');
    expect(screen.getByText('<img src=x onerror=alert(1)>').querySelector('img')).toBe(null);
    await userEvent.click(screen.getAllByRole('button', { name: 'نمایش پاسخ' })[0]);
    expect(screen.getByText('<b>پاسخ</b>').querySelector('b')).toBe(null);
    expect(backendApi.flashcards.list).toHaveBeenCalledTimes(2);
  });
  it('ignores an empty extra card row when saving', async () => {
    backendApi.decks.retrieve.mockResolvedValue(deck);
    backendApi.flashcards.list.mockResolvedValue({ results: [], next: null });
    backendApi.flashcards.create.mockResolvedValue({ id: 9, position: 0, front: 'پرسش', back: 'پاسخ' });
    mount(<DeckEdit />, { path: '/deck/ABC/edit', route: '/deck/:code/edit' });
    await screen.findByLabelText('روی کارت');
    await userEvent.click(screen.getByRole('button', { name: '+ افزودن کارت دیگر' }));
    // The new row receives focus asynchronously; fill it so the focus change cannot split typing.
    await waitFor(() => expect(screen.getAllByLabelText('روی کارت')).toHaveLength(2));
    await userEvent.type(screen.getAllByLabelText('روی کارت')[1], 'پرسش');
    await userEvent.type(screen.getAllByLabelText('پشت کارت')[1], 'پاسخ');
    await userEvent.click(screen.getByRole('button', { name: 'ثبت ۲ کارت' }));
    await waitFor(() => expect(backendApi.flashcards.create).toHaveBeenCalledWith({ deck: 'ABC', front: 'پرسش', back: 'پاسخ' }));
    expect(screen.queryByRole('alert')).toBe(null);
  });
  it('keeps home summary separate from full lists and uses full count, not queue length', async () => {
    backendApi.home.mockResolvedValue({ due_count: 42, review_count: 3, recall_count: 2, new_remaining: 7, decks: [], assignments: [], today: [], links: {} });
    backendApi.groups.list.mockResolvedValue([]);
    mount(<DashboardHome />);
    await screen.findByText(/هنوز دسته‌ای نداری/);
    expect(screen.queryByText('۴۲')).toBeNull();
    expect(screen.queryByRole('link', { name: 'همهٔ دسته‌ها' })).toBe(null);
    expect(backendApi.decks.list).not.toHaveBeenCalled();
  });
  it('separates follow and study enrollment', async () => {
    backendApi.decks.list.mockResolvedValue({ count: 1, results: [{ ...deck, publication_status: 'published' }], next: null });
    backendApi.study.enrollment.mockResolvedValue({ is_active: true });
    mount(<DecksPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'فعال‌کردن مطالعه' }));
    await waitFor(() => expect(backendApi.study.enrollment).toHaveBeenCalledWith('ABC', true));
    expect(backendApi.decks.toggleFollow).not.toHaveBeenCalled();
  });
  it('never fetches invitation administration for ordinary members', () => {
    mount(<InviteLinks group={member} />);
    expect(backendApi.groups.inviteLinks).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'ساخت لینک دعوت' })).toBe(null);
  });
});

describe('creation and privacy boundaries', () => {
  it('creates a class deck with numeric destination IDs and excludes archived subjects', async () => {
    backendApi.subjects.list.mockResolvedValue({ results: [{ id: 2, group: 1, name: 'علوم', is_archived: false }, { id: 3, group: 1, name: 'قدیمی', is_archived: true }], next: null });
    backendApi.decks.create.mockResolvedValue({ ...deck, code: 'NEW' });
    mount(<DeckEdit />, { path: '/deck/new', route: '/deck/new' });
    await screen.findByLabelText('عنوان');
    await userEvent.type(screen.getByLabelText('عنوان'), 'دسته جدید');
    await userEvent.selectOptions(screen.getByLabelText('مقصد دسته'), 'class');
    await userEvent.selectOptions(screen.getByLabelText('کلاس'), '1');
    await screen.findByRole('option', { name: 'علوم' });
    expect(screen.queryByRole('option', { name: 'قدیمی' })).toBe(null);
    await userEvent.selectOptions(screen.getByLabelText('درس'), '2');
    await userEvent.click(screen.getByRole('button', { name: 'ذخیره و ادامه' }));
    await waitFor(() => expect(backendApi.decks.create).toHaveBeenCalledWith({ title: 'دسته جدید', description: '', visibility: 'class', group: 1, subject: 2 }));
  });
  it('offers inline class creation from the class empty state and keeps the draft', async () => {
    backendApi.groups.list.mockResolvedValueOnce([]).mockResolvedValue([{ id: 7, name: 'کلاس هفتم', is_member: true }]);
    backendApi.groups.create.mockResolvedValue({ id: 7, name: 'کلاس هفتم' });
    mount(<DeckEdit />, { path: '/deck/new', route: '/deck/new' });
    await screen.findByLabelText('عنوان');
    await userEvent.type(screen.getByLabelText('عنوان'), 'دسته جدید');
    await userEvent.selectOptions(screen.getByLabelText('مقصد دسته'), 'class');
    await screen.findByText(/هنوز کلاسی نساخته‌اید/);
    expect(screen.getByRole('button', { name: 'ذخیره و ادامه' }).disabled).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'ساخت کلاس' }));
    await userEvent.type(screen.getByLabelText('نام کلاس'), 'کلاس هفتم');
    await userEvent.click(screen.getByRole('button', { name: 'ساخت و انتخاب کلاس' }));
    await waitFor(() => expect(backendApi.groups.create).toHaveBeenCalledWith({ name: 'کلاس هفتم', description: '', is_public: false }));
    await screen.findByRole('option', { name: 'کلاس هفتم' });
    expect(screen.getByLabelText('کلاس').value).toBe('7');
    expect(screen.getByLabelText('عنوان').value).toBe('دسته جدید');
    expect(screen.getByText(/کلاس «کلاس هفتم» ساخته شد و انتخاب شد/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'ذخیره و ادامه' }).disabled).toBe(false);
  });
  it('does not fetch internal content for a nonmember, even for a public class', async () => {
    backendApi.groups.retrieve.mockResolvedValue({ ...member, is_member: false, current_role: null, is_public: true });
    mount(<ClassPage />, { path: '/groups/1', route: '/groups/:id' });
    await screen.findByText(/ابتدا عضو شوید/);
    expect(backendApi.decks.list).not.toHaveBeenCalled();
    expect(backendApi.subjects.list).not.toHaveBeenCalled();
    expect(backendApi.groups.inviteLinks).not.toHaveBeenCalled();
  });
  it('shows issued raw invite only once, then lists only metadata', async () => {
    backendApi.groups.inviteLinks.mockResolvedValue([{ id: 7, uses: 0, max_uses: null, expires_at: '2026-11-14T00:00:00Z', revoked_at: null }]);
    backendApi.groups.createInviteLink.mockResolvedValue({ id: 7, token });
    const view = mount(<InviteLinks group={manager} />);
    await userEvent.click(screen.getByRole('button', { name: 'ساخت لینک دعوت' }));
    await screen.findByLabelText('لینک تازه');
    expect(backendApi.groups.createInviteLink).toHaveBeenCalledWith(1, { expires_in_days: 7, max_uses: null });
    view.unmount();
    mount(<InviteLinks group={manager} />);
    await screen.findByRole('button', { name: 'ابطال لینک' });
    expect(screen.queryByLabelText('لینک تازه')).toBe(null);
  });
  it('keeps keyboard focus in the member dialog and restores the trigger on dismissal', async () => {
    const trigger = document.createElement('button'); document.body.appendChild(trigger); trigger.focus();
    const onClose = vi.fn();
    const view = mount(<GroupMembersModal group={{ ...member, isMember: true, members: [] }} onClose={onClose} />);
    const dialog = screen.getByRole('dialog');
    expect(document.activeElement).toBe(dialog);
    await userEvent.tab({ shift: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
    await userEvent.keyboard('{Escape}'); expect(onClose).toHaveBeenCalledTimes(1);
    view.unmount(); expect(document.activeElement).toBe(trigger); trigger.remove();
  });
});

describe('main navigation discovery', () => {
  function mountNav(element) {
    return render(<MemoryRouter><ThemeContext.Provider value={{ theme: 'dark', toggleTheme: vi.fn() }}><AuthContext.Provider value={{ logout: vi.fn() }}>{element}</AuthContext.Provider></ThemeContext.Provider></MemoryRouter>);
  }
  it('exposes the resources page from the desktop sidebar', () => {
    mountNav(<Sidebar />);
    expect(screen.getByRole('link', { name: /منابع/ }).getAttribute('href')).toBe('/resources');
  });
  it('exposes the resources page from the mobile bottom navigation', () => {
    mountNav(<BottomNav />);
    expect(screen.getByRole('link', { name: 'منابع آموزشی' }).getAttribute('href')).toBe('/resources');
  });
  it('labels the classes destination as «کلاس‌ها» in navigation', () => {
    mountNav(<Sidebar />);
    expect(screen.getByRole('link', { name: /کلاس‌ها/ }).getAttribute('href')).toBe('/groups');
    mountNav(<BottomNav />);
    expect(screen.getByRole('link', { name: 'کلاس‌ها' }).getAttribute('href')).toBe('/groups');
  });
});

describe('class terminology', () => {
  beforeEach(() => {
    backendApi.invitations.list.mockResolvedValue([]);
    backendApi.groups.inviteLinks.mockResolvedValue([]);
  });
  it('uses «کلاس» consistently on the classes page', async () => {
    mount(<GroupsPage />, { path: '/groups', route: '/groups' });
    expect(await screen.findByRole('heading', { name: 'کلاس‌های من' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /کلاس جدید/ })).toBeTruthy();
    expect(screen.queryByText(/گروه/)).toBeNull();
  });
  it('uses «کلاس» in the member dialog invitations', () => {
    mount(<GroupMembersModal group={{ ...member, current_role: 'admin', isMember: true, members: [], invitations: [] }} onClose={vi.fn()} />);
    expect(screen.getByText('دعوت به کلاس خصوصی')).toBeTruthy();
    expect(screen.queryByText(/گروه/)).toBeNull();
  });
});
