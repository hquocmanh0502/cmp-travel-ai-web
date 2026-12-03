import React, { useEffect, useMemo, useState } from 'react';
import { ScatterChart, Scatter, XAxis, YAxis, ZAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import * as XLSX from 'xlsx';
import { mlAPI } from '../../utils/api';

// Mo hinh B (backend/ml/segments/train.py). Ten nhom va goi y tu model la tieng Viet -> dich sang tieng Anh o day;
// mau co dinh theo TEN nhom (khong theo thu hang) de loc/doi du lieu khong doi mau.
const SEGMENTS = {
  'VIP trung thành': { en: 'Loyal VIPs', color: '#257de0', action: 'Give personal care: member-tier perks and early invites to new and premium tours.' },
  'Khách thường xuyên': { en: 'Regulars', color: '#f47230', action: 'Keep them engaged with new tours that match their past trips.' },
  'Sắp rời bỏ': { en: 'At risk', color: '#00b894', action: 'Send a "we miss you" email with a time-limited discount to win them back.' },
  'Mua một lần': { en: 'One-time buyers', color: '#f2a600', action: 'Ask why they have not returned and suggest tours in the region they visited.' },
  'Khách mới': { en: 'New customers', color: '#ee7fac', action: 'Suggest their next tour and offer a discount on a second booking.' },
  'Săn giá rẻ': { en: 'Bargain hunters', color: '#008a17', action: 'Notify them of deals and off-season prices.' },
  'Hay hủy tour': { en: 'Frequent cancellers', color: '#6a4ce2', action: 'Call to confirm before departure, remind them of the cancellation policy and ask for a deposit.' },
  'Chưa đặt tour': { en: 'No paid booking yet', color: '#9ca3af', action: 'Send a welcome email with a discount code for their first trip.' },
};
const base = name => name.split(' (')[0];
const meta = name => SEGMENTS[base(name)] || { en: name, color: '#666666' };
const actionOf = s => meta(s.name).action || s.action;
const money = v => `$${Math.round(v).toLocaleString('en-US')}`;
const pct = x => `${(x * 100).toFixed(1)}%`;

function PointTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="bg-white border border-gray-200 rounded-lg shadow px-3 py-2 text-sm">
      <div className="font-medium text-gray-900">{p.name}</div>
      <div className="text-gray-600">{meta(p.segment).en}</div>
      <div className="text-gray-600">Last booking {p.recencyDays} days ago · {p.frequency} paid bookings</div>
      <div className="text-gray-900">Total spent {money(p.monetary)}</div>
    </div>
  );
}

