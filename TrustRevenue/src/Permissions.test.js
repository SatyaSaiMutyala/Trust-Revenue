import { render, screen, act, within, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { ThemeProvider } from '@mui/material/styles';
import App from './App';
import { store } from './app/store';
import theme from './theme';
import { ToastProvider } from './components/common/Toast';
import { setTab, setChannelTab, setLeadView } from './features/ui/uiSlice';
import { restoreSession } from './features/auth/authSlice';
import { setAuthToken } from './services/apiClient';
import { api } from './services/api';
import { installMockApi, DEMO_TOKEN, DEMO_USER } from './testUtils/mockApi';

jest.setTimeout(30000);

/** Signs in as an account with the given role / channel scope. */
const signInAs = async (overrides) => {
  const who = { ...DEMO_USER, ...overrides };
  installMockApi({
    'GET /auth/me': (_b, { token }) =>
      token === DEMO_TOKEN ? { status: 200, body: { user: who } } : { status: 401, body: { error: 'nope' } },
  });
  store.dispatch(api.util.resetApiState());
  setAuthToken(DEMO_TOKEN);
  await store.dispatch(restoreSession());
  render(
    <Provider store={store}>
      <ThemeProvider theme={theme}>
        <ToastProvider>
          <App />
        </ToastProvider>
      </ThemeProvider>
    </Provider>
  );
};

const sidebar = () => document.querySelector('aside');
const main = () => document.querySelector('main');
const goTo = (...actions) => act(() => { actions.forEach((a) => store.dispatch(a)); });

/* ---------------- channel scope ---------------- */

test('the sidebar shows only the channels the account is scoped to', async () => {
  await signInAs({ channels: ['d2c', 'govt'] });

  await waitFor(() => expect(within(sidebar()).getByText('D2C')).toBeInTheDocument());
  expect(within(sidebar()).getByText('Government')).toBeInTheDocument();
  expect(within(sidebar()).queryByText('B2B')).not.toBeInTheDocument();
  expect(within(sidebar()).queryByText('Corporate')).not.toBeInTheDocument();
  expect(within(sidebar()).queryByText('Hospitals & Clinics')).not.toBeInTheDocument();
});

test('"all" access still shows every channel', async () => {
  await signInAs({ channels: 'all' });

  await waitFor(() => expect(within(sidebar()).getByText('D2C')).toBeInTheDocument());
  for (const name of ['B2B', 'Corporate', 'Government', 'Hospitals & Clinics']) {
    expect(within(sidebar()).getByText(name)).toBeInTheDocument();
  }
});

test('an out-of-scope channel renders a locked panel instead of firing requests', async () => {
  await signInAs({ channels: ['d2c'] });
  goTo(setTab('b2b'));

  expect(await screen.findByText(/No access to B2B/i)).toBeInTheDocument();
  expect(screen.getByText(/An Admin can widen your channel access/i)).toBeInTheDocument();
  // the channel sub-tabs never mount, so nothing asks the API for b2b data
  expect(within(main()).queryByRole('button', { name: /LEDGER/i })).not.toBeInTheDocument();
});

/* ---------------- role: leads ---------------- */

test('a Viewer gets the pipeline read-only — no Add, no row actions, no stage dropdown', async () => {
  await signInAs({ role: 'Viewer' });
  goTo(setTab('d2c'), setChannelTab('leads'), setLeadView('list'));

  await screen.findByText('Lead 1');
  expect(screen.getByText(/read-only access/i)).toBeInTheDocument();
  expect(within(main()).queryByRole('button', { name: /Add Lead/i })).not.toBeInTheDocument();

  const row = within(main()).getByText('Lead 1').closest('tr');
  expect(within(row).queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  expect(within(row).queryByRole('button', { name: '✕' })).not.toBeInTheDocument();
  expect(within(row).queryByRole('combobox')).not.toBeInTheDocument();
});

test('a Manager keeps every pipeline control', async () => {
  await signInAs({ role: 'Manager' });
  goTo(setTab('d2c'), setChannelTab('leads'), setLeadView('list'));

  await screen.findByText('Lead 1');
  expect(screen.queryByText(/read-only access/i)).not.toBeInTheDocument();
  expect(within(main()).getByRole('button', { name: /Add Lead/i })).toBeInTheDocument();

  const row = within(main()).getByText('Lead 1').closest('tr');
  expect(within(row).getByRole('button', { name: 'Edit' })).toBeInTheDocument();
  expect(within(row).getByRole('combobox')).toBeInTheDocument();
});

/* ---------------- role: accounts ---------------- */

test('a Viewer can still open account metrics but cannot delete', async () => {
  await signInAs({ role: 'Viewer' });
  goTo(setTab('d2c'), setChannelTab('accounts'));

  await screen.findByText('Account 1');
  const row = within(main()).getByText('Account 1').closest('tr');
  // reading and exporting stay available — only the write is withheld
  expect(within(row).getByRole('button', { name: /Business Metrics/i })).toBeInTheDocument();
  expect(within(row).queryByRole('button', { name: '✕' })).not.toBeInTheDocument();
});

/* ---------------- role: team ---------------- */

test('a Manager cannot reach the team screen at all', async () => {
  await signInAs({ role: 'Manager' });
  goTo(setTab('users'));

  // it used to render read-only; settings are now closed to non-Admins outright
  expect(await screen.findByText(/Settings is Admin only/i)).toBeInTheDocument();
  expect(within(main()).queryByText('Teammate 2')).not.toBeInTheDocument();
});

test('an Admin manages the team', async () => {
  await signInAs({ role: 'Admin' });
  goTo(setTab('users'));

  await screen.findByText('Teammate 2');
  expect(screen.queryByText(/read-only access/i)).not.toBeInTheDocument();
  const row = within(main()).getByText('Teammate 2').closest('tr');
  expect(within(row).getByRole('button', { name: 'Disable' })).toBeInTheDocument();
});

/* ---------------- role: settings ---------------- */

test('a Viewer cannot reach commission tiers or pick-lists', async () => {
  await signInAs({ role: 'Viewer' });

  goTo(setTab('influencers'));
  expect(await screen.findByText(/Settings is Admin only/i)).toBeInTheDocument();
  expect(screen.queryByDisplayValue('Primary Partner')).not.toBeInTheDocument();

  goTo(setTab('options'));
  expect(await screen.findByText(/Settings is Admin only/i)).toBeInTheDocument();
  expect(within(main()).queryByText('Lead sources')).not.toBeInTheDocument();
});

/* ---------------- settings are Admin-only ---------------- */

test('a non-Admin never sees the Settings section in the sidebar', async () => {
  await signInAs({ role: 'Manager' });

  await waitFor(() => expect(within(sidebar()).getByText('D2C')).toBeInTheDocument());
  expect(within(sidebar()).queryByText('Settings')).not.toBeInTheDocument();
  expect(within(sidebar()).queryByText('Users')).not.toBeInTheDocument();
  expect(within(sidebar()).queryByText('Influencer Shares')).not.toBeInTheDocument();
  expect(within(sidebar()).queryByText('Dropdowns')).not.toBeInTheDocument();
});

test('an Admin does', async () => {
  await signInAs({ role: 'Admin' });

  await waitFor(() => expect(within(sidebar()).getByText('Settings')).toBeInTheDocument());
  expect(within(sidebar()).getByText('Users')).toBeInTheDocument();
  expect(within(sidebar()).getByText('Influencer Shares')).toBeInTheDocument();
  expect(within(sidebar()).getByText('Dropdowns')).toBeInTheDocument();
});

test('landing on a settings page as a non-Admin shows the locked panel, not the page', async () => {
  await signInAs({ role: 'Manager' });

  for (const t of ['users', 'influencers', 'options']) {
    goTo(setTab(t));
    expect(await screen.findByText(/Settings is Admin only/i)).toBeInTheDocument();
    expect(within(main()).queryByRole('button', { name: /Add User/i })).not.toBeInTheDocument();
  }
});
