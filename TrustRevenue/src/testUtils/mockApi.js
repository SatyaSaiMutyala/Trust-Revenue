import { slabCalc } from '../utils/slabs';

/**
 * Stubs `fetch` so component tests exercise the real api client, thunks and RTK
 * Query without needing a server. Routes are matched on `METHOD /path`.
 */
export const DEMO_USER = {
  id: 'u1',
  name: 'Venkata Suman Cherukuri',
  email: 'venkata@mytrustlab.com',
  role: 'Admin',
  channels: 'all',
  active: true,
};

export const DEMO_TOKEN = 'test-token-123';

const CHANNELS = [
  { channel: 'd2c', name: 'D2C', full: 'Direct-to-Consumer (Walk-in)' },
  { channel: 'b2b', name: 'B2B', full: 'B2B (Partner / Reference Labs)' },
  { channel: 'corp', name: 'Corporate', full: 'Corporate Contracts' },
  { channel: 'govt', name: 'Government', full: 'Government Contracts' },
  { channel: 'hosp', name: 'Hospitals & Clinics', full: 'Hospitals, Clinics & Others' },
];

const metrics = (n, rev) => ({
  n, rev,
  disc: Math.round(rev * 0.16),
  mrp: Math.round(rev * 1.2),
  l2l: Math.round(rev * 0.68),
  margin: Math.round(rev * 0.32),
  real: 83.8,
  discPct: 16.2,
  marginPct: 31.9,
  avg: n ? Math.round(rev / n) : 0,
});

/** A summary shaped exactly like the real endpoint's. */
function summaryFor(channel) {
  const one = channel && channel !== 'overall';
  const rows = one ? CHANNELS.filter((c) => c.channel === channel) : CHANNELS;
  const per = rows.map((c, i) => ({ ...c, ...metrics(120 - i * 10, 300000 - i * 40000) }));
  const total = per.reduce((t, c) => ({ n: t.n + c.n, rev: t.rev + c.rev }), { n: 0, rev: 0 });

  return {
    range: 30,
    from: '2026-07-18',
    current: metrics(total.n, total.rev),
    previous: metrics(Math.round(total.n * 0.9), Math.round(total.rev * 0.9)),
    byChannel: per,
    byDate: ['2026-08-15', '2026-08-16', '2026-08-17'].flatMap((date) =>
      rows.map((c) => ({ date, channel: c.channel, v: 12000 }))
    ),
    topTests: [
      { k: 'Full Body Checkup — Advanced', v: 132000, count: 40 },
      { k: 'Vitamin B12', v: 63500, count: 55 },
    ],
    topParties: [{ k: 'Pooja Iyer', v: 8300 }, { k: 'Deepika Sharma', v: 8100 }],
    volTests: [{ k: 'Vitamin B12', v: 55 }, { k: 'CBC', v: 44 }],
  };
}

/* ---- influencers: writes land in the store the payout route reads straight back ---- */
const CH_REVENUE = { d2c: 300000, b2b: 260000, corp: 220000, govt: 180000, hosp: 140000 };

const INF_SEED = () => [
  {
    id: 'i0', channel: 'd2c', name: 'Primary Partner', baseOverride: null,
    slabs: [{ upto: 100000, rate: 10 }, { upto: 300000, rate: 15 }, { upto: null, rate: 20 }],
  },
  { id: 'i1', channel: 'b2b', name: 'Nova Partner', baseOverride: null, slabs: [{ upto: null, rate: 5 }] },
];

/**
 * A fresh influencer store plus the routes and payout view over it, so a test that
 * edits a tier sees the recomputed payout come back — with the real slab maths.
 */
