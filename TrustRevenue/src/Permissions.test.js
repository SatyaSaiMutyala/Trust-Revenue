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

test('the team screen is Admin-only to change — a Manager sees it read-only', async () => {
  await signInAs({ role: 'Manager' });
  goTo(setTab('users'));

  await screen.findByText('Teammate 2');
  expect(screen.getByText(/read-only access/i)).toBeInTheDocument();
  expect(within(main()).queryByRole('button', { name: /Add User/i })).not.toBeInTheDocument();

  const row = within(main()).getByText('Teammate 2').closest('tr');
  expect(within(row).queryByRole('button', { name: 'Disable' })).not.toBeInTheDocument();
  expect(within(row).queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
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

test('a Viewer cannot edit commission tiers or pick-lists', async () => {
  await signInAs({ role: 'Viewer' });

  goTo(setTab('influencers'));
  await screen.findByDisplayValue('Primary Partner');
  expect(screen.getByText(/read-only access/i)).toBeInTheDocument();
  expect(within(main()).queryByRole('button', { name: /Add influencer/i })).not.toBeInTheDocument();
  expect(within(main()).queryByRole('button', { name: /Add tier/i })).not.toBeInTheDocument();

  goTo(setTab('options'));
  await screen.findByText('Lead sources');
  expect(within(main()).queryByPlaceholderText(/Add lead sources/i)).not.toBeInTheDocument();
  expect(within(main()).queryByRole('button', { name: 'Reset' })).not.toBeInTheDocument();
});
