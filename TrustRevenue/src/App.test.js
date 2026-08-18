import { render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { ThemeProvider } from '@mui/material/styles';
import App from './App';
import { store } from './app/store';
import theme from './theme';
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

test('renders the overall dashboard shell', () => {
  render(
    <Provider store={store}>
      <ThemeProvider theme={theme}>
        <App />
      </ThemeProvider>
    </Provider>
  );
  expect(screen.getByRole('heading', { name: /dashboard/i })).toBeInTheDocument();
  expect(screen.getByText(/Revenue Ops · by TDPL/i)).toBeInTheDocument();
});
