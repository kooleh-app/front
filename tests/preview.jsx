// Development-only visual fixture. This HTML is not a production build entry.
import axios from 'axios';
import ReactDOM from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { AuthContext } from '../src/contexts/auth-context';
import { ThemeProvider } from '../src/contexts/ThemeContext';
import { ToastProvider } from '../src/contexts/ToastContext';
import '../src/index.css';
const params = new URLSearchParams(window.location.search);
if (params.get('font') === '200') document.documentElement.style.setProperty('--font-scale', '2.3');
const group = { id: 1, name: 'کلاس آزمایشی', is_member: true, current_role: 'admin', timezone: 'Asia/Tehran' };
const subjects = [{ id: 11, group: 1, name: 'علوم تجربی', is_archived: false }, { id: 12, group: 1, name: 'ریاضی', is_archived: false }];
const assignments = [
  { id: 1, group: 1, subject: 11, title: 'تمرین فصل اول', description: 'صفحه‌های ۲۲ تا ۲۶ را بخوانید و پاسخ پرسش‌های ۱ تا ۵ را بنویسید.', kind: 'homework', due_date: '2026-11-26', due_time: '14:30', personal_status: 'overdue', publication_status: 'published', created_by: 'teacher' },
  { id: 2, group: 1, subject: 12, title: 'آزمون میان‌ترم', description: '', kind: 'exam', due_date: '2026-12-14', due_time: '09:00', personal_status: 'undone', publication_status: 'published', created_by: 'teacher' },
  { id: 3, group: 1, title: 'ارائهٔ پروژهٔ کلاسی', description: 'گروه‌ها پنج دقیقه فرصت ارائه دارند.', kind: 'presentation', due_date: '2026-12-20', personal_status: 'done', publication_status: 'published', created_by: 'teacher' },
  { id: 4, group: 1, subject: 11, title: 'خلاصهٔ درس بدون موعد', description: '', kind: 'homework', personal_status: 'undone', publication_status: 'published', created_by: 'teacher' },
];
const decks = [
  { code: 'sample', title: 'پرسش‌های فصل اول علوم', description: 'سؤال‌های کوتاه و متمرکز برای مرور درس', creator: 'sample', card_count: 12, visibility: 'personal', is_studying: true },
  { code: 'long', title: 'دستهٔ مطالعه با عنوان بسیار بلند برای بررسی خوانایی و شکست خط در نمایشگر کوچک', description: 'محتوای منتشرشدهٔ کلاس', creator: 'sample', card_count: 24, visibility: 'class', group: 1, group_name: group.name, publication_status: 'published' },
];
axios.defaults.adapter = async (config) => {
  const path = config.url.split('?')[0];
  let data;
  if (path === '/home/') data = { due_count: 42, review_count: 8, recall_count: 6, new_remaining: 7, decks, assignments, today: [], links: {} };
  else if (path === '/groups/') data = [group];
  else if (path === '/groups/1/schedule/day/') data = { date: '2026-11-07', timezone: 'Asia/Tehran', slots: [1, 2, 3, 4].map((period) => ({ weekday: 0, period, subject: period === 2 ? null : period, subject_name: period === 1 ? 'نام درس بسیار بلند برای آزمایش بزرگ‌نمایی و خوانایی متن فارسی' : period === 2 ? null : 'ریاضی' })) };
  else if (path === '/decks/') data = { count: 2, results: decks, next: null, previous: null };
  else if (path === '/assignments/') data = { count: assignments.length, results: assignments, next: null, previous: null };
  else if (path === '/subjects/') data = { count: subjects.length, results: subjects, next: null, previous: null };
  else if (path === '/categories/') data = { count: 0, results: [], next: null };
  else throw new Error('این پیش‌نمایش فقط خواندنی است.');
  return { data, status: 200, statusText: 'OK', headers: {}, config };
};
const { default: Layout } = await import('../src/components/Layout/Layout');
const { default: DashboardHome } = await import('../src/pages/DashboardHome/DashboardHome');
const { default: AssignmentsPage } = await import('../src/pages/AssignmentsPage/AssignmentsPage');
const { Routes, Route } = await import('react-router-dom');
const root = ReactDOM.createRoot(document.getElementById('root'));
localStorage.setItem('theme', params.get('theme') === 'light' ? 'light' : 'dark');
const viewport = Number(params.get('viewport'));
if ([390, 768, 1024, 1440].includes(viewport)) {
  params.delete('viewport');
  root.render(<iframe title={`Dashboard at ${viewport}px`} src={`/tests/preview.html?${params}`}
    style={{ display: 'block', width: viewport, height: '100vh', border: 0, marginInline: 'auto' }} />);
} else {
  const page = params.get('page') === 'assignments' ? '/assignments' : '/';
  root.render(<MemoryRouter initialEntries={[page]}><ThemeProvider><AuthContext.Provider value={{ token: 'fixture', user: { username: 'sample' }, logout: () => {} }}><ToastProvider><Routes>
    <Route element={<Layout />}>
      <Route path="/" element={<DashboardHome />} />
      <Route path="/assignments" element={<AssignmentsPage />} />
    </Route>
  </Routes></ToastProvider></AuthContext.Provider></ThemeProvider></MemoryRouter>);
}
