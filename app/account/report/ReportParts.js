import { addMonths } from '@/lib/debtReport';
import { inr, inrShort } from '@/lib/format';

/* Print colours. Fixed, not theme tokens, so the PDF is the same in dark mode. */
export const C_PRINCIPAL = '#1F63A8';
export const C_INTEREST = '#C9822B';
const C_LUMP = '#E9ECEA';
const C_INK_SOFT = '#3B4843';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthName = (month) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
export const fmtRate = (rate) => `${parseFloat(rate.toFixed(3))}%`;
export const percent = (part, total) => {
  if (!(total > 0)) return 0;
  const value = (part / total) * 100;
  // Never round an unfinished share up to 100% or a real one down to 0%.
  if (value > 0 && value < 1) return '<1';
  if (value < 100 && value > 99) return '>99';
  return Math.round(value);
};

export function Card({ title, note, children }) {
  return (
    <section className="card">
      <h3>{title}</h3>
      {note && <p className="cs">{note}</p>}
      {children}
    </section>
  );
}

export function Tile({ label, value, children }) {
  return <div className="tile"><p>{label}</p><strong>{value}</strong><small>{children}</small></div>;
}

export function Key({ items }) {
  return <div className="key">{items.map(([kind, label]) => <span key={kind}><u className={kind} />{label}</span>)}</div>;
}

/** Rows: { name, sub, value, text, note, color } or { segments: [[class, value]] }. */
export function Bars({ rows, max, label = 185, value = 100, color = C_PRINCIPAL }) {
  const top = max || Math.max(...rows.map((row) => row.value), 0) || 1;
  const width = (amount) => `${Math.min(100, (amount / top) * 100)}%`;
  return (
    <div className="bars" style={{ '--label': `${label}px`, '--value': `${value}px` }}>
      {rows.map((row, index) => (
        <div className="bar-row" key={`${row.name}-${index}`}>
          <span className="bl">{row.name}{row.sub && <i>{row.sub}</i>}</span>
          <span className={row.segments ? 'bt st' : 'bt'}>
            {row.segments
              ? row.segments.filter(([, amount]) => amount > 0).map(([kind, amount]) => <b key={kind} className={kind} style={{ width: width(amount) }} />)
              : <b style={{ width: width(row.value), background: color }} />}
          </span>
          <span className="bv">{row.text}{row.note && <i> {row.note}</i>}</span>
        </div>
      ))}
    </div>
  );
}

/** Part-to-whole bar. Labels sit inside when every part is wide enough, otherwise below. */
export function Split({ parts }) {
  const shown = parts.filter((part) => part.value > 0);
  const total = shown.reduce((sum, part) => sum + part.value, 0);
  const inside = shown.every((part) => part.value / total > 0.21);
  const text = (part) => `${part.label} ${part.text} · ${percent(part.value, total)}%`;
  return (
    <>
      <div className="split">
        {shown.map((part) => <b key={part.label} className={part.kind} style={{ flex: part.value / total }}>{inside ? text(part) : ''}</b>)}
      </div>
      {!inside && <Key items={shown.map((part) => [part.kind, text(part)])} />}
    </>
  );
}

function axisStep(max) {
  const power = 10 ** Math.floor(Math.log10(max / 4));
  return [1, 2, 2.5, 5, 10].map((k) => k * power).find((step) => max / step <= 4.5) || 10 * power;
}

function monthTicks(first, count) {
  const step = [1, 2, 3, 6, 12, 24, 60, 120].find((n) => count / n <= 8) || 240;
  const ticks = [];
  for (let i = 0; i < count; i += 1) {
    const month = addMonths(first, i);
    const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
    if (index % step === 0) ticks.push([i, monthName(month)]);
  }
  return ticks;
}

/** Series: { from, values, color, dash, fill }. `notes` receives the scales and returns SVG. */
export function LineChart({ height, first, series, label, notes }) {
  const W = 680, L = 62, R = 30, T = 22, B = 24;
  const count = Math.max(...series.map((s) => s.from + s.values.length));
  const max = Math.max(...series.flatMap((s) => s.values), 1);
  const step = axisStep(max);
  const top = Math.ceil(max / step) * step;
  const x = (i) => L + (i / Math.max(1, count - 1)) * (W - L - R);
  const y = (value) => T + (1 - value / top) * (height - T - B);
  const lines = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={label}>
        {lines.map((value) => (
          <g key={value}>
            <line x1={L} x2={W - R} y1={y(value)} y2={y(value)} className={value ? 'gr' : 'ax'} />
            <text x={L - 8} y={y(value) + 3.5} textAnchor="end" className="tk">{inrShort(value)}</text>
          </g>
        ))}
        {monthTicks(first, count).map(([i, text]) => <text key={i} x={x(i)} y={height - 6} textAnchor="middle" className="tk">{text}</text>)}
        {series.map((s, index) => {
          const points = s.values.map((value, i) => `${x(s.from + i).toFixed(1)},${y(value).toFixed(1)}`);
          return (
            <g key={index}>
              {s.fill && <polygon points={`${x(s.from)},${y(0)} ${points.join(' ')} ${x(s.from + s.values.length - 1)},${y(0)}`} fill={s.fill} />}
              <polyline points={points.join(' ')} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeDasharray={s.dash} />
            </g>
          );
        })}
        {notes?.({ x, y, top: T, bottom: height - B, left: L, right: W - R })}
      </svg>
    </div>
  );
}

export function MonthColumns({ rows }) {
  const W = 680, H = 235, L = 8, T = 20, B = 24, BAR = 34;
  const slot = (W - 2 * L) / rows.length;
  const max = Math.max(...rows.map((row) => row.total), 1);
  const scale = (value) => (value / max) * (H - T - B);
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Payments due in each of the next 12 months">
        <line x1={L} x2={W - L} y1={H - B} y2={H - B} className="ax" />
        {rows.map((row, index) => {
          const left = L + index * slot + (slot - BAR) / 2;
          let bottom = H - B;
          return (
            <g key={row.month}>
              {[['emi', C_PRINCIPAL], ['interest', C_INTEREST], ['lump', C_LUMP]].map(([part, color]) => {
                if (!(row[part] > 0)) return null;
                const size = scale(row[part]);
                bottom -= size;
                return <rect key={part} x={left} y={bottom + 1} width={BAR} height={Math.max(1, size - 1.5)} fill={color} stroke={part === 'lump' ? C_INK_SOFT : 'none'} />;
              })}
              <text x={left + BAR / 2} y={bottom - 6} textAnchor="middle" className="nl">{inrShort(row.total)}</text>
              <text x={left + BAR / 2} y={H - 7} textAnchor="middle" className="tk">{monthName(row.month).replace(' 20', ' ')}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Full rupees normally; short form once a total reaches ₹1 crore, so table columns still fit. */
export const tableMoney = (largest) => (largest >= 10000000 ? inrShort : inr);
