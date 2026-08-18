import { render, screen, act } from '@testing-library/react';
import { Provider } from 'react-redux';
import { ThemeProvider } from '@mui/material/styles';
import App from './App';
import { store } from './app/store';
import theme from './theme';
import { setTab, setChannelTab, setOverallTab, setLeadView } from './features/ui/uiSlice';
import { restoreSession } from './features/auth/authSlice';
import { setAuthToken } from './services/apiClient';
import { installMockApi, DEMO_TOKEN } from './testUtils/mockApi';

// CRA's Jest config sets resetMocks:true, which clears mock implementations before
// *every* test — so the stub has to be installed in beforeEach, not beforeAll.
// the default 5s is tight when the whole suite runs on a busy machine
jest.setTimeout(30000);

beforeEach(async () => {
  installMockApi();
  setAuthToken(DEMO_TOKEN);
  await store.dispatch(restoreSession());
});

const renderApp = () =>
  render(
    <Provider store={store}>
      <ThemeProvider theme={theme}>
        <App />
      </ThemeProvider>
    </Provider>
  );

const go = (...actions) => act(() => { actions.forEach((a) => store.dispatch(a)); });

test('every top-level view renders', async () => {
  renderApp();

  go(setTab('overall'), setOverallTab('overview'));
  expect(await screen.findByText(/Channel comparison/i)).toBeInTheDocument();

  go(setOverallTab('geo'));
  // this panel waits on a chain — /geo/meta has to land before /geo/demographics is
  // even asked for — so findByText's 1s default is too tight on a loaded machine
  expect(await screen.findByText(/Demographic breakdown/i, {}, { timeout: 8000 })).toBeInTheDocument();

  go(setTab('users'));
  expect(await screen.findByText(/team members/i)).toBeInTheDocument();

  go(setTab('influencers'));
  expect(screen.getByText(/Incremental \(marginal\) tiers/i)).toBeInTheDocument();

  go(setTab('options'));
  expect(await screen.findByText(/auto-populated registry/i)).toBeInTheDocument();
});

test('every channel sub-tab renders', async () => {
  renderApp();

  go(setTab('d2c'), setChannelTab('dashboard'));
  expect(await screen.findByText(/Test volume \(count\)/i)).toBeInTheDocument();

  go(setChannelTab('ledger'));
  expect(await screen.findByText(/Transaction ledger/i)).toBeInTheDocument();

  go(setChannelTab('leads'), setLeadView('list'));
  expect(await screen.findByText(/Pipeline ·/i)).toBeInTheDocument();

  go(setLeadView('board'));
  expect(await screen.findByText(/Win Rate/i)).toBeInTheDocument();

  go(setChannelTab('accounts'));
  expect(await screen.findByText(/Est. Annual Run-rate/i)).toBeInTheDocument();

  // a non-D2C channel takes the organization-shaped branches
  go(setTab('b2b'), setChannelTab('leads'), setLeadView('list'));
  expect(await screen.findByText(/Lead \/ Organization/i)).toBeInTheDocument();
});
