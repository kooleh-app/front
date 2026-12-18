import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthContext } from '../../src/contexts/auth-context';
import { backendApi } from '../../src/services/backendApi';
import AssignmentsPage from '../../src/pages/AssignmentsPage/AssignmentsPage';

vi.mock('../../src/services/backendApi', () => ({ backendApi: {
  assignments: {
    list: vi.fn(), progress: vi.fn(), destroy: vi.fn(), create: vi.fn(),
    partialUpdate: vi.fn(), submit: vi.fn(), publish: vi.fn(), reject: vi.fn(),
  },
  groups: { list: vi.fn() },
  subjects: { list: vi.fn() },
} }));

const group = { id: 1, name: 'کلاس هفتم', is_member: true, current_role: 'member', timezone: 'Asia/Tehran' };
const subjects = [{ id: 11, group: 1, name: 'ریاضی', is_archived: false }];
const page = (results, count = results.length) => ({ results, count, next: null, previous: null });
const task = (overrides = {}) => ({
  id: 1, group: 1, subject: 11, title: 'حل تمرین‌های فصل سوم', kind: 'homework',
  description: 'تمرین‌های ۱ تا ۸ را بنویسید.', due_date: '2026-11-26', due_time: '14:30',
  personal_status: 'overdue', publication_status: 'published', created_by: 'teacher',
  ...overrides,
});

function mount(path = '/assignments') {
  return render(<MemoryRouter initialEntries={[path]}>
    <AuthContext.Provider value={{ user: { username: 'student' } }}>
      <Routes><Route path="/assignments" element={<AssignmentsPage />} /></Routes>
    </AuthContext.Provider>
  </MemoryRouter>);
}