const CustomerSegments = () => {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);

  useEffect(() => {
    mlAPI.segments().then(res => {
      setData(res.data);
      setSelected(res.data.segments[0]?.name ?? null);
    }).catch(e => setError(e.message));
  }, []);

  const series = useMemo(() => {
    if (!data) return [];
    return data.segments.filter(s => base(s.name) !== 'Chưa đặt tour')
      .map(s => ({ name: s.name, points: data.points.filter(p => p.segment === s.name) }));
  }, [data]);

  // Truc doc log: mien phai > 0, lam tron ra luy thua 10 gan nhat
  const yDomain = useMemo(() => {
    const vals = (data?.points || []).map(p => p.monetary).filter(v => v > 0);
    if (!vals.length) return [1, 10];
    // Lam tron ra moc 1-2-5 gan nhat de khong phi nua truc
    const steps = [1, 2, 5, 10];
    const lo = Math.min(...vals), hi = Math.max(...vals);
    const p = 10 ** Math.floor(Math.log10(lo)), q = 10 ** Math.floor(Math.log10(hi));
    return [p * [...steps].reverse().find(s => p * s <= lo), q * steps.find(s => q * s >= hi)];
  }, [data]);

  const exportExcel = () => {
    const rows = data.segments.flatMap(s => (data.members[s.name] || []).map(m => ({
      Segment: meta(s.name).en, Name: m.name, Email: m.email,
      'Days since last booking': m.recencyDays ?? '', 'Paid bookings': m.frequency ?? 0,
      'Total spent': m.monetary ?? 0, 'Avg per trip': m.avgSpend != null ? Math.round(m.avgSpend) : '',
      'Cancel rate (%)': m.cancelRate != null ? +(m.cancelRate * 100).toFixed(1) : '', 'Suggested action': actionOf(s),
    })));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Members');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.segments.map(s => ({
      Segment: meta(s.name).en, Customers: s.count, 'Revenue share %': +(s.revenueShare * 100).toFixed(1),
      'Avg days since last booking': Math.round(s.avg.recencyDays), 'Avg paid bookings': +s.avg.frequency.toFixed(1),
      'Avg total spent': Math.round(s.avg.monetary), 'Suggested action': actionOf(s),
    }))), 'Segments');
    XLSX.writeFile(wb, `customer-segments-${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  if (error) {
    return (
      <div className="p-6">
        <div className="bg-red-50 border border-red-200 text-red-800 rounded-lg p-4">
          Could not load customer segments: {error}
          {/trained/i.test(error) && <div className="text-sm mt-1">Run <code>npm run train:segments</code> in backend.</div>}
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

  const m = data.metrics;
  const members = data.members[selected] || [];

  return (
    <div className="p-6 space-y-6">
      <div className="flex justify-between items-start gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Customer Segments</h1>
          <p className="text-gray-500 mt-1">
            Customers are grouped into {m?.k ? `${m.k} groups` : 'groups'} by booking behaviour (how recently, how often,
            how much they spend, how often they cancel). Segments are recomputed from the latest bookings on every load.
          </p>
        </div>
        <button onClick={exportExcel}
          className="shrink-0 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700">Export all segments (Excel)</button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {data.segments.map(s => (
          <button key={s.name} onClick={() => setSelected(s.name)}
            className={`text-left bg-white rounded-lg shadow p-4 border-2 transition ${selected === s.name ? 'border-blue-500' : 'border-transparent hover:border-gray-200'}`}>
            <div className="flex items-center gap-2">
              <span className="inline-block w-3 h-3 rounded-full" style={{ background: meta(s.name).color }} />
              <span className="font-semibold text-gray-900">{meta(s.name).en}</span>
            </div>
            <div className="mt-2 flex gap-6">
              <div><div className="text-2xl font-bold text-gray-900">{s.count}</div><div className="text-xs text-gray-500">customers</div></div>
              <div><div className="text-2xl font-bold text-gray-900">{pct(s.revenueShare)}</div><div className="text-xs text-gray-500">of revenue</div></div>
              {s.avg.frequency > 0 && (
                <div><div className="text-2xl font-bold text-gray-900">{Math.round(s.avg.recencyDays)}d</div><div className="text-xs text-gray-500">avg since last booking</div></div>
              )}
            </div>
            <p className="mt-2 text-sm text-gray-600">{actionOf(s)}</p>
          </button>
        ))}
      </div>

      <div className="bg-white rounded-lg shadow p-5">
        <h2 className="text-lg font-semibold text-gray-900">Recency vs. total spent</h2>
        <p className="text-sm text-gray-500 mb-2">Each dot is a customer. Left = booked recently; up = spent more (log scale).</p>
        <ResponsiveContainer width="100%" height={420}>
          <ScatterChart margin={{ top: 10, right: 20, bottom: 30, left: 20 }}>
            <CartesianGrid stroke="#e7e7e7" />
            <XAxis type="number" dataKey="recencyDays" name="Days since last booking" tick={{ fill: '#666666', fontSize: 12 }}
              axisLine={{ stroke: '#c2c2c2' }} label={{ value: 'Days since last booking', position: 'bottom', fill: '#666666', fontSize: 12 }} />
            <YAxis type="number" dataKey="monetary" name="Total spent" scale="log" domain={yDomain}
              tickFormatter={v => `$${v >= 1000 ? `${Math.round(v / 1000)}k` : v}`} tick={{ fill: '#666666', fontSize: 12 }} axisLine={{ stroke: '#c2c2c2' }} />
            <ZAxis range={[36, 36]} />
            <Tooltip content={<PointTooltip />} cursor={{ strokeDasharray: '3 3' }} />
            <Legend verticalAlign="top" height={36} formatter={v => <span className="text-gray-700">{meta(v).en}</span>} />
            {series.map(s => (
              <Scatter key={s.name} name={s.name} data={s.points} fill={meta(s.name).color} stroke="#ffffff" strokeWidth={1}
                onClick={() => setSelected(s.name)} />
            ))}
          </ScatterChart>
        </ResponsiveContainer>
      </div>

      <div className="bg-white rounded-lg shadow p-5">
        <h2 className="text-lg font-semibold text-gray-900">
          {meta(selected || '').en} <span className="text-gray-400 font-normal">({members.length})</span>
        </h2>
        <div className="overflow-auto max-h-[480px] mt-3">
          <table className="min-w-full text-sm">
            <thead className="sticky top-0 bg-gray-50 text-gray-600">
              <tr>
                <th className="text-left px-3 py-2 font-medium">Customer</th>
                <th className="text-right px-3 py-2 font-medium">Last booking (days)</th>
                <th className="text-right px-3 py-2 font-medium">Paid bookings</th>
                <th className="text-right px-3 py-2 font-medium">Total spent</th>
                <th className="text-right px-3 py-2 font-medium">Avg per trip</th>
                <th className="text-right px-3 py-2 font-medium">Cancel rate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {members.map(u => (
                <tr key={u.userId}>
                  <td className="px-3 py-2"><div className="text-gray-900">{u.name}</div><div className="text-xs text-gray-500">{u.email}</div></td>
                  <td className="px-3 py-2 text-right">{u.recencyDays ?? '–'}</td>
                  <td className="px-3 py-2 text-right">{u.frequency ?? 0}</td>
                  <td className="px-3 py-2 text-right">{u.monetary != null ? money(u.monetary) : '–'}</td>
                  <td className="px-3 py-2 text-right">{u.avgSpend != null ? money(u.avgSpend) : '–'}</td>
                  <td className="px-3 py-2 text-right">{u.cancelRate != null ? pct(u.cancelRate) : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default CustomerSegments;
