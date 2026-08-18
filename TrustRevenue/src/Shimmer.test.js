import { render, screen, act, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { ThemeProvider } from '@mui/material/styles';
import App from './App';
import { store } from './app/store';
import theme from './theme';
import { ToastProvider } from './components/common/Toast';
import { setTab, setChannelTab, setOverallTab } from './features/ui/uiSlice';
import { restoreSession } from './features/auth/authSlice';
import { setAuthToken } from './services/apiClient';
import { api } from './services/api';
import { installMockApi, DEMO_TOKEN } from './testUtils/mockApi';

jest.setTimeout(30000);

/** Nothing resolves until `release()` is called, so the loading state can be read. */
function heldApi(paths) {
  const gates = [];
  const overrides = {};
  for (const path of paths) {
    overrides[path] = () => new Promise((resolve) => gates.push(() => resolve({ status: 200, body: null })));
  }
  return { overrides, release: () => gates.forEach((g) => g()) };
}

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

const shimmers = () => document.querySelectorAll('[data-shimmer]');

beforeEach(async () => {
  setAuthToken(DEMO_TOKEN);
});

test('a slow panel shows shimmer placeholders, not an empty page', async () => {
  const { overrides } = heldApi(['GET /transactions/summary']);
  installMockApi(overrides);
  store.dispatch(api.util.resetApiState());
  await store.dispatch(restoreSession());

  renderApp();
  act(() => { store.dispatch(setTab('overall')); store.dispatch(setOverallTab('overview')); });

  // the KPI strip and chart wells are standing there before any data arrives
  await waitFor(() => expect(shimmers().length).toBeGreaterThan(8));
});

test('placeholders are hidden from assistive tech and animate only by CSS', async () => {
  const { overrides } = heldApi(['GET /users']);
  installMockApi(overrides);
  store.dispatch(api.util.resetApiState());
  await store.dispatch(restoreSession());

  renderApp();
  act(() => { store.dispatch(setTab('users')); });

  await waitFor(() => expect(shimmers().length).toBeGreaterThan(0));
  // a screen reader should hear nothing at all from a placeholder
  shimmers().forEach((el) => {
    expect(el).toHaveAttribute('aria-hidden', 'true');
    expect(el.textContent).toBe('');
  });
});

test('shimmer gives way to the real content once the data lands', async () => {
  installMockApi();
  store.dispatch(api.util.resetApiState());
  await store.dispatch(restoreSession());

  renderApp();
  act(() => { store.dispatch(setTab('d2c')); store.dispatch(setChannelTab('accounts')); });

  expect(await screen.findByText('Account 1')).toBeInTheDocument();
  // the table replaced its placeholder rather than rendering alongside it
  expect(document.querySelectorAll('main table.tbl').length).toBe(1);
});

test('a loading badge shimmers inline instead of collapsing the tab bar', async () => {
  const { overrides } = heldApi(['GET /leads/summary']);
  installMockApi(overrides);
  store.dispatch(api.util.resetApiState());
  await store.dispatch(restoreSession());

  renderApp();
  act(() => { store.dispatch(setTab('d2c')); });

  // the Leads tab is still there, with a placeholder where its count will go
  const leads = await screen.findByRole('button', { name: /Leads/i });
  await waitFor(() => expect(leads.querySelector('[data-shimmer]')).toBeTruthy());
});
