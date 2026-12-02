import React, { useEffect, useMemo, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LabelList } from 'recharts';
import { mlAPI } from '../../utils/api';

// Mo hinh A: cam xuc theo khia canh (backend/services/reviewAspects.js)
const ASPECTS = [
  ['guide', 'Guide'], ['accommodation', 'Hotel'], ['transportation', 'Transport'],
  ['food', 'Food'], ['activities', 'Activities'], ['valueForMoney', 'Value'],
];
const ASPECT_LABEL = Object.fromEntries(ASPECTS);
// Thang tuan tu mot sac (xanh), nhat -> dam theo % che
const RAMP = ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e'];
const rampColor = share => RAMP[Math.min(RAMP.length - 1, Math.floor(share / 0.1))];
const inkOn = share => (share >= 0.3 ? '#ffffff' : '#191919');
const POLARITY_STYLE = {
  positive: 'bg-green-50 text-green-800 border-green-200',
  neutral: 'bg-gray-50 text-gray-700 border-gray-200',
  negative: 'bg-red-50 text-red-800 border-red-200',
};
const POLARITY_ICON = { positive: '▲', neutral: '●', negative: '▼' };
const pct = x => `${Math.round(x * 100)}%`;

function Heatmap({ rows }) {
  const [sort, setSort] = useState('total');
  const sorted = useMemo(() => {
    const key = r => (sort === 'total' ? r.total : (r.aspects[sort]?.negativeShare ?? -1));
    return [...rows].sort((a, b) => key(b) - key(a));
  }, [rows, sort]);
  return (
    <div className="overflow-auto max-h-[560px]">
      <table className="min-w-full text-sm border-separate" style={{ borderSpacing: 2 }}>
        <thead className="sticky top-0 bg-white">
          <tr>
            <th className="text-left px-2 py-2 font-medium text-gray-600">Tour</th>
            <th className="px-2 py-2 font-medium text-gray-600 cursor-pointer" onClick={() => setSort('total')}>
              Reviews{sort === 'total' ? ' ↓' : ''}
            </th>
            {ASPECTS.map(([a, label]) => (
              <th key={a} className="px-2 py-2 font-medium text-gray-600 cursor-pointer whitespace-nowrap" onClick={() => setSort(a)}
                  title="Sort by % negative">
                {label}{sort === a ? ' ↓' : ''}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map(r => (
            <tr key={r.tourId}>
              <td className="px-2 py-1 text-gray-900 whitespace-nowrap">{r.tourName}</td>
              <td className="px-2 py-1 text-center text-gray-600">{r.total}</td>
              {ASPECTS.map(([a, label]) => {
                const c = r.aspects[a];
                if (!c) return <td key={a} className="px-2 py-1 text-center text-gray-300">–</td>;
                const n = c.positive + c.neutral + c.negative;
                return (
                  <td key={a} className="px-2 py-1 text-center rounded cursor-default"
                      style={{ background: rampColor(c.negativeShare), color: inkOn(c.negativeShare) }}
                      title={`${r.tourName} · ${label}\n${c.negative} negative / ${n} mentions (${pct(c.negativeShare)})\n${c.positive} positive · ${c.neutral} neutral`}>
                    {pct(c.negativeShare)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Legend() {
  return (
    <div className="flex items-center gap-2 text-xs text-gray-600">
      <span>% negative mentions</span>
      {RAMP.map((c, i) => (
        <span key={c} className="flex items-center gap-1">
          <span className="inline-block w-5 h-3 rounded-sm" style={{ background: c }} />
          {i === RAMP.length - 1 ? `≥${i * 10}%` : `${i * 10}%`}
        </span>
      ))}
    </div>
  );
}

function TryModel() {
  const [text, setText] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true); setError('');
    try {
      const res = await mlAPI.analyzeReview(text);
      setResult(res.data);
    } catch (e) {
      setError(e.message); setResult(null);
    } finally {
      setBusy(false);
    }
  };
  const aspects = Object.entries(result?.aspects || {});
  return (
    <div className="bg-white rounded-lg shadow p-5">
      <h2 className="text-lg font-semibold text-gray-900">Try the model</h2>
      <p className="text-sm text-gray-500 mb-3">Type a review in English or Vietnamese (with or without accents).</p>
      <textarea value={text} onChange={e => setText(e.target.value)} maxLength={1000} rows={3}
        placeholder="e.g. Hướng dẫn viên nhiệt tình nhưng khách sạn hơi bẩn"
        className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500" />
      <div className="flex items-center justify-between mt-2">
        <span className="text-xs text-gray-400">{text.length}/1000</span>
        <button onClick={run} disabled={busy || !text.trim()}
          className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50">
          {busy ? 'Analyzing…' : 'Analyze'}
        </button>
      </div>
      {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
      {result && (
        <div className="mt-3 flex flex-wrap gap-2">
          {aspects.length === 0 && <span className="text-sm text-gray-500">No aspect detected.</span>}
          {aspects.map(([a, v]) => (
            <span key={a} className={`px-3 py-1 rounded-full border text-sm ${POLARITY_STYLE[v.polarity]}`}>
              {POLARITY_ICON[v.polarity]} {ASPECT_LABEL[a]}: {v.polarity} ({pct(v.confidence)})
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

const ReviewInsights = () => {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    mlAPI.reviewInsights().then(res => setData(res.data)).catch(e => setError(e.message));
  }, []);

  if (error) {
    return (
      <div className="p-6">
        <div className="bg-red-50 border border-red-200 text-red-800 rounded-lg p-4">
          Could not load review insights: {error}
          {/trained/i.test(error) && <div className="text-sm mt-1">Run <code>npm run train:reviews</code> in backend.</div>}
        </div>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600" />
      </div>
    );
  }

  const complaints = data.topComplaints.map(c => ({ ...c, label: ASPECT_LABEL[c.aspect], pctLabel: pct(c.share) }));
  const hand = data.metrics?.model?.hand;

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Review Insights</h1>
        <p className="text-gray-500 mt-1">
          Aspect-based sentiment of {data.totalReviews} reviews (TF-IDF + logistic regression).
          {hand && ` Pair F1 on handwritten test set: ${pct(hand.pairF1)}.`}
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white rounded-lg shadow p-5 lg:col-span-1">
          <h2 className="text-lg font-semibold text-gray-900">Top complaints</h2>
          <p className="text-sm text-gray-500 mb-2">Negative mentions per aspect</p>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={complaints} layout="vertical" margin={{ left: 10, right: 40 }}>
              <CartesianGrid horizontal={false} stroke="#e7e7e7" />
              <XAxis type="number" tick={{ fill: '#666666', fontSize: 12 }} axisLine={{ stroke: '#c2c2c2' }} />
              <YAxis type="category" dataKey="label" width={80} tick={{ fill: '#666666', fontSize: 12 }} axisLine={{ stroke: '#c2c2c2' }} />
              <Tooltip cursor={{ fill: '#f3f4f6' }}
                formatter={(v, n, p) => [`${v} of ${p.payload.mentions} mentions (${p.payload.pctLabel})`, 'Negative']} />
              <Bar dataKey="negative" fill="#257de0" radius={[0, 4, 4, 0]} barSize={18}>
                <LabelList dataKey="pctLabel" position="right" fill="#666666" fontSize={12} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="lg:col-span-2"><TryModel /></div>
      </div>

      <div className="bg-white rounded-lg shadow p-5 space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">Tour × aspect heatmap</h2>
            <p className="text-sm text-gray-500">Share of negative mentions. Click a column to sort; hover a cell for counts.</p>
          </div>
          <Legend />
        </div>
        <Heatmap rows={data.heatmap} />
      </div>

      <div className="bg-white rounded-lg shadow p-5">
        <h2 className="text-lg font-semibold text-gray-900">Contradicting reviews ({data.contradictingReviews ?? data.totalContradictions})</h2>
        <p className="text-sm text-gray-500 mb-3">
          4–5★ reviews with a complaint, or 1–2★ reviews with praise (model confidence ≥ 60%); {data.totalContradictions} aspect flags. Worth reading first.
        </p>
        <div className="divide-y divide-gray-100 max-h-[480px] overflow-auto">
          {data.contradictions.map(c => (
            <div key={`${c.commentId}-${c.aspect}`} className="py-3 flex gap-4">
              <div className="w-28 shrink-0 text-sm">
                <div className="text-yellow-600">{'★'.repeat(c.rating)}<span className="text-gray-300">{'★'.repeat(5 - c.rating)}</span></div>
                <span className={`inline-block mt-1 px-2 py-0.5 rounded-full border text-xs ${POLARITY_STYLE[c.polarity]}`}>
                  {POLARITY_ICON[c.polarity]} {ASPECT_LABEL[c.aspect]} {pct(c.confidence)}
                </span>
              </div>
              <div className="text-sm">
                <div className="font-medium text-gray-900">{c.tourName}</div>
                <p className="text-gray-600 line-clamp-3">{c.text}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default ReviewInsights;
