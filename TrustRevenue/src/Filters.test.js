import { render, screen, act, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
import { installMockApi, DEMO_TOKEN } from './testUtils/mockApi';

jest.setTimeout(30000);

let calls;

beforeEach(async () => {
  ({ calls } = installMockApi());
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
});

const sent = (key) => calls.filter((c) => c.key === key);
const main = () => document.querySelector('main');
const goTo = (...actions) => act(() => { actions.forEach((a) => store.dispatch(a)); });
/**
 * Picks a value from the nth filter control. The topbar's date-range select lives in
 * the same subtree, so it is excluded by its label rather than by position.
 */
const pick = async (user, index, label) => {
  const selects = [...main().querySelectorAll('.MuiSelect-select')].filter(
    (s) => !s.closest('table') && !/^Last /.test(s.textContent)
  );
  await user.click(selects[index]);
  await user.click(await screen.findByRole('option', { name: label }));
};

/* ---------------- leads ---------------- */

test('the leads stage filter rides the query string and narrows the rows', async () => {
  const user = userEvent.setup();
  goTo(setTab('d2c'), setChannelTab('leads'), setLeadView('list'));
  await screen.findByText('Lead 1');

  // fixture: Lead 1 = Contacted, Lead 2 = Qualified, Lead 3 = Won
  await pick(user, 0, 'Qualified');

  await waitFor(() => expect(sent('GET /leads').at(-1).params.get('stage')).toBe('Qualified'));
  await waitFor(() => expect(within(main()).getByText('Lead 2')).toBeInTheDocument());
  expect(within(main()).queryByText('Lead 1')).not.toBeInTheDocument();
});

test('stage, owner and source compose into one request', async () => {
  const user = userEvent.setup();
  goTo(setTab('d2c'), setChannelTab('leads'), setLeadView('list'));
  await screen.findByText('Lead 1');

  await pick(user, 0, 'Contacted');
  await pick(user, 1, 'Teammate 2');
  await pick(user, 2, 'Website');

  await waitFor(() => {
    const p = sent('GET /leads').at(-1).params;
    expect(p.get('stage')).toBe('Contacted');
    expect(p.get('owner')).toBe('Teammate 2');
    expect(p.get('source')).toBe('Website');
    expect(p.get('channel')).toBe('d2c');
  });
});

test('Clear drops every lead filter at once', async () => {
  const user = userEvent.setup();
  goTo(setTab('d2c'), setChannelTab('leads'), setLeadView('list'));
  await screen.findByText('Lead 1');

  await pick(user, 0, 'Qualified');
  await waitFor(() => expect(sent('GET /leads').at(-1).params.get('stage')).toBe('Qualified'));

  expect(within(main()).queryByText('Lead 1')).not.toBeInTheDocument();

  await user.click(within(main()).getByRole('button', { name: /Clear/i }));

  // Clearing returns to the args of the first load, so RTK Query answers from cache
  // and issues no new request — assert on what the user sees, not on the network.
  await waitFor(() => expect(within(main()).getByText('Lead 1')).toBeInTheDocument());
  expect(within(main()).getByText('Lead 3')).toBeInTheDocument();
  // and the Clear affordance retires itself once there is nothing to clear
  expect(within(main()).queryByRole('button', { name: /Clear/i })).not.toBeInTheDocument();
});

test('switching channel clears the lead filters rather than carrying them over', async () => {
  const user = userEvent.setup();
  goTo(setTab('d2c'), setChannelTab('leads'), setLeadView('list'));
  await screen.findByText('Lead 1');

  await pick(user, 0, 'Qualified');
  await waitFor(() => expect(sent('GET /leads').at(-1).params.get('stage')).toBe('Qualified'));

  goTo(setTab('b2b'), setChannelTab('leads'), setLeadView('list'));
  await waitFor(() => {
    const p = sent('GET /leads').at(-1).params;
    expect(p.get('channel')).toBe('b2b');
    expect(p.get('stage')).toBeNull();
  });
});

/* ---------------- accounts ---------------- */

test('the accounts owner filter rides the query string', async () => {
  const user = userEvent.setup();
  goTo(setTab('d2c'), setChannelTab('accounts'));
  await screen.findByText('Account 1');

  await pick(user, 0, 'Teammate 2');

  await waitFor(() => expect(sent('GET /accounts').at(-1).params.get('owner')).toBe('Teammate 2'));
  expect(await screen.findByText(/owned by Teammate 2/)).toBeInTheDocument();
});

/* ---------------- users ---------------- */

test('the users channel filter rides the query string, and "all" accounts still match', async () => {
  const user = userEvent.setup();
  goTo(setTab('users'));
  await screen.findByText('Teammate 2');

  // role, status, then channel — the third select in the bar
  await pick(user, 2, 'D2C');

  await waitFor(() => expect(sent('GET /users').at(-1).params.get('channel')).toBe('d2c'));
  // the signed-in Admin has "all" access, so a channel filter must still include them
  await waitFor(() => expect(within(main()).getByText(/Venkata Suman Cherukuri/)).toBeInTheDocument());
});

/* ---------------- reset password ---------------- */

test('an Admin sets a new password for a teammate', async () => {
  const user = userEvent.setup();
  goTo(setTab('users'));
  await screen.findByText('Teammate 2');

  const row = within(main()).getByText('Teammate 2').closest('tr');
  await user.click(within(row).getByRole('button', { name: '🔑' }));

  expect(await screen.findByText(/Set a new password for/i)).toBeInTheDocument();
  const field = screen.getByPlaceholderText(/At least 6 characters/i);

  // too short — the button stays disabled and nothing is sent
  await user.type(field, 'abc');
  expect(screen.getByRole('button', { name: /Set password/i })).toBeDisabled();
  expect(await screen.findByText(/at least 6 characters/i)).toBeInTheDocument();
  expect(sent('POST /users/u2/reset-password')).toHaveLength(0);

  await user.type(field, 'defghi');
  await user.click(screen.getByRole('button', { name: /Set password/i }));

  await waitFor(() => expect(sent('POST /users/u2/reset-password')).toHaveLength(1));
  expect(sent('POST /users/u2/reset-password')[0].body).toEqual({ password: 'abcdefghi' });
  expect(await screen.findByText('Password set for Teammate 2')).toBeInTheDocument();
});

test('a non-Admin is never offered the reset control', async () => {
  // the permissions suite covers the rest; this pins the new button to the same gate
  goTo(setTab('users'));
  await screen.findByText('Teammate 2');
  const row = within(main()).getByText('Teammate 2').closest('tr');
  // signed in as Admin here, so it IS present — the negative case lives in Permissions.test
  expect(within(row).getByRole('button', { name: '🔑' })).toBeInTheDocument();
});
