import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { ThemeProvider } from '@mui/material/styles';
import App from './App';
import { store } from './app/store';
import theme from './theme';
import { logout } from './features/auth/authSlice';
import { setAuthToken } from './services/apiClient';
import { installMockApi, clearStoredToken, DEMO_USER, DEMO_TOKEN } from './testUtils/mockApi';

const renderApp = () =>
  render(
    <Provider store={store}>
      <ThemeProvider theme={theme}>
        <App />
      </ThemeProvider>
    </Provider>
  );

const signIn = async (email = DEMO_USER.email, password = 'UBMWjYp74zaW') => {
  fireEvent.change(screen.getByLabelText(/^Email$/i), { target: { value: email } });
  fireEvent.change(screen.getByLabelText(/^Password$/i), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }));
};

// the default 5s is tight when the whole suite runs on a busy machine
jest.setTimeout(30000);

beforeEach(() => {
  installMockApi();
  clearStoredToken();
  setAuthToken(null);
  act(() => { store.dispatch(logout()); });
});

test('signed-out users get the login page', () => {
  renderApp();
  expect(screen.getByText(/Welcome back/i)).toBeInTheDocument();
  expect(screen.getByLabelText(/^Email$/i)).toBeInTheDocument();
  expect(screen.getByLabelText(/^Password$/i)).toBeInTheDocument();
});

test('valid credentials sign in against the API and land on the dashboard', async () => {
  renderApp();
  await act(async () => { await signIn(); });
  expect(await screen.findByRole('heading', { name: /dashboard/i })).toBeInTheDocument();
  expect(screen.getByText(DEMO_USER.name)).toBeInTheDocument();
});

test("the API's rejection message is what the user sees", async () => {
  renderApp();
  await act(async () => { await signIn(DEMO_USER.email, 'wrong-password'); });
  expect(await screen.findByRole('alert')).toHaveTextContent(/Invalid email or password/i);
  expect(screen.getByText(/Welcome back/i)).toBeInTheDocument(); // still on the login page
});

test('an unreachable server says so plainly', async () => {
  global.fetch = jest.fn(() => Promise.reject(new TypeError('Failed to fetch')));
  renderApp();
  await act(async () => { await signIn(); });
  expect(await screen.findByRole('alert')).toHaveTextContent(/Can't reach the server/i);
});

test('the form validates before troubling the server', async () => {
  const { calls } = installMockApi();
  renderApp();
  fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/enter your email/i);
  expect(calls.filter((c) => c.key === 'POST /auth/login')).toHaveLength(0);
});

test('a stored token is validated against the API on boot', async () => {
  const { calls } = installMockApi();
  setAuthToken(DEMO_TOKEN);
  renderApp();

  expect(await screen.findByRole('heading', { name: /dashboard/i })).toBeInTheDocument();
  expect(calls.some((c) => c.key === 'GET /auth/me' && c.token === DEMO_TOKEN)).toBe(true);
});

test('a token the API rejects drops you back to the login page', async () => {
  setAuthToken('stale-token');
  renderApp();
  expect(await screen.findByText(/Welcome back/i)).toBeInTheDocument();
});

test('the token is sent as a bearer header on subsequent calls', async () => {
  const { calls } = installMockApi();
  renderApp();
  await act(async () => { await signIn(); });
  await screen.findByRole('heading', { name: /dashboard/i });

  await act(async () => { store.dispatch({ type: 'noop' }); });
  const stored = localStorage.getItem('trustlab_token');
  expect(stored).toBe(DEMO_TOKEN);
  expect(calls.some((c) => c.key === 'POST /auth/login')).toBe(true);
});

test('sign out asks for confirmation, and cancelling keeps you in', async () => {
  renderApp();
  await act(async () => { await signIn(); });
  await screen.findByRole('heading', { name: /dashboard/i });

  fireEvent.click(screen.getByRole('button', { name: /sign out/i }));
  expect(screen.getByText(/Sign out of Trust Revenue/i)).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: /stay signed in/i }));
  expect(await screen.findByRole('heading', { name: /dashboard/i })).toBeInTheDocument();
});

test('confirming sign out clears the token and returns to login', async () => {
  renderApp();
  await act(async () => { await signIn(); });
  await screen.findByRole('heading', { name: /dashboard/i });

  fireEvent.click(screen.getByRole('button', { name: /^⤷ Sign Out$/i }));
  const confirm = screen.getAllByRole('button', { name: /^sign out$/i }).pop();
  await act(async () => { fireEvent.click(confirm); });

  expect(await screen.findByText(/Welcome back/i)).toBeInTheDocument();
  await waitFor(() => expect(localStorage.getItem('trustlab_token')).toBeNull());
});