function mockMobileViewport() {
  window.matchMedia = vi.fn((query) => ({
    matches: query.includes('max-width: 600px'),
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

afterEach(() => {
  Reflect.deleteProperty(window, 'matchMedia');
});

beforeEach(() => {
  vi.resetAllMocks();
  backendApi.groups.list.mockResolvedValue(page([group]));
  backendApi.subjects.list.mockResolvedValue(page(subjects));
  backendApi.assignments.list.mockResolvedValue(page([
    task(),
    task({ id: 2, title: 'آزمون میان‌ترم', kind: 'exam', personal_status: 'done', due_date: '2026-11-24' }),
  ]));
  backendApi.assignments.progress.mockResolvedValue({ id: 1, personal_status: 'done' });
});

describe('class work list', () => {
  it('anchors each task to a readable deadline and keeps server status and actions together', async () => {
    mount();
    await screen.findByRole('heading', { name: 'کارهای کلاس' });
    await screen.findByText('حل تمرین‌های فصل سوم');
    const articles = screen.getAllByRole('article');
    expect(articles).toHaveLength(2);
    expect(within(articles[0]).getByText('عقب‌افتاده')).toBeTruthy();
    expect(within(articles[1]).getByText('انجام‌شده')).toBeTruthy();
    expect(within(articles[0]).getByText('کلاس هفتم')).toBeTruthy();
    expect(within(articles[0]).getByText('درس ریاضی')).toBeTruthy();
    expect(within(articles[0]).getByText('۱۴:۳۰')).toBeTruthy();
    expect(screen.getByText('۲ کار')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'علامت‌گذاری انجام‌شده: حل تمرین‌های فصل سوم' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'بازگرداندن به انجام‌نشده: آزمون میان‌ترم' })).toBeTruthy();
  });

  it('keeps long descriptions compact until the reader expands them', async () => {
    backendApi.assignments.list.mockResolvedValue(page([
      task({ description: 'بخش اول توضیحات\n'.repeat(12) }),
    ]));
    mount();
    const article = await screen.findByRole('article');
    const description = article.querySelector('summary');
    expect(description.textContent).toContain('بخش اول توضیحات');
    expect(description.closest('details').open).toBe(false);
    await userEvent.click(description);
    expect(description.closest('details').open).toBe(true);
  });

  it('updates progress through the server and refreshes the list', async () => {
    mount();
    const done = await screen.findByRole('button', { name: 'علامت‌گذاری انجام‌شده: حل تمرین‌های فصل سوم' });
    await userEvent.click(done);
    await waitFor(() => expect(backendApi.assignments.progress).toHaveBeenCalledWith(1, true));
    await screen.findByRole('status');
    expect(backendApi.assignments.list).toHaveBeenCalledTimes(2);
  });

  it('keeps every filter reachable and lets people clear them', async () => {
    mount('/assignments?kind=exam');
    await screen.findByText('حل تمرین‌های فصل سوم');
    expect(screen.getByLabelText('نوع کار').value).toBe('exam');
    await userEvent.click(screen.getByRole('button', { name: 'پاک کردن فیلترها' }));
    await waitFor(() => expect(backendApi.assignments.list).toHaveBeenLastCalledWith(expect.objectContaining({ kind: '' })));
  });

  it('keeps draft-save feedback visible after switching to the draft list', async () => {
    const showModal = vi.fn(function open() { this.setAttribute('open', ''); });
    HTMLDialogElement.prototype.showModal = showModal;
    HTMLDialogElement.prototype.close = vi.fn(function close() { this.removeAttribute('open'); });
    backendApi.assignments.create.mockResolvedValue(task({ id: 8, title: 'کار تازه', publication_status: 'draft' }));
    mount();
    await screen.findByText('حل تمرین‌های فصل سوم');
    await userEvent.click(screen.getByRole('button', { name: 'کار جدید' }));
    const dialog = await screen.findByRole('dialog', { name: 'کار جدید کلاس' });
    await userEvent.type(within(dialog).getByLabelText('عنوان'), 'کار تازه');
    await userEvent.click(within(dialog).getByRole('button', { name: 'ذخیرهٔ پیش‌نویس' }));
    expect((await screen.findByRole('status')).textContent).toContain('پیش‌نویس ذخیره شد؛ برای دیده‌شدن در کلاس، آن را منتشر کنید.');
    expect(screen.getByRole('button', { name: 'پیش‌نویس‌ها و پیشنهادها' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('collapses filters on mobile and shows active filters as removable chips', async () => {
    mockMobileViewport();
    mount('/assignments?kind=exam&status=overdue');
    await screen.findByText('حل تمرین‌های فصل سوم');
    expect(screen.queryByLabelText('نوع کار')).toBeNull();
    const toggle = screen.getByRole('button', { name: 'فیلترها (۲)' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByText('نوع کار: امتحان')).toBeTruthy();
    expect(screen.getByText('وضعیت من: عقب‌افتاده')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'حذف فیلتر نوع کار: امتحان' }));
    await waitFor(() => expect(backendApi.assignments.list).toHaveBeenLastCalledWith(expect.objectContaining({ kind: '' })));
    const reopened = screen.getByRole('button', { name: 'فیلترها (۱)' });
    await userEvent.click(reopened);
    expect(reopened.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByLabelText('وضعیت من').value).toBe('overdue');
  });

  it('explains an empty filtered view without hiding the filter reset', async () => {
    backendApi.assignments.list.mockResolvedValue(page([]));
    mount('/assignments?kind=exam');
    await screen.findByText('کاری با این فیلترها پیدا نشد.');
    expect(screen.getByRole('button', { name: 'پاک کردن فیلترها' })).toBeTruthy();
  });

  it('shows active filters in the empty state and clears or removes each one', async () => {
    backendApi.assignments.list.mockResolvedValue(page([]));
    mount('/assignments?kind=exam&status=overdue');
    await screen.findByText('کاری با این فیلترها پیدا نشد.');
    expect(screen.getByText('نوع کار: امتحان')).toBeTruthy();
    expect(screen.getByText('وضعیت من: عقب‌افتاده')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'حذف فیلتر نوع کار: امتحان' }));
    await waitFor(() => expect(backendApi.assignments.list).toHaveBeenLastCalledWith(expect.objectContaining({ kind: '', status: 'overdue' })));
    await screen.findByText('وضعیت من: عقب‌افتاده');
    await userEvent.click(screen.getByRole('button', { name: 'پاک کردن فیلترها' }));
    await waitFor(() => expect(backendApi.assignments.list).toHaveBeenLastCalledWith(expect.objectContaining({ kind: '', status: '' })));
  });

  it('offers creating a new task when the selected subject has no work', async () => {
    backendApi.assignments.list.mockResolvedValue(page([]));
    const showModal = vi.fn(function open() { this.setAttribute('open', ''); });
    HTMLDialogElement.prototype.showModal = showModal;
    HTMLDialogElement.prototype.close = vi.fn(function close() { this.removeAttribute('open'); });
    mount('/assignments?subject=11');
    await screen.findByText('برای درس «ریاضی» کاری ثبت نشده.');
    await userEvent.click(screen.getByRole('button', { name: 'کار جدید برای این درس' }));
    expect(showModal).toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog', { name: 'کار جدید کلاس' });
    expect(within(dialog).getByLabelText('کلاس').value).toBe('1');
    await waitFor(() => expect(within(dialog).getByLabelText('درس (اختیاری)').value).toBe('11'));
    expect(screen.getByRole('button', { name: 'پاک کردن فیلترها' })).toBeTruthy();
  });

  it('points someone without a class to the class list', async () => {
    backendApi.groups.list.mockResolvedValue(page([]));
    backendApi.assignments.list.mockResolvedValue(page([]));
    mount();
    await screen.findByText('هنوز در کلاسی نیستی.');
    expect(screen.getByRole('link', { name: 'پیوستن به کلاس' }).getAttribute('href')).toBe('/groups');
  });

  it('shows pending suggestions with their real review actions', async () => {
    backendApi.groups.list.mockResolvedValue(page([{ ...group, current_role: 'admin' }]));
    backendApi.assignments.list.mockResolvedValue(page([
      task({ id: 3, title: 'پیشنهاد تازه', personal_status: undefined, publication_status: 'pending' }),
    ]));
    backendApi.assignments.publish.mockResolvedValue({ id: 3, publication_status: 'published' });
    mount('/assignments?publication_status=pending');
    await screen.findByText('پیشنهاد تازه');
    expect(backendApi.assignments.list).toHaveBeenCalledWith(expect.objectContaining({ publication_status: 'pending' }));
    await userEvent.click(screen.getByText('جزئیات و انتشار'));
    expect(screen.getAllByText('در انتظار تأیید')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'رد پیشنهاد' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'انتشار', exact: true }));
    await waitFor(() => expect(backendApi.assignments.publish).toHaveBeenCalledWith(3, ''));
  });

  it('keeps the retry path when the list request fails', async () => {
    backendApi.assignments.list.mockRejectedValueOnce({ status: 500 }).mockResolvedValue(page([]));
    mount();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('ارتباط با سرور دچار مشکل');
    await userEvent.click(screen.getByRole('button', { name: 'تلاش دوباره' }));
    await screen.findByText('هنوز کاری ثبت نشده.');
    expect(backendApi.assignments.list).toHaveBeenCalledTimes(2);
  });
});