function influencerFixture() {
  let seq = 100;
  const store = INF_SEED();
  const find = (path) => store.find((i) => i.id === path.split('/')[2]);

  const payoutFor = (channel) => {
    const one = channel && channel !== 'overall';
    const rows = one ? CHANNELS.filter((c) => c.channel === channel) : CHANNELS;
    const channels = rows.map((c) => {
      const revenue = CH_REVENUE[c.channel] || 0;
      const influencers = store
        .filter((i) => i.channel === c.channel)
        .map((inf) => {
          const base = inf.baseOverride != null ? inf.baseOverride : revenue;
          const calc = slabCalc(base, inf.slabs);
          return { id: inf.id, name: inf.name, baseOverride: inf.baseOverride, base, ...calc };
        });
      const payout = influencers.reduce((t, i) => t + i.total, 0);
      return {
        channel: c.channel,
        name: c.name,
        revenue,
        payout,
        net: revenue - payout,
        eff: revenue ? (100 * payout) / revenue : 0,
        influencers: influencers.map((i) => ({ ...i, slabs: store.find((s) => s.id === i.id).slabs })),
      };
    });
    const revenue = channels.reduce((t, c) => t + c.revenue, 0);
    const payout = channels.reduce((t, c) => t + c.payout, 0);
    return {
      range: 30,
      from: '2026-07-18',
      totals: { revenue, payout, net: revenue - payout, eff: revenue ? (100 * payout) / revenue : 0 },
      channels,
    };
  };

  return {
    payoutFor,
    routes: {
      'POST /influencers': (body) => {
        const inf = { id: `i${++seq}`, baseOverride: null, name: 'New Influencer', slabs: [], ...body };
        store.push(inf);
        return { status: 201, body: inf };
      },
      'PATCH /influencers/:id': (body, { path }) => {
        const inf = find(path);
        if (!inf) return { status: 404, body: { error: 'Influencer not found' } };
        Object.assign(inf, body);
        return { status: 200, body: inf };
      },
      'DELETE /influencers/:id': (_b, { path }) => {
        const i = store.findIndex((x) => x.id === path.split('/')[2]);
        if (i < 0) return { status: 404, body: { error: 'Influencer not found' } };
        store.splice(i, 1);
        return { status: 200, body: { ok: true } };
      },
    },
  };
}

const TXN = (i) => ({
  id: `t${i}`,
  date: '2026-08-15',
  channel: 'd2c',
  barcode: `SLH-260815-${1000 + i}`,
  patient: `Patient ${i}`,
  doctor: 'Dr. Arvind Patel',
  champion: 'Pramod Yadav',
  client: '',
  party: 'Pramod Yadav',
  test: 'COVID RT-PCR',
  mrp: 1220, l2l: 685, discount: 30, paid: 1190, real: 97.5,
});

/* ---- leads: an in-memory pipeline so writes are observable across a test ---- */
const STAGES = ['New', 'Contacted', 'Qualified', 'Proposal', 'Negotiation', 'Won', 'Lost'];

export const LEAD = (i, over = {}) => ({
  id: `ld${i}`,
  channel: 'd2c',
  name: `Lead ${i}`,
  contact: '',
  phone: `98480 0000${i}`,
  city: 'Hyderabad',
  state: 'Telangana',
  pincode: '500072',
  source: 'Website',
  owner: 'Teammate 2',
  stage: STAGES[i % 5],
  value: 5000 + i * 1000,
  conditions: [],
  ...over,
});

function leadRoutes() {
  let seq = 100;
  const store = [LEAD(1), LEAD(2), LEAD(3, { stage: 'Won' }), LEAD(4, { channel: 'b2b', name: 'Nova Lab' })];
  const scoped = (params) => store.filter((l) => !params.get('channel') || l.channel === params.get('channel'));
  const find = (path) => store.find((l) => l.id === path.split('/')[2]);

  return {
    'GET /leads': (_b, { params }) => {
      const search = (params.get('search') || '').toLowerCase();
      const rows = scoped(params).filter(
        (l) =>
          (!search || l.name.toLowerCase().includes(search)) &&
          (!params.get('stage') || l.stage === params.get('stage')) &&
          (!params.get('owner') || l.owner === params.get('owner')) &&
          (!params.get('source') || l.source === params.get('source'))
      );
      const limit = Math.max(1, +params.get('limit') || 12);
      const page = Math.max(1, +params.get('page') || 1);
      const items = rows.slice((page - 1) * limit, page * limit);
      return {
        status: 200,
        body: { items, total: rows.length, page, limit, pages: Math.max(1, Math.ceil(rows.length / limit)), hasMore: page * limit < rows.length },
      };
    },
    'GET /leads/summary': (_b, { params }) => {
      const rows = scoped(params);
      const won = rows.filter((l) => l.stage === 'Won');
      const lost = rows.filter((l) => l.stage === 'Lost');
      const open = rows.filter((l) => l.stage !== 'Won' && l.stage !== 'Lost');
      const closed = won.length + lost.length;
      return {
        status: 200,
        body: {
          channel: params.get('channel') || 'overall',
          total: rows.length,
          open: open.length,
          openValue: open.reduce((t, l) => t + l.value, 0),
          won: won.length,
          wonValue: won.reduce((t, l) => t + l.value, 0),
          lost: lost.length,
          winRate: closed ? (100 * won.length) / closed : 0,
          byStage: STAGES.map((stage) => ({
            stage,
            count: rows.filter((l) => l.stage === stage).length,
            value: rows.filter((l) => l.stage === stage).reduce((t, l) => t + l.value, 0),
          })),
        },
      };
    },
    'POST /leads': (body) => {
      const lead = { ...LEAD(++seq), ...body, id: `ld${seq}` };
      store.unshift(lead);
      return { status: 201, body: lead };
    },

    // `:id` routes — matched by pattern once the exact table misses
    'PATCH /leads/:id/stage': (body, { path }) => {
      const lead = find(path);
      if (!lead) return { status: 404, body: { error: 'Lead not found' } };
      lead.stage = body.stage;
      return { status: 200, body: lead };
    },
    'PATCH /leads/:id': (body, { path }) => {
      const lead = find(path);
      if (!lead) return { status: 404, body: { error: 'Lead not found' } };
      Object.assign(lead, body);
      return { status: 200, body: lead };
    },
    'DELETE /leads/:id': (_b, { path }) => {
      const i = store.findIndex((l) => l.id === path.split('/')[2]);
      if (i < 0) return { status: 404, body: { error: 'Lead not found' } };
      store.splice(i, 1);
      return { status: 200, body: { ok: true } };
    },
    'POST /leads/:id/convert': (_b, { path }) => {
      const i = store.findIndex((l) => l.id === path.split('/')[2]);
      if (i < 0) return { status: 404, body: { error: 'Lead not found' } };
      const [lead] = store.splice(i, 1);
      return { status: 201, body: { account: { ...lead, id: `ac${lead.id}` }, removedLeadId: lead.id } };
    },
  };
}

