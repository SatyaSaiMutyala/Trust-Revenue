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

const useApi = (overrides) => {
  ({ calls } = installMockApi(overrides));
  store.dispatch(api.util.resetApiState());
};

beforeEach(async () => {
  useApi();
  setAuthToken(DEMO_TOKEN);
  await store.dispatch(restoreSession());
});

const renderApp = () =>
  render(
    <Provider store={store}>
      <ThemeProvider theme={theme}>
        <ToastProvider>
          <App />
        </ToastProvider>
      </ThemeProvider>
    </Provider>
  );

const renderOptions = async () => {
  renderApp();
  act(() => { store.dispatch(setTab('options')); });
  await screen.findByText('Lead sources');
};

const sent = (key) => calls.filter((c) => c.key === key);
/** The card for one pick-list, found by its heading. */
const card = (title) => screen.getByText(title).closest('.MuiPaper-root');

test('the pick-lists are read from the API, not from a bundled file', async () => {
  await renderOptions();

  expect(sent('GET /options').length).toBeGreaterThan(0);
  expect(within(card('Lead sources')).getByText('Health camp')).toBeInTheDocument();
  expect(within(card('Pipeline stages')).getByText('Negotiation')).toBeInTheDocument();
  expect(within(card('User roles')).getByText('Analyst')).toBeInTheDocument();
});

test('adding an option posts it and the chip appears', async () => {
  const user = userEvent.setup();
  await renderOptions();

  await user.type(within(card('Lead sources')).getByPlaceholderText(/Add lead sources/i), 'Radio ad{Enter}');

  await waitFor(() => expect(sent('POST /options/sources')).toHaveLength(1));
  expect(sent('POST /options/sources')[0].body).toEqual({ value: 'Radio ad' });
  expect(await screen.findByText('Added “Radio ad”')).toBeInTheDocument();
  await waitFor(() => expect(within(card('Lead sources')).getByText('Radio ad')).toBeInTheDocument());
});

test('a duplicate is refused by the server and the typed value is handed back', async () => {
  const user = userEvent.setup();
  await renderOptions();

  const field = within(card('Lead sources')).getByPlaceholderText(/Add lead sources/i);
  await user.type(field, 'Website{Enter}');

  expect(await screen.findByText('That option already exists')).toBeInTheDocument();
  // the value returns to the box so it can be corrected rather than retyped
  await waitFor(() => expect(field).toHaveValue('Website'));
});

test('removing an option asks first, then deletes', async () => {
  const user = userEvent.setup();
  await renderOptions();

  const chip = within(card('Lead sources')).getByText('Health camp').closest('span');
  await user.click(within(chip).getByRole('button'));

  expect(await screen.findByText(/Remove “Health camp” from lead sources\?/)).toBeInTheDocument();
  await user.click(screen.getAllByRole('button', { name: 'Remove' }).at(-1));

  await waitFor(() => expect(sent('DELETE /options/sources/Health%20camp')).toHaveLength(1));
  await waitFor(() => expect(within(card('Lead sources')).queryByText('Health camp')).not.toBeInTheDocument());
});

test('removing a stage reports the leads it left behind', async () => {
  const user = userEvent.setup();
  await renderOptions();

  const chip = within(card('Pipeline stages')).getByText('Qualified').closest('span');
  await user.click(within(chip).getByRole('button'));
  expect(await screen.findByText(/pipeline reports them separately/i)).toBeInTheDocument();
  await user.click(screen.getAllByRole('button', { name: 'Remove' }).at(-1));

  expect(await screen.findByText(/2 lead\(s\) are still in that stage/)).toBeInTheDocument();
});

test('reset asks first, then restores the defaults', async () => {
  const user = userEvent.setup();
  await renderOptions();

  await user.type(within(card('Lead sources')).getByPlaceholderText(/Add lead sources/i), 'Temporary{Enter}');
  await waitFor(() => expect(within(card('Lead sources')).getByText('Temporary')).toBeInTheDocument());

  await user.click(within(card('Lead sources')).getByRole('button', { name: 'Reset' }));
  await user.click(await screen.findByRole('button', { name: 'Reset', hidden: false }));

  await waitFor(() => expect(sent('POST /options/sources/reset')).toHaveLength(1));
  await waitFor(() => expect(within(card('Lead sources')).queryByText('Temporary')).not.toBeInTheDocument());
});

test('the test registry is the server-merged list, and only custom tests are removable', async () => {
  await renderOptions();

  await waitFor(() => expect(sent('GET /options/tests/registry').length).toBeGreaterThan(0));
  // popular tests carry their conditions; auto tests carry how often they were seen
  expect(await screen.findByText('HbA1c')).toBeInTheDocument();
  expect(screen.getByText('Cholesterol · Cardiac')).toBeInTheDocument();
  expect(screen.getByText('41×')).toBeInTheDocument();

  const popular = screen.getByText('HbA1c').closest('span');
  expect(within(popular).queryByRole('button')).toBeNull();
  const custom = screen.getByText('House Custom Panel').closest('span');
  expect(within(custom).getByRole('button')).toBeInTheDocument();
});

test('a source added here is offered by the lead form straight away', async () => {
  const user = userEvent.setup();
  await renderOptions();

  await user.type(within(card('Lead sources')).getByPlaceholderText(/Add lead sources/i), 'Radio ad{Enter}');
  await waitFor(() => expect(sent('POST /options/sources')).toHaveLength(1));

  // the mutation invalidates the tag the lead form reads, so no reload is needed
  act(() => {
    store.dispatch(setTab('d2c'));
    store.dispatch(setChannelTab('leads'));
    store.dispatch(setLeadView('list'));
  });
  await user.click(await screen.findByRole('button', { name: /Add Lead/i }));

  const dialog = await screen.findByRole('dialog');
  await user.click(within(dialog).getAllByRole('combobox').find((c) => c.textContent === 'Champion referral'));
  expect(await screen.findByRole('option', { name: 'Radio ad' })).toBeInTheDocument();
});
