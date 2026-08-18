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
import { installMockApi, DEMO_TOKEN } from './testUtils/mockApi';
import { slabCalc, validateSlabs, normalizeSlabs } from './utils/slabs';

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

const renderShares = async () => {
  render(
    <Provider store={store}>
      <ThemeProvider theme={theme}>
        <ToastProvider>
          <App />
        </ToastProvider>
      </ThemeProvider>
    </Provider>
  );
  act(() => { store.dispatch(setTab('influencers')); });
  await screen.findByDisplayValue('Primary Partner');
};

const sent = (key) => calls.filter((c) => c.key === key);
const card = () => screen.getByDisplayValue('Primary Partner').closest('.MuiPaper-root');
// spinbuttons run: baseOverride, then "up to" / rate for each tier
const rateInput = (i) => within(card()).getAllByRole('spinbutton')[2 + i * 2];

/* ---------------- the maths itself ---------------- */

test('slab payout is marginal, and out-of-order tiers cannot double-pay', () => {
  const tiers = [{ upto: 100000, rate: 10 }, { upto: 300000, rate: 15 }, { upto: null, rate: 20 }];
  // 10% of 1L + 15% of 2L + 20% of 2L = 10,000 + 30,000 + 40,000
  expect(slabCalc(500000, tiers).total).toBe(80000);

  // the same ladder shuffled must not pay the 0–1L slice twice
  const shuffled = [{ upto: null, rate: 20 }, { upto: 300000, rate: 15 }, { upto: 100000, rate: 10 }];
  expect(slabCalc(500000, shuffled).total).toBe(80000);
  expect(normalizeSlabs(shuffled).map((s) => s.upto)).toEqual([100000, 300000, null]);
});

test('revenue above the top closed tier is reported as uncovered, not silently paid', () => {
  const calc = slabCalc(500000, [{ upto: 100000, rate: 10 }]);
  expect(calc.total).toBe(10000);
  expect(calc.uncovered).toBe(400000);
});

test('validateSlabs rejects exactly what the server rejects', () => {
  expect(validateSlabs([{ upto: 100000, rate: 10 }])).toBeNull();
  expect(validateSlabs([])).toMatch(/at least one tier/i);
  expect(validateSlabs([{ upto: 100000, rate: 150 }])).toMatch(/between 0 and 100/i);
  expect(validateSlabs([{ upto: null, rate: 5 }, { upto: 100000, rate: 5 }])).toMatch(/last tier/i);
  expect(validateSlabs([{ upto: 300000, rate: 5 }, { upto: 100000, rate: 5 }])).toMatch(/greater than/i);
});

/* ---------------- the page ---------------- */

test('the page is driven by one payout request covering every channel', async () => {
  await renderShares();

  const noChannel = sent('GET /influencers/payout').filter((c) => !c.params.get('channel'));
  expect(noChannel.length).toBeGreaterThan(0);

  // ₹3,00,000 of D2C revenue through the default ladder = ₹40,000
  expect(await screen.findByText('₹40,000')).toBeInTheDocument();
  expect(within(card()).getByText(/Total commission on/i)).toBeInTheDocument();
});

test('editing a rate previews instantly and collapses the keystrokes into one save', async () => {
  const user = userEvent.setup();
  await renderShares();

  // one uninterrupted action: select what's there and type over it. A separate
  // clear() would leave a real pause at 0, which the debounce would rightly save.
  await user.type(rateInput(0), '20', { initialSelectionStart: 0, initialSelectionEnd: 2 });

  // the preview updates from the first keystroke, before anything is sent.
  // On ₹3,00,000 of channel revenue: 20% of the first 1L + 15% of the next 2L —
  // the open-ended tier starts above the base, so it contributes nothing.
  await waitFor(() => expect(within(card()).getByText('₹50,000')).toBeInTheDocument());

  await waitFor(
    () => expect(sent('PATCH /influencers/i0').at(-1)?.body.slabs[0]).toEqual({ upto: 100000, rate: 20 }),
    { timeout: 5000 }
  );
  // two digits typed, but nowhere near two requests per digit
  expect(sent('PATCH /influencers/i0').length).toBeLessThanOrEqual(2);
});

test('an invalid rate is explained in place and never reaches the server', async () => {
  const user = userEvent.setup();
  await renderShares();

  await user.type(rateInput(0), '150', { initialSelectionStart: 0, initialSelectionEnd: 2 });

  expect(await screen.findByText(/rate must be between 0 and 100/i)).toBeInTheDocument();
  // give the debounce well past its window to prove the invalid value is held back
  await new Promise((r) => setTimeout(r, 1400));
  for (const call of sent('PATCH /influencers/i0')) {
    expect(call.body.slabs[0].rate).toBeLessThanOrEqual(100);
  }
});

test('adding a tier saves at once — there is no follow-up keystroke to wait for', async () => {
  const user = userEvent.setup();
  await renderShares();

  const before = within(card()).getAllByRole('spinbutton').length;
  await user.click(within(card()).getByRole('button', { name: /Add tier/i }));

  await waitFor(() => expect(sent('PATCH /influencers/i0')).toHaveLength(1));
  expect(sent('PATCH /influencers/i0')[0].body.slabs).toHaveLength(4);
  expect(within(card()).getAllByRole('spinbutton').length).toBe(before + 2);
});

test('adding an influencer posts to the open channel', async () => {
  const user = userEvent.setup();
  await renderShares();

  await user.click(screen.getByRole('button', { name: /Add influencer/i }));

  await waitFor(() => expect(sent('POST /influencers')).toHaveLength(1));
  expect(sent('POST /influencers')[0].body.channel).toBe('d2c');
  expect(sent('POST /influencers')[0].body.slabs).toHaveLength(3);
  expect(await screen.findByText('Influencer added')).toBeInTheDocument();
});

test('removing an influencer asks first, then deletes', async () => {
  const user = userEvent.setup();
  await renderShares();

  await user.click(within(card()).getByRole('button', { name: 'Remove' }));
  expect(await screen.findByText(/Remove “Primary Partner” and their commission tiers\?/)).toBeInTheDocument();

  await user.click(screen.getAllByRole('button', { name: 'Remove' }).at(-1));
  await waitFor(() => expect(sent('DELETE /influencers/i0')).toHaveLength(1));
  expect(await screen.findByText(/No influencers yet/i)).toBeInTheDocument();
});

test('a refused write surfaces the API error', async () => {
  const user = userEvent.setup();
  useApi({ 'PATCH /influencers/:id': () => ({ status: 403, body: { error: 'No access to the d2c channel' } }) });
  await renderShares();

  await user.click(within(card()).getByRole('button', { name: /Add tier/i }));

  expect(await screen.findByText('No access to the d2c channel')).toBeInTheDocument();
});