/** Turns "PATCH /leads/ld1/stage" into the "PATCH /leads/:id/stage" route key. */
function matchRoute(routes, key) {
  if (routes[key]) return routes[key];
  const [method, path] = key.split(' ');
  const parts = path.split('/');
  for (const candidate of Object.keys(routes)) {
    const [m, p] = candidate.split(' ');
    if (m !== method || !p.includes(':')) continue;
    const cp = p.split('/');
    if (cp.length === parts.length && cp.every((seg, i) => seg.startsWith(':') || seg === parts[i])) {
      return routes[candidate];
    }
  }
  return undefined;
}

/* ---- options: the pick-lists every form reads, plus the merged test registry ---- */
const OPT_DEFAULTS = () => ({
  titles: ['Mr.', 'Ms.', 'Mrs.', 'Master'],
  genders: ['Male', 'Female', 'Other'],
  roles: ['Admin', 'Manager', 'Analyst', 'Viewer'],
  stages: ['New', 'Contacted', 'Qualified', 'Proposal', 'Negotiation', 'Won', 'Lost'],
  sources: ['Champion referral', 'Health camp', 'Website'],
  tests: ['House Custom Panel'],
});

function optionRoutes() {
  const store = OPT_DEFAULTS();
  const keyOf = (path) => path.split('/')[2];

  return {
    'GET /options': () => ({ status: 200, body: { ...store } }),
    'GET /options/tests/registry': () => ({
      status: 200,
      body: {
        popular: [
          { name: 'HbA1c', conditions: ['Diabetes'] },
          { name: 'Lipid Profile', conditions: ['Cholesterol', 'Cardiac'] },
        ],
        auto: [{ name: 'COVID RT-PCR', count: 41 }],
        custom: store.tests.map((name) => ({ name })),
        total: 3 + store.tests.length,
      },
    }),
    'POST /options/:key/reset': (_b, { path }) => {
      const key = keyOf(path);
      if (!store[key]) return { status: 400, body: { error: `Unknown option list: ${key}` } };
      store[key] = OPT_DEFAULTS()[key];
      return { status: 200, body: { ...store } };
    },
    'POST /options/:key': (body, { path }) => {
      const key = keyOf(path);
      if (!store[key]) return { status: 400, body: { error: `Unknown option list: ${key}` } };
      const value = String(body?.value ?? '').trim();
      if (!value) return { status: 400, body: { error: 'value is required' } };
      if (store[key].some((v) => v.toLowerCase() === value.toLowerCase())) {
        return { status: 409, body: { error: 'That option already exists' } };
      }
      store[key].push(value);
      return { status: 200, body: { ...store } };
    },
    'DELETE /options/:key/:value': (_b, { path }) => {
      const [, , key, value] = path.split('/');
      const decoded = decodeURIComponent(value);
      if (!store[key]) return { status: 400, body: { error: `Unknown option list: ${key}` } };
      if (!store[key].includes(decoded)) return { status: 404, body: { error: `"${decoded}" is not in ${key}` } };
      if (store[key].length <= 1 && key !== 'tests') {
        return { status: 400, body: { error: 'Keep at least one option' } };
      }
      store[key] = store[key].filter((v) => v !== decoded);
      const out = { ...store };
      if (key === 'stages') out.orphanedLeads = decoded === 'Qualified' ? 2 : 0;
      return { status: 200, body: out };
    },
  };
}

