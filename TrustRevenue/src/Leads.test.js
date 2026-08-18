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

// typing a whole form through user-event in jsdom is slow; 5s is not enough
jest.setTimeout(30000);

let calls;

/**
 * `store` is a module singleton, so a lead deleted in one test would otherwise
 * still be missing from the cache in the next. Reset the cache, not just the mock.
 */
const useApi = (overrides) => {
  ({ calls } = installMockApi(overrides));
  store.dispatch(api.util.resetApiState());
};

beforeEach(async () => {
  useApi();
  setAuthToken(DEMO_TOKEN);
  await store.dispatch(restoreSession());
});

const renderLeads = async (view = 'list') => {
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
    store.dispatch(setChannelTab('leads'));
    store.dispatch(setLeadView(view));
  });
  await screen.findByText('Lead 1');
};

const sent = (key) => calls.filter((c) => c.key === key);

test('the pipeline reads from the API, not from local state', async () => {
  await renderLeads();

  // KPI tiles come from /leads/summary, which is unaffected by paging
  expect(await screen.findByText('Win Rate')).toBeInTheDocument();
  expect(sent('GET /leads/summary').length).toBeGreaterThan(0);

  // the list query carries channel + page + limit, per the pagination rule
  const list = sent('GET /leads').at(-1);
  expect(list.params.get('channel')).toBe('d2c');
  expect(list.params.get('page')).toBe('1');
  expect(list.params.get('limit')).toBe('12');

  // b2b leads belong to another channel and must not leak in
  expect(screen.queryByText('Nova Lab')).not.toBeInTheDocument();
});

test('search is debounced into one request and rides the query string', async () => {
  const user = userEvent.setup();
  await renderLeads();
  const before = sent('GET /leads').length;

  await user.type(screen.getByPlaceholderText(/Search name/i), 'Lead 2');

  await waitFor(() => {
    const last = sent('GET /leads').at(-1);
    expect(last.params.get('search')).toBe('Lead 2');
  });
  // six keystrokes, but the debounce collapses them into a single extra fetch
  expect(sent('GET /leads').length - before).toBeLessThanOrEqual(2);
  expect(await screen.findByText(/matching “Lead 2”/)).toBeInTheDocument();
});

test('changing a stage PATCHes the lead and shows the new value straight away', async () => {
  const user = userEvent.setup();
  await renderLeads();

  const row = screen.getByText('Lead 1').closest('tr');
  await user.click(within(row).getByRole('combobox'));
  await user.click(await screen.findByRole('option', { name: 'Qualified' }));

  await waitFor(() => expect(sent('PATCH /leads/ld1/stage')).toHaveLength(1));
  expect(sent('PATCH /leads/ld1/stage')[0].body).toEqual({ stage: 'Qualified' });
  await waitFor(() => expect(within(row).getByRole('combobox')).toHaveTextContent('Qualified'));
});

test('adding a lead posts the form and the new row appears', async () => {
  const user = userEvent.setup();
  await renderLeads();

  await user.click(screen.getByRole('button', { name: /Add Lead/i }));
  await user.type(await screen.findByPlaceholderText('First name'), 'Anita');
  await user.type(screen.getByPlaceholderText('Last name'), 'Rao');
  await user.type(screen.getByPlaceholderText('6-digit'), '500081');
  await user.click(screen.getByRole('button', { name: /Save lead/i }));

  await waitFor(() => expect(sent('POST /leads')).toHaveLength(1));
  const body = sent('POST /leads')[0].body;
  expect(body.channel).toBe('d2c');
  expect(body.name).toBe('Mr. Anita Rao');
  expect(body.pincode).toBe('500081');
  expect(await screen.findByText('Lead added')).toBeInTheDocument();
});

test('a missing pincode is refused before anything is sent', async () => {
  const user = userEvent.setup();
  await renderLeads();

  await user.click(screen.getByRole('button', { name: /Add Lead/i }));
  await user.type(await screen.findByPlaceholderText('First name'), 'Anita');
  await user.click(screen.getByRole('button', { name: /Save lead/i }));

  expect(await screen.findByText('Pincode is required')).toBeInTheDocument();
  expect(sent('POST /leads')).toHaveLength(0);
});

test('removing a lead asks first, then deletes', async () => {
  const user = userEvent.setup();
  await renderLeads();

  const row = screen.getByText('Lead 1').closest('tr');
  await user.click(within(row).getByRole('button', { name: '✕' }));
  expect(await screen.findByText(/Remove “Lead 1” from the pipeline\?/)).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Remove' }));
  await waitFor(() => expect(sent('DELETE /leads/ld1')).toHaveLength(1));
  await waitFor(() => expect(screen.queryByText('Lead 1')).not.toBeInTheDocument());
});

test('converting a won lead moves it to accounts', async () => {
  const user = userEvent.setup();
  await renderLeads();

  const row = screen.getByText('Lead 3').closest('tr');
  await user.click(within(row).getByRole('button', { name: /→ Account/i }));
  await user.click(await screen.findByRole('button', { name: 'Convert' }));

  await waitFor(() => expect(sent('POST /leads/ld3/convert')).toHaveLength(1));
  expect(store.getState().ui.channelTab).toBe('accounts');
});

test('a failed write surfaces the API error instead of losing it', async () => {
  const user = userEvent.setup();
  useApi({
    'PATCH /leads/:id/stage': () => ({ status: 403, body: { error: 'No access to the d2c channel' } }),
  });
  await renderLeads();

  const row = screen.getByText('Lead 1').closest('tr');
  const stageBefore = within(row).getByRole('combobox').textContent;

  await user.click(within(row).getByRole('combobox'));
  await user.click(await screen.findByRole('option', { name: 'Qualified' }));

  expect(await screen.findByText('No access to the d2c channel')).toBeInTheDocument();
  // the optimistic patch is rolled back, so the column never lies about the server
  await waitFor(() => expect(within(row).getByRole('combobox')).toHaveTextContent(stageBefore));
});
