import { render, screen, act, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { ThemeProvider } from '@mui/material/styles';
import App from './App';
import { store } from './app/store';
import theme from './theme';
import { ToastProvider } from './components/common/Toast';
import { setTab, setChannelTab } from './features/ui/uiSlice';
import { restoreSession } from './features/auth/authSlice';
import { setAuthToken } from './services/apiClient';
import { api } from './services/api';
import { installMockApi, DEMO_TOKEN } from './testUtils/mockApi';

jest.setTimeout(30000);

let calls;

const useApi = (overrides) => {
  ({ calls } = installMockApi(overrides));
  store.dispatch(api.util.resetApiState());
};

beforeEach(async () => {
  useApi();
  setAuthToken(DEMO_TOKEN);
  await store.dispatch(restoreSession());
});

const renderAccounts = async () => {
  render(
    <Provider store={store}>
      <ThemeProvider theme={theme}>
        <ToastProvider>
          <App />
        </ToastProvider>
      </ThemeProvider>
    </Provider>
  );
  act(() => {
    store.dispatch(setTab('d2c'));
    store.dispatch(setChannelTab('accounts'));
  });
  await screen.findByText('Account 1');
};

const sent = (key) => calls.filter((c) => c.key === key);

test('the account book reads from the API, scoped to the channel', async () => {
  await renderAccounts();

  const list = sent('GET /accounts').at(-1);
  expect(list.params.get('channel')).toBe('d2c');
  expect(list.params.get('page')).toBe('1');
  expect(list.params.get('limit')).toBe('12');

  // a b2b account belongs to another channel and must not leak in
  expect(screen.queryByText('Nova Reference Lab')).not.toBeInTheDocument();
});

test('KPI tiles come from /accounts/summary, not from the visible page', async () => {
  await renderAccounts();

  expect(sent('GET /accounts/summary').length).toBeGreaterThan(0);
  // two d2c accounts at ₹50,000 + ₹60,000 = ₹1.10 L monthly, ₹13.20 L annual
  expect(await screen.findByText('₹1.10 L')).toBeInTheDocument();
  expect(await screen.findByText('₹13.20 L')).toBeInTheDocument();
});

test('search is debounced and rides the query string', async () => {
  const user = userEvent.setup();
  await renderAccounts();

  await user.type(screen.getByPlaceholderText(/Search name/i), 'Account 2');

  await waitFor(() => {
    expect(sent('GET /accounts').at(-1).params.get('search')).toBe('Account 2');
  });
  expect(await screen.findByText(/matching “Account 2”/)).toBeInTheDocument();
});

test('a search with no hits explains itself instead of showing the convert hint', async () => {
  const user = userEvent.setup();
  await renderAccounts();

  await user.type(screen.getByPlaceholderText(/Search name/i), 'nothing-here');
  expect(await screen.findByText(/No accounts match “nothing-here”/)).toBeInTheDocument();
});

test('business metrics fetch on open and are not requested while closed', async () => {
  const user = userEvent.setup();
  await renderAccounts();

  expect(sent('GET /accounts/ac1/metrics')).toHaveLength(0);

  const row = screen.getByText('Account 1').closest('tr');
  await user.click(within(row).getByRole('button', { name: /Business Metrics/i }));

  await waitFor(() => expect(sent('GET /accounts/ac1/metrics')).toHaveLength(1));
  expect(await screen.findByText(/Monthly sales — last 12 months/i)).toBeInTheDocument();
  // 1000+2000+…+12000 = 78,000
  expect(await screen.findByText('₹78,000')).toBeInTheDocument();
});

test('removing an account asks first, then deletes', async () => {
  const user = userEvent.setup();
  await renderAccounts();

  const row = screen.getByText('Account 1').closest('tr');
  await user.click(within(row).getByRole('button', { name: '✕' }));
  expect(await screen.findByText(/Remove “Account 1” from the account book\?/)).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Remove' }));
  await waitFor(() => expect(sent('DELETE /accounts/ac1')).toHaveLength(1));
  await waitFor(() => expect(screen.queryByText('Account 1')).not.toBeInTheDocument());
  expect(await screen.findByText('Account removed')).toBeInTheDocument();
});

test('a refused delete surfaces the API error and keeps the row', async () => {
  const user = userEvent.setup();
  useApi({ 'DELETE /accounts/:id': () => ({ status: 403, body: { error: 'No access to the d2c channel' } }) });
  await renderAccounts();

  const row = screen.getByText('Account 1').closest('tr');
  await user.click(within(row).getByRole('button', { name: '✕' }));
  await user.click(await screen.findByRole('button', { name: 'Remove' }));

  expect(await screen.findByText('No access to the d2c channel')).toBeInTheDocument();
  expect(screen.getByText('Account 1')).toBeInTheDocument();
});