/* ---- users: an in-memory team, same paginated envelope the API returns ---- */
export const TEAM_USER = (i, over = {}) => ({
  id: `u${i}`,
  name: `Teammate ${i}`,
  email: `teammate${i}@trustlab.co.in`,
  role: ['Admin', 'Manager', 'Analyst', 'Viewer'][i % 4],
  channels: i % 2 ? 'all' : ['d2c'],
  active: i !== 4,
  ...over,
});

function userRoutes() {
  let seq = 100;
  // u1 is DEMO_USER, so "you cannot remove your own account" has something to fire on
  const store = [
    { ...TEAM_USER(1), name: DEMO_USER.name, email: DEMO_USER.email, role: 'Admin', channels: 'all', active: true },
    TEAM_USER(2),
    TEAM_USER(3),
    TEAM_USER(4),
  ];
  const find = (path) => store.find((u) => u.id === path.split('/')[2]);

  return {
    'GET /users': (_b, { params }) => {
      const search = (params.get('search') || '').toLowerCase();
      const role = params.get('role');
      const active = params.get('active');
      const rows = store.filter(
        (u) =>
          (!search || u.name.toLowerCase().includes(search) || u.email.toLowerCase().includes(search)) &&
          (!role || u.role === role) &&
          (active == null || String(u.active) === active) &&
          (!params.get('channel') || u.channels === 'all' || (u.channels || []).includes(params.get('channel')))
      );
      const limit = Math.max(1, +params.get('limit') || 12);
      const page = Math.max(1, +params.get('page') || 1);
      return {
        status: 200,
        body: {
          items: rows.slice((page - 1) * limit, page * limit),
          total: rows.length,
          page,
          limit,
          pages: Math.max(1, Math.ceil(rows.length / limit)),
          hasMore: page * limit < rows.length,
        },
      };
    },
    'POST /users': (body) => {
      const user = { ...TEAM_USER(++seq), ...body, id: `u${seq}`, active: true };
      store.push(user);
      return { status: 201, body: user };
    },
    'PATCH /users/:id/toggle': (_b, { path }) => {
      const user = find(path);
      if (!user) return { status: 404, body: { error: 'User not found' } };
      if (user.email === DEMO_USER.email) {
        return { status: 400, body: { error: 'You cannot disable your own account' } };
      }
      user.active = !user.active;
      return { status: 200, body: user };
    },
    'PATCH /users/:id': (body, { path }) => {
      const user = find(path);
      if (!user) return { status: 404, body: { error: 'User not found' } };
      Object.assign(user, body);
      return { status: 200, body: user };
    },
    'POST /users/:id/reset-password': (body, { path }) => {
      const user = find(path);
      if (!user) return { status: 404, body: { error: 'User not found' } };
      if (!body?.password || String(body.password).length < 6) {
        return { status: 400, body: { error: 'Password must be at least 6 characters' } };
      }
      return { status: 200, body: { ok: true } };
    },
    'DELETE /users/:id': (_b, { path }) => {
      const i = store.findIndex((u) => u.id === path.split('/')[2]);
      if (i < 0) return { status: 404, body: { error: 'User not found' } };
      if (store[i].email === DEMO_USER.email) {
        return { status: 400, body: { error: 'You cannot remove your own account' } };
      }
      store.splice(i, 1);
      return { status: 200, body: { ok: true } };
    },
  };
}

/* ---- accounts: an in-memory book, same envelope the API returns ---- */
export const ACCOUNT = (i, over = {}) => ({
  id: `ac${i}`,
  channel: 'd2c',
  name: `Account ${i}`,
  contact: '',
  phone: `98480 1111${i}`,
  city: 'Hyderabad',
  state: 'Telangana',
  pincode: '500072',
  owner: 'Teammate 2',
  value: 40000 + i * 10000,
  since: '2026-05-10',
  conditions: [],
  ...over,
});

