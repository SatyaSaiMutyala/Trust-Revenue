import { render, screen, act, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { ThemeProvider } from '@mui/material/styles';
import App from './App';
import { store } from './app/store';
import theme from './theme';
import { ToastProvider } from './components/common/Toast';
import { setTab } from './features/ui/uiSlice';
import { restoreSession } from './features/auth/authSlice';
import { setAuthToken } from './services/apiClient';
import { api } from './services/api';
import { installMockApi, DEMO_TOKEN, DEMO_USER } from './testUtils/mockApi';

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

const renderUsers = async () => {
  render(
    <Provider store={store}>
      <ThemeProvider theme={theme}>
        <ToastProvider>
          <App />
        </ToastProvider>
      </ThemeProvider>
    </Provider>
  );
  act(() => { store.dispatch(setTab('users')); });
  await screen.findByText('Teammate 2');
};

const sent = (key) => calls.filter((c) => c.key === key);
const table = () => document.querySelector('main table.tbl');
// the sidebar and topbar carry the same names and buttons, so every lookup is scoped
const rowFor = (name) => within(table()).getByText(name).closest('tr');
const addUser = () => within(document.querySelector('main')).getAllByRole('button', { name: /Add User/i }).at(-1);

test('the team list is a paginated read, and the count comes from the envelope', async () => {
  await renderUsers();

  const list = sent('GET /users').find((c) => c.params.get('limit') === '12');
  expect(list.params.get('page')).toBe('1');
  expect(await screen.findByText(/4 team members/i)).toBeInTheDocument();
});

test('search and the role / status filters all ride the query string', async () => {
  const user = userEvent.setup();
  await renderUsers();

  await user.type(screen.getByPlaceholderText(/Search name or email/i), 'Teammate 2');
  await waitFor(() => {
    expect(sent('GET /users').at(-1).params.get('search')).toBe('Teammate 2');
  });

  await user.clear(screen.getByPlaceholderText(/Search name or email/i));
  // the filter bar is role / status / channel — name the one we mean rather than
  // counting from the end, which moved when the channel filter was added
  const statusSelect = within(document.querySelector('main')).getAllByRole('combobox')[1];
  await user.click(statusSelect);
  await user.click(await screen.findByRole('option', { name: 'Disabled only' }));

  await waitFor(() => {
    expect(sent('GET /users').at(-1).params.get('active')).toBe('false');
  });
  // Teammate 4 is the only disabled account in the fixture
  expect(await screen.findByText('Teammate 4')).toBeInTheDocument();
  expect(within(table()).queryByText('Teammate 2')).not.toBeInTheDocument();
});

test('adding a teammate posts the form and the row appears', async () => {
  const user = userEvent.setup();
  await renderUsers();

  await user.click(addUser());
  await user.type(await screen.findByPlaceholderText(/Anita Sharma/i), 'Nisha Reddy');
  await user.type(screen.getByPlaceholderText(/trustlab.co.in/i), 'nisha@trustlab.co.in');
  await user.type(screen.getByPlaceholderText(/At least 6 characters/i), 'nisha12345');
  await user.click(screen.getByRole('button', { name: /Save user/i }));

  await waitFor(() => expect(sent('POST /users')).toHaveLength(1));
  expect(sent('POST /users')[0].body).toMatchObject({
    name: 'Nisha Reddy',
    email: 'nisha@trustlab.co.in',
    role: 'Analyst',
    password: 'nisha12345',
  });
  expect(await screen.findByText('User added')).toBeInTheDocument();
  await waitFor(() => expect(within(table()).getByText('Nisha Reddy')).toBeInTheDocument());
});

test('a nameless user is refused before anything is sent', async () => {
  const user = userEvent.setup();
  await renderUsers();

  await user.click(addUser());
  await user.click(await screen.findByRole('button', { name: /Save user/i }));

  expect(await screen.findByText('Name is required')).toBeInTheDocument();
  expect(sent('POST /users')).toHaveLength(0);
});

test('disable is one PATCH and the server decides which way it flips', async () => {
  const user = userEvent.setup();
  await renderUsers();

  await user.click(within(rowFor('Teammate 2')).getByRole('button', { name: 'Disable' }));

  await waitFor(() => expect(sent('PATCH /users/u2/toggle')).toHaveLength(1));
  // no body — the endpoint toggles, so the client never guesses the next state
  expect(sent('PATCH /users/u2/toggle')[0].body).toBeUndefined();
  expect(await screen.findByText('Teammate 2 disabled')).toBeInTheDocument();
  await waitFor(() => expect(within(rowFor('Teammate 2')).getByRole('button', { name: 'Enable' })).toBeInTheDocument());
});

test('your own account cannot be disabled or removed from the UI', async () => {
  await renderUsers();

  const mine = rowFor(DEMO_USER.name);
  expect(within(mine).getByText(/· you/)).toBeInTheDocument();
  expect(within(mine).getByRole('button', { name: 'Disable' })).toBeDisabled();
  expect(within(mine).getByRole('button', { name: 'Remove' })).toBeDisabled();
});

test('removing a teammate asks first, then deletes', async () => {
  const user = userEvent.setup();
  await renderUsers();

  await user.click(within(rowFor('Teammate 3')).getByRole('button', { name: 'Remove' }));
  expect(await screen.findByText(/Remove “Teammate 3” from the team\?/)).toBeInTheDocument();

  // the table rows also have "Remove" buttons; the dialog's is the last one mounted
  await user.click(screen.getAllByRole('button', { name: 'Remove' }).at(-1));
  await waitFor(() => expect(sent('DELETE /users/u3')).toHaveLength(1));
  await waitFor(() => expect(within(table()).queryByText('Teammate 3')).not.toBeInTheDocument());
});

test('a refused write surfaces the API error instead of losing it', async () => {
  const user = userEvent.setup();
  useApi({ 'PATCH /users/:id/toggle': () => ({ status: 403, body: { error: 'Admin access required' } }) });
  await renderUsers();

  await user.click(within(rowFor('Teammate 2')).getByRole('button', { name: 'Disable' }));

  expect(await screen.findByText('Admin access required')).toBeInTheDocument();
  expect(within(rowFor('Teammate 2')).getByRole('button', { name: 'Disable' })).toBeInTheDocument();
});

test('Admin is never offered when creating a teammate', async () => {
  const user = userEvent.setup();
  await renderUsers();

  await user.click(addUser());
  // the form renders above the filter bar, so its Role select is the first in the DOM
  await screen.findByPlaceholderText(/Anita Sharma/i);
  await user.click(within(document.querySelector('main')).getAllByRole('combobox')[0]);

  const offered = screen.getAllByRole('option').map((o) => o.textContent);
  // one Admin by design — a second could remove the first and lock everyone out
  expect(offered).not.toContain('Admin');
  expect(offered).toEqual(expect.arrayContaining(['Manager', 'Analyst', 'Viewer']));
});

test('editing the Admin keeps their own role in the list, so it cannot blank out', async () => {
  const user = userEvent.setup();
  await renderUsers();

  // DEMO_USER is the Admin; editing them must still render "Admin" in the field
  await user.click(within(rowFor(DEMO_USER.name)).getByRole('button', { name: 'Edit' }));
  const roleField = within(document.querySelector('main')).getAllByRole('combobox')[0];
  expect(roleField).toHaveTextContent('Admin');
});

test('a new teammate needs a password, and a short one never leaves the browser', async () => {
  const user = userEvent.setup();
  await renderUsers();

  await user.click(addUser());
  await user.type(await screen.findByPlaceholderText(/Anita Sharma/i), 'Short Pass');
  await user.type(screen.getByPlaceholderText(/trustlab.co.in/i), 'short@trustlab.co.in');

  // no password at all
  await user.click(screen.getByRole('button', { name: /Save user/i }));
  expect(await screen.findByText('Password is required')).toBeInTheDocument();
  expect(sent('POST /users')).toHaveLength(0);

  // under the six-character floor
  await user.type(screen.getByPlaceholderText(/At least 6 characters/i), 'abc');
  await user.click(screen.getByRole('button', { name: /Save user/i }));
  expect(await screen.findByText(/Password must be at least 6 characters/i)).toBeInTheDocument();
  expect(sent('POST /users')).toHaveLength(0);
});

test('editing someone never asks for a password — that is what the key button is for', async () => {
  const user = userEvent.setup();
  await renderUsers();

  await user.click(within(rowFor('Teammate 2')).getByRole('button', { name: 'Edit' }));
  await screen.findByPlaceholderText(/Anita Sharma/i);
  expect(screen.queryByPlaceholderText(/At least 6 characters/i)).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: /Save user/i }));
  await waitFor(() => expect(sent('PATCH /users/u2')).toHaveLength(1));
  expect(sent('PATCH /users/u2')[0].body.password).toBeUndefined();
});
