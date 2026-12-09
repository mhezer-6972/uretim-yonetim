import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line,
  ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import type { QualityWorkspace } from '@workspace/api-client-react';

type MonthlyTrend = QualityWorkspace['reports']['monthlyTrend'][number] & { monthLabel?: string };
type Defect = QualityWorkspace['reports']['defectsByCriterion'][number];
type MeasurementSeries = QualityWorkspace['reports']['measurementSeries'][number];

const colors = ['#258b78', '#398ca5', '#d49a42', '#c96358', '#8875a5'];
const tick = { fill: 'hsl(var(--muted-foreground))', fontSize: 10 };
const tooltipStyle = { borderRadius: 7, borderColor: 'hsl(var(--border))', background: 'hsl(var(--card))', fontSize: 11 };

function month(value: string) {
  const parsed = new Date(`${value}-01T12:00:00`);
  return Number.isNaN(parsed.getTime()) ? value : new Intl.DateTimeFormat('tr-TR', { month: 'short', year: '2-digit' }).format(parsed);
}

function date(value: string) {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: 'short', year: 'numeric' }).format(parsed);
}

export function OverviewTrendChart({ data }: { data: MonthlyTrend[] }) {
  return <ResponsiveContainer width="100%" height="100%">
    <AreaChart data={data} margin={{ left: -16, right: 8, top: 5, bottom: 0 }}>
      <defs><linearGradient id="qcPassFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#258b78" stopOpacity={.22} /><stop offset="100%" stopColor="#258b78" stopOpacity={0} /></linearGradient></defs>
      <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 5" vertical={false} /><XAxis dataKey="monthLabel" tick={tick} axisLine={false} tickLine={false} />
      <YAxis tick={tick} axisLine={false} tickLine={false} />
      <Tooltip contentStyle={tooltipStyle} />
      <Area type="monotone" dataKey="inspected" name="Kontrol edilen" stroke="#398ca5" strokeWidth={2} fill="transparent" />
      <Area type="monotone" dataKey="passed" name="Kabul" stroke="#258b78" strokeWidth={2.4} fill="url(#qcPassFill)" />
      <Area type="monotone" dataKey="failed" name="Ret" stroke="#c96358" strokeWidth={2} fill="transparent" />
    </AreaChart>
  </ResponsiveContainer>;
}

export function MonthlyReportChart({ data }: { data: QualityWorkspace['reports']['monthlyTrend'] }) {
  return <ResponsiveContainer width="100%" height="100%">
    <ComposedChart data={data.map((row) => ({ ...row, monthLabel: month(row.month) }))} margin={{ left: -15, right: 10, top: 8 }}>
      <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 5" vertical={false} /><XAxis dataKey="monthLabel" tick={tick} axisLine={false} tickLine={false} /><YAxis tick={tick} axisLine={false} tickLine={false} />
      <Tooltip contentStyle={tooltipStyle} />
      <Bar dataKey="passed" name="Kabul" fill="#258b78" radius={[3, 3, 0, 0]} /><Bar dataKey="failed" name="Ret" fill="#c96358" radius={[3, 3, 0, 0]} /><Line type="monotone" dataKey="inspected" name="Kontrol edilen" stroke="#398ca5" strokeWidth={2} dot={false} />
    </ComposedChart>
  </ResponsiveContainer>;
}

export function DefectReportChart({ data }: { data: Defect[] }) {
  const shown = data.slice(0, 10);
  const maxFailures = Math.max(...data.map((item) => item.failures), 0);
  return <ResponsiveContainer width="100%" height="100%">
    <BarChart data={shown} layout="vertical" margin={{ left: 8, right: 18, top: 4, bottom: 4 }}>
      <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 5" horizontal={false} /><XAxis type="number" tick={tick} axisLine={false} tickLine={false} allowDecimals={false} /><YAxis type="category" dataKey="criterionName" width={120} tick={tick} axisLine={false} tickLine={false} />
      <Tooltip contentStyle={tooltipStyle} /><Bar dataKey="failures" name="Başarısız sonuç" radius={[0, 4, 4, 0]}>{shown.map((item, index) => <Cell key={item.criterionName} fill={index === 0 && maxFailures ? '#c96358' : colors[index % colors.length]} />)}</Bar>
    </BarChart>
  </ResponsiveContainer>;
}

export function MeasurementReportChart({ series }: { series: MeasurementSeries }) {
  const points = series.points.map((point) => ({ ...point, label: date(point.inspectionDate) }));
  return <ResponsiveContainer width="100%" height="100%">
    <ComposedChart data={points} margin={{ left: -10, right: 14, top: 8 }}>
      <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 5" vertical={false} /><XAxis dataKey="label" tick={{ ...tick, fontSize: 9 }} axisLine={false} tickLine={false} /><YAxis tick={tick} axisLine={false} tickLine={false} domain={['auto', 'auto']} />
      <Tooltip contentStyle={tooltipStyle} />
      {series.lowerLimit !== null && <ReferenceLine y={series.lowerLimit} stroke="#d49a42" strokeDasharray="4 4" label={{ value: 'Alt limit', fill: '#b27c2d', fontSize: 9 }} />}
      {series.upperLimit !== null && <ReferenceLine y={series.upperLimit} stroke="#c96358" strokeDasharray="4 4" label={{ value: 'Üst limit', fill: '#b95148', fontSize: 9 }} />}
      <Line type="monotone" dataKey="value" name={series.criterionName} stroke="#258b78" strokeWidth={2} dot={{ r: 3, fill: '#258b78' }} />
    </ComposedChart>
  </ResponsiveContainer>;
}