function accountRoutes() {
  const store = [ACCOUNT(1), ACCOUNT(2), ACCOUNT(3, { channel: 'b2b', name: 'Nova Reference Lab' })];
  const scoped = (params) => store.filter((a) => !params.get('channel') || a.channel === params.get('channel'));
  const series = () =>
    Array.from({ length: 12 }, (_, i) => ({ month: `2025-${String(i + 1).padStart(2, '0')}`, label: `M${i + 1}`, v: 1000 * (i + 1), n: i + 1 }));

  return {
    'GET /accounts': (_b, { params }) => {
      const search = (params.get('search') || '').toLowerCase();
      const rows = scoped(params).filter(
        (a) => (!search || a.name.toLowerCase().includes(search)) && (!params.get('owner') || a.owner === params.get('owner'))
      );
      const limit = Math.max(1, +params.get('limit') || 12);
      const page = Math.max(1, +params.get('page') || 1);
      return {
        status: 200,
        body: {
          items: rows.slice((page - 1) * limit, page * limit),
          total: rows.length,
          page,
          limit,
          pages: Math.max(1, Math.ceil(rows.length / limit)),
          hasMore: page * limit < rows.length,
        },
      };
    },
    'GET /accounts/summary': (_b, { params }) => {
      const rows = scoped(params);
      const monthlyValue = rows.reduce((t, a) => t + a.value, 0);
      return {
        status: 200,
        body: {
          channel: params.get('channel') || 'overall',
          total: rows.length,
          monthlyValue,
          annualRunRate: monthlyValue * 12,
          avgPerAccount: rows.length ? monthlyValue / rows.length : 0,
          byChannel: [],
        },
      };
    },
    'GET /accounts/:id/metrics': (_b, { path }) => {
      const account = store.find((a) => a.id === path.split('/')[2]);
      if (!account) return { status: 404, body: { error: 'Account not found' } };
      const s = series();
      const total = s.reduce((t, d) => t + d.v, 0);
      return {
        status: 200,
        body: { account, series: s, total, avg: total / 12, best: s[11], growth: 1100, empty: false },
      };
    },
    'DELETE /accounts/:id': (_b, { path }) => {
      const i = store.findIndex((a) => a.id === path.split('/')[2]);
      if (i < 0) return { status: 404, body: { error: 'Account not found' } };
      store.splice(i, 1);
      return { status: 200, body: { ok: true } };
    },
  };
}

/* ---- geo fixtures: same shapes the /geo endpoints return, two districts wide ---- */
const GEO_CONDS = ['Diabetes', 'Hypertension'];
const GEO_TESTS = ['CBC', 'Vitamin B12'];
const GEO_DISTRICTS = [
  { district: 'Hyderabad', short: 'HYD', r: 0, c: 0 },
  { district: 'Warangal', short: 'WGL', r: 0, c: 1 },
];

const geoMeta = () => ({
  conditions: GEO_CONDS,
  tests: GEO_TESTS,
  genders: ['Male', 'Female'],
  ages: ['0–19', '20–39', '40–59', '60+'],
  districts: GEO_DISTRICTS,
});

const geoMap = (params) => {
  const mode = params.get('mode') === 'test' ? 'test' : 'cond';
  return {
    mode,
    key: params.get('key') || (mode === 'test' ? GEO_TESTS[0] : GEO_CONDS[0]),
    totalPatients: 13975,
    min: 0.27,
    max: 0.51,
    districts: GEO_DISTRICTS.map((d, i) => ({ ...d, value: i ? 0.51 : 0.27, patients: 2656 - i * 900 })),
  };
};

const geoDemographics = (params) => ({
  scope: params.get('district') || 'Telangana',
  male: { value: 0.31, patients: 7000 },
  female: { value: 0.29, patients: 6975 },
  byAge: ['0–19', '20–39', '40–59', '60+'].map((age, i) => ({
    age,
    male: { value: 0.2 + i * 0.1, patients: 900 + i * 100 },
    female: { value: 0.19 + i * 0.1, patients: 880 + i * 100 },
  })),
});

const geoHotspots = (params) => ({
  mode: params.get('mode') === 'test' ? 'test' : 'cond',
  items: (params.get('mode') === 'test' ? GEO_TESTS : GEO_CONDS).map((key, i) => ({
    key,
    city: 'Nagarkurnool',
    mandal: 'Nagarkurnool',
    district: 'Nagarkurnool',
    patients: 99 - i,
    value: 0.55 - i * 0.08,
  })),
});

const geoHeatmap = (params) => {
  const mode = params.get('mode') === 'test' ? 'test' : 'cond';
  return {
    mode,
    districts: GEO_DISTRICTS,
    rows: (mode === 'test' ? GEO_TESTS : GEO_CONDS).map((key) => ({
      key,
      min: 0.27,
      max: 0.51,
      cells: GEO_DISTRICTS.map((d, i) => ({ district: d.district, value: i ? 0.51 : 0.27, patients: 2656 - i * 900 })),
    })),
  };
};

/**
 * @param overrides map of "METHOD /path" → handler(body, ctx) returning
 *   { status, body }, or throwing to simulate a network failure.
 */
export function installMockApi(overrides = {}) {
  const calls = [];

  const influencers = influencerFixture();

  const routes = {
    'POST /auth/login': (body) => {
      if (body?.email === DEMO_USER.email && body?.password === 'UBMWjYp74zaW') {
        return { status: 200, body: { token: DEMO_TOKEN, user: DEMO_USER } };
      }
      return { status: 401, body: { error: 'Invalid email or password' } };
    },
    'GET /auth/me': (_b, { token }) =>
      token === DEMO_TOKEN
        ? { status: 200, body: { user: DEMO_USER } }
        : { status: 401, body: { error: 'Invalid or expired token' } },

    'GET /transactions/summary': (_b, { params }) => ({ status: 200, body: summaryFor(params.get('channel')) }),
    'GET /influencers/payout': (_b, { params }) => ({ status: 200, body: influencers.payoutFor(params.get('channel')) }),
    'GET /transactions': () => ({
      status: 200,
      body: { items: Array.from({ length: 12 }, (_, i) => TXN(i)), total: 619, revenue: 663060, page: 1, limit: 12, pages: 52 },
    }),
    'GET /transactions/filters': () => ({
      status: 200,
      body: {
        tests: ['COVID RT-PCR', 'Vitamin B12'],
        doctors: ['Dr. Arvind Patel'],
        parties: ['Pramod Yadav'],
        minDate: '2026-07-18',
        maxDate: '2026-08-17',
      },
    }),
    ...leadRoutes(),
    ...accountRoutes(),
    ...userRoutes(),
    ...optionRoutes(),
    ...influencers.routes,
    'GET /geo/meta': () => ({ status: 200, body: geoMeta() }),
    'GET /geo/map': (_b, { params }) => ({ status: 200, body: geoMap(params) }),
    'GET /geo/demographics': (_b, { params }) => ({ status: 200, body: geoDemographics(params) }),
    'GET /geo/hotspots': (_b, { params }) => ({ status: 200, body: geoHotspots(params) }),
    'GET /geo/heatmap': (_b, { params }) => ({ status: 200, body: geoHeatmap(params) }),
    ...overrides,
  };

  const impl = async (input, init = {}) => {
    // The api client calls fetch(url, init); RTK Query calls fetch(new Request(...)).
    const isRequest = typeof Request !== 'undefined' && input instanceof Request;
    const full = isRequest ? input.url : String(input);
    const method = (isRequest ? input.method : init.method || 'GET').toUpperCase();
    const headers = isRequest ? input.headers : init.headers;
    const rawBody = isRequest ? await input.clone().text() : init.body;

    const path = full.replace(/^https?:\/\/[^/]+\/api/, '').replace(/\?.*$/, '');
    const params = new URLSearchParams(full.includes('?') ? full.slice(full.indexOf('?')) : '');
    const key = `${method} ${path}`;
    const body = rawBody ? JSON.parse(rawBody) : undefined;
    // a Headers instance from RTK Query, a plain object from the api client
    const authHeader =
      typeof headers?.get === 'function' ? headers.get('authorization') : headers?.Authorization;
    const token = (authHeader || '').replace(/^Bearer /i, '') || null;
    calls.push({ key, body, token, params });

    const handler = matchRoute(routes, key);
    if (!handler) {
      return new Response(JSON.stringify({ error: `No mock for ${key}` }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const res = await handler(body, { token, params, path });
    return new Response(JSON.stringify(res.body), {
      status: res.status,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  global.fetch = jest.fn(impl);
  return { calls };
}

export function clearStoredToken() {
  try {
    localStorage.removeItem('trustlab_token');
  } catch {
    /* ignore */
  }
}
