import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CalendarRange,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  RotateCcw,
  SlidersHorizontal,
  TrendingUp,
} from 'lucide-react';
import { BD_STATUS_STYLES, formatBdStatus } from '../data/initialUnits';
import {
  BreakdownRecord,
  FleetUnit,
  RfuHistoryRecord,
} from '../types/fleet';
import { formatDurationId, formatReadableDateId } from '../utils/fleetUtils';
import {
  computeForecastPaReport,
  DailyMonthTrajectoryPoint,
  ForecastFleetScope,
  HourlyForecastPoint,
  PredictionSource,
  UnitForecastPrediction,
  WhatIfUnitSimulation,
} from '../utils/forecastPaUtils';

interface ForecastPaViewProps {
  masterUnits: FleetUnit[];
  bdRecords: BreakdownRecord[];
  rfuHistory: RfuHistoryRecord[];
  targetPaPct: number;
  onBackToBoard: () => void;
}

function formatClockTimeId(ms: number): string {
  const dt = new Date(ms);
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatShortDateClockId(ms: number): string {
  const dt = new Date(ms);
  const dd = String(dt.getDate()).padStart(2, '0');
  const mo = String(dt.getMonth() + 1).padStart(2, '0');
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${dd}/${mo} ${hh}:${mm}`;
}

function getPaToneText(pa: number, target: number): string {
  if (pa >= target) return 'text-emerald-700 dark:text-emerald-400';
  if (pa >= target - 5) return 'text-amber-700 dark:text-amber-400';
  return 'text-red-700 dark:text-red-400';
}

function getSourceBadgeStyle(source: PredictionSource, isOverdue: boolean): string {
  if (source === 'SIMULATION') {
    return 'bg-indigo-100 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800';
  }
  if (source === 'EST_RFU') {
    return 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
  }
  if (isOverdue) {
    return 'bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800';
  }
  return 'bg-sky-100 dark:bg-sky-950/70 text-sky-800 dark:text-sky-300 border-sky-200 dark:border-sky-800';
}

function HourlyProjectionChart({
  points,
  targetPaPct,
}: {
  points: HourlyForecastPoint[];
  targetPaPct: number;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 680;
  const height = 220;
  const padL = 42;
  const padR = 16;
  const padT = 18;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const allVals = points.flatMap((p) => [
    p.projectedPaPct,
    p.conservativePaPct,
    p.actualPaPct ?? p.projectedPaPct,
    targetPaPct,
  ]);
  const rawMin = Math.min(...allVals, targetPaPct - 5);
  const yMin = Math.max(0, Math.floor((rawMin - 3) / 5) * 5);
  const yMax = 100;
  const ySpan = Math.max(5, yMax - yMin);

  const xAt = (i: number) =>
    padL + (points.length > 1 ? (i / (points.length - 1)) * plotW : 0);
  const yAt = (val: number) =>
    padT + ((yMax - Math.min(yMax, Math.max(yMin, val))) / ySpan) * plotH;

  const actualPts = points
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => !p.isFuture && p.actualPaPct !== null);
  const lastActual = actualPts[actualPts.length - 1];
  const futurePts = points
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => p.isFuture);

  const projSegment = lastActual ? [lastActual, ...futurePts] : futurePts;

  const actualPath = actualPts
    .map(
      ({ p, i }, idx) =>
        `${idx === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(p.actualPaPct ?? p.projectedPaPct).toFixed(1)}`
    )
    .join(' ');

  const projPath = projSegment
    .map(
      ({ p, i }, idx) =>
        `${idx === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(p.projectedPaPct).toFixed(1)}`
    )
    .join(' ');

  const consPath = projSegment
    .map(
      ({ p, i }, idx) =>
        `${idx === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(p.conservativePaPct).toFixed(1)}`
    )
    .join(' ');

  const yTicks = [yMin, Math.round((yMin + yMax) / 2), yMax];
  const activeHover = hoverIdx !== null ? points[hoverIdx] ?? null : null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-0.5 bg-blue-600 dark:bg-blue-400 inline-block" />
            Realisasi Aktual
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-0.5 border-t-2 border-dashed border-emerald-600 dark:border-emerald-400 inline-block" />
            Proyeksi ETR &amp; Histori
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-0.5 border-t-2 border-dotted border-rose-500 inline-block" />
            Konservatif (Tanpa RFU)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-0.5 border-t border-dashed border-amber-500 inline-block" />
            Target {targetPaPct}%
          </span>
        </div>
        {activeHover && (
          <div className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-medium tabular-nums">
            {activeHover.hourLabel} ({activeHover.shiftLabel}) ·{' '}
            {activeHover.isFuture ? 'Proyeksi' : 'Aktual'}{' '}
            <strong>{activeHover.projectedPaPct.toFixed(1)}%</strong> ({activeHover.projectedRunningCount} run /{' '}
            {activeHover.projectedBdCount} BD)
          </div>
        )}
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full min-w-[520px] h-[220px] select-none"
          role="img"
          aria-label="Grafik proyeksi PA per jam selama 24 jam"
          onMouseLeave={() => setHoverIdx(null)}
        >
          {/* Grid lines */}
          {yTicks.map((tick) => {
            const y = yAt(tick);
            return (
              <g key={tick}>
                <line
                  x1={padL}
                  x2={width - padR}
                  y1={y}
                  y2={y}
                  stroke="currentColor"
                  strokeOpacity={0.12}
                  className="text-slate-400"
                />
                <text
                  x={padL - 6}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-slate-500 dark:fill-slate-400 text-[10px] tabular-nums"
                >
                  {tick}%
                </text>
              </g>
            );
          })}

          {/* Shift 2 boundary line at slot 12 (18:00) */}
          {points[12] && (
            <g>
              <line
                x1={xAt(12)}
                x2={xAt(12)}
                y1={padT}
                y2={height - padB}
                stroke="currentColor"
                strokeDasharray="3 3"
                strokeOpacity={0.35}
                className="text-slate-400"
              />
              <text
                x={xAt(12)}
                y={padT - 5}
                textAnchor="middle"
                className="fill-slate-500 dark:fill-slate-400 text-[9px] font-semibold"
              >
                Shift 2 (18:00)
              </text>
            </g>
          )}

          {/* Target PA line */}
          <line
            x1={padL}
            x2={width - padR}
            y1={yAt(targetPaPct)}
            y2={yAt(targetPaPct)}
            stroke="#f59e0b"
            strokeWidth={1.5}
            strokeDasharray="5 4"
          />

          {/* Conservative dotted curve */}
          {consPath && (
            <path
              d={consPath}
              fill="none"
              stroke="#f43f5e"
              strokeWidth={1.75}
              strokeDasharray="2 4"
            />
          )}

          {/* Projected ETR/History dashed curve */}
          {projPath && (
            <path
              d={projPath}
              fill="none"
              stroke="#059669"
              strokeWidth={2.5}
              strokeDasharray="6 4"
            />
          )}

          {/* Actual realized solid line */}
          {actualPath && (
            <path
              d={actualPath}
              fill="none"
              stroke="#2563eb"
              strokeWidth={2.75}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Points & X-axis labels */}
          {points.map((p, i) => {
            const cx = xAt(i);
            const cy = yAt(p.isFuture ? p.projectedPaPct : p.actualPaPct ?? p.projectedPaPct);
            const isHovered = hoverIdx === i;
            return (
              <g key={p.slotIndex}>
                {i % 3 === 0 && (
                  <text
                    x={cx}
                    y={height - 10}
                    textAnchor="middle"
                    className="fill-slate-500 dark:fill-slate-400 text-[10px] tabular-nums"
                  >
                    {p.hourLabel}
                  </text>
                )}
                <circle
                  cx={cx}
                  cy={cy}
                  r={isHovered ? 5 : 2.5}
                  fill={p.isFuture ? '#059669' : '#2563eb'}
                  stroke="#ffffff"
                  strokeWidth={1.2}
                />
                <rect
                  x={cx - plotW / Math.max(1, points.length * 2)}
                  y={padT}
                  width={plotW / Math.max(1, points.length - 1)}
                  height={plotH}
                  fill="transparent"
                  className="cursor-pointer"
                  onMouseEnter={() => setHoverIdx(i)}
                />
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

function MonthlyTrajectoryChart({
  points,
  targetPaPct,
}: {
  points: DailyMonthTrajectoryPoint[];
  targetPaPct: number;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 680;
  const height = 220;
  const padL = 42;
  const padR = 16;
  const padT = 18;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const allVals = points.flatMap((p) => [
    p.cumulativePaPct,
    p.conservativeCumulativePaPct,
    targetPaPct,
  ]);
  const rawMin = Math.min(...allVals, targetPaPct - 5);
  const yMin = Math.max(0, Math.floor((rawMin - 3) / 5) * 5);
  const yMax = 100;
  const ySpan = Math.max(5, yMax - yMin);

  const xAt = (i: number) =>
    padL + (points.length > 1 ? (i / (points.length - 1)) * plotW : 0);
  const yAt = (val: number) =>
    padT + ((yMax - Math.min(yMax, Math.max(yMin, val))) / ySpan) * plotH;

  const actualPts = points.map((p, i) => ({ p, i })).filter(({ p }) => !p.isFuture);
  const lastActual = actualPts[actualPts.length - 1];
  const futurePts = points.map((p, i) => ({ p, i })).filter(({ p }) => p.isFuture);
  const projPts = lastActual ? [lastActual, ...futurePts] : futurePts;

  const actualPath = actualPts
    .map(
      ({ p, i }, idx) =>
        `${idx === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(p.cumulativePaPct).toFixed(1)}`
    )
    .join(' ');

  const projPath = projPts
    .map(
      ({ p, i }, idx) =>
        `${idx === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(p.cumulativePaPct).toFixed(1)}`
    )
    .join(' ');

  const consPath = projPts
    .map(
      ({ p, i }, idx) =>
        `${idx === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(p.conservativeCumulativePaPct).toFixed(1)}`
    )
    .join(' ');

  const yTicks = [yMin, Math.round((yMin + yMax) / 2), yMax];
  const activeHover = hoverIdx !== null ? points[hoverIdx] ?? null : null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-0.5 bg-blue-600 dark:bg-blue-400 inline-block" />
            Kumulatif MTD
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-0.5 border-t-2 border-dashed border-indigo-600 dark:border-indigo-400 inline-block" />
            Proyeksi Realistis EOM
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-0.5 border-t-2 border-dotted border-rose-500 inline-block" />
            Konservatif EOM
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-0.5 border-t border-dashed border-amber-500 inline-block" />
            Target {targetPaPct}%
          </span>
        </div>
        {activeHover && (
          <div className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-medium tabular-nums">
            Tgl {activeHover.dayLabel} ({activeHover.isFuture ? 'Proyeksi' : activeHover.isToday ? 'Hari Ini' : 'Aktual'}) ·
            Harian <strong>{activeHover.dailyPaPct.toFixed(1)}%</strong> · Kumulatif{' '}
            <strong>{activeHover.cumulativePaPct.toFixed(1)}%</strong>
          </div>
        )}
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full min-w-[520px] h-[220px] select-none"
          role="img"
          aria-label="Grafik proyeksi kumulatif PA akhir bulan"
          onMouseLeave={() => setHoverIdx(null)}
        >
          {yTicks.map((tick) => {
            const y = yAt(tick);
            return (
              <g key={tick}>
                <line
                  x1={padL}
                  x2={width - padR}
                  y1={y}
                  y2={y}
                  stroke="currentColor"
                  strokeOpacity={0.12}
                  className="text-slate-400"
                />
                <text
                  x={padL - 6}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-slate-500 dark:fill-slate-400 text-[10px] tabular-nums"
                >
                  {tick}%
                </text>
              </g>
            );
          })}

          <line
            x1={padL}
            x2={width - padR}
            y1={yAt(targetPaPct)}
            y2={yAt(targetPaPct)}
            stroke="#f59e0b"
            strokeWidth={1.5}
            strokeDasharray="5 4"
          />

          {consPath && (
            <path
              d={consPath}
              fill="none"
              stroke="#f43f5e"
              strokeWidth={1.75}
              strokeDasharray="2 4"
            />
          )}

          {projPath && (
            <path
              d={projPath}
              fill="none"
              stroke="#4f46e5"
              strokeWidth={2.5}
              strokeDasharray="6 4"
            />
          )}

          {actualPath && (
            <path
              d={actualPath}
              fill="none"
              stroke="#2563eb"
              strokeWidth={2.75}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {points.map((p, i) => {
            const cx = xAt(i);
            const cy = yAt(p.cumulativePaPct);
            const isHovered = hoverIdx === i;
            const showTick =
              i === 0 || i === points.length - 1 || p.dayNumber % 5 === 0 || p.isToday;
            return (
              <g key={p.dateStr}>
                {showTick && (
                  <text
                    x={cx}
                    y={height - 10}
                    textAnchor="middle"
                    className={`text-[10px] tabular-nums ${
                      p.isToday
                        ? 'fill-blue-700 dark:fill-blue-400 font-bold'
                        : 'fill-slate-500 dark:fill-slate-400'
                    }`}
                  >
                    {p.dayLabel}
                  </text>
                )}
                <circle
                  cx={cx}
                  cy={cy}
                  r={isHovered ? 5 : p.isToday ? 4 : 2}
                  fill={p.isFuture ? '#4f46e5' : '#2563eb'}
                  stroke="#ffffff"
                  strokeWidth={1.2}
                />
                <rect
                  x={cx - plotW / Math.max(1, points.length * 2)}
                  y={padT}
                  width={plotW / Math.max(1, points.length - 1)}
                  height={plotH}
                  fill="transparent"
                  className="cursor-pointer"
                  onMouseEnter={() => setHoverIdx(i)}
                />
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export function ForecastPaView({
  masterUnits,
  bdRecords,
  rfuHistory,
  targetPaPct,
  onBackToBoard,
}: ForecastPaViewProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [fleetScope, setFleetScope] = useState<ForecastFleetScope>('ALL');
  const [simulations, setSimulations] = useState<Record<string, WhatIfUnitSimulation>>({});
  const [copiedWa, setCopiedWa] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);

  const report = useMemo(
    () =>
      computeForecastPaReport({
        masterUnits,
        bdRecords,
        rfuHistory,
        targetPaPct,
        fleetScope,
        simulations,
        nowMs,
      }),
    [masterUnits, bdRecords, rfuHistory, targetPaPct, fleetScope, simulations, nowMs]
  );

  const activeShiftForecast =
    report.shiftForecasts.find((s) => s.id === report.activeShiftId) ?? report.shiftForecasts[0];
  const today24Forecast = report.shiftForecasts[2];
  const { monthlyForecast } = report;

  const setUnitSimulation = (bdId: string, next: WhatIfUnitSimulation | null) => {
    setSimulations((prev) => {
      const updated = { ...prev };
      if (!next) {
        delete updated[bdId];
      } else {
        updated[bdId] = next;
      }
      return updated;
    });
  };

  const handleCopySummaryWa = async () => {
    const lines = [
      `*FORECAST PA ARMADA (${report.fleetScope === 'ALL' ? 'SEMUA GRUP' : report.fleetScope})*`,
      `Tanggal Shift: ${formatReadableDateId(report.opShiftDate)} | Update: ${formatClockTimeId(report.generatedAtMs)}`,
      `Populasi: ${report.totalFleetCount} unit | Running: ${report.currentRunningCount} | BD: ${report.currentBdCount} (Live PA: ${report.livePaPct.toFixed(1)}%)`,
      `Target PA: ${report.targetPaPct.toFixed(1)}%`,
      '',
      `*1. Proyeksi Shift & Harian:*`,
      `- ${activeShiftForecast.label}: *${activeShiftForecast.predictedPaPct.toFixed(1)}%* (Konservatif ${activeShiftForecast.conservativePaPct.toFixed(1)}%)`,
      `- Harian 24 Jam: *${today24Forecast.predictedPaPct.toFixed(1)}%* (Konservatif ${today24Forecast.conservativePaPct.toFixed(1)}%)`,
      '',
      `*2. Proyeksi Akhir Bulan (${monthlyForecast.monthLabel}):*`,
      `- Realisasi MTD: ${monthlyForecast.mtdRealizedPaPct.toFixed(1)}%`,
      `- Proyeksi Realistis EOM: *${monthlyForecast.projectedEomRealisticPct.toFixed(1)}%* (Optimis ${monthlyForecast.projectedEomOptimisticPct.toFixed(1)}% / Konservatif ${monthlyForecast.projectedEomConservativePct.toFixed(1)}%)`,
      `- Target Kejar Sisa Bulan: min *${monthlyForecast.requiredRemainingDailyPaPct.toFixed(1)}%/hari* (maks rata-rata ${monthlyForecast.maxAvgBdUnitsToHitTarget} unit BD)`,
    ];
    if (report.unitPredictions.length > 0) {
      lines.push('', '*3. Prioritas Unit Penyelamat PA (Top 5):*');
      report.unitPredictions.slice(0, 5).forEach((u, i) => {
        lines.push(
          `${i + 1}. ${u.unitCode} [${u.status}] → Est RFU ${formatShortDateClockId(u.predictedEndMs)} (${u.sourceLabel}) · Dampak +${u.impactTodayPaPct.toFixed(2)}% PA`
        );
      });
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedWa(true);
      setTimeout(() => setCopiedWa(false), 2000);
    } catch {
      // Ignore clipboard failures cleanly
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Controls */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <TrendingUp className="w-5 h-5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
              Forecast PA Armada (Shift, Harian &amp; Akhir Bulan)
            </h1>
            {report.simulationActiveCount > 0 && (
              <span className="px-2 py-0.5 text-[11px] font-semibold bg-indigo-100 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 rounded">
                Mode Simulasi ({report.simulationActiveCount} unit)
              </span>
            )}
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Shift operasional <span className="font-semibold text-slate-800 dark:text-slate-200">{formatReadableDateId(report.opShiftDate)}</span> ·{' '}
            Prediksi otomatis memakai <strong>EST RFU</strong>, atau <strong>rata-rata durasi histori ({report.historicalSummary.totalSamples} data RFU)</strong> jika ETR kosong/lewat.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Fleet scope switcher */}
          <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5">
            {(['ALL', 'PMSC', 'PMVV'] as ForecastFleetScope[]).map((scope) => (
              <button
                key={scope}
                type="button"
                onClick={() => setFleetScope(scope)}
                className={`px-2.5 py-1 text-xs font-semibold rounded transition-colors cursor-pointer ${
                  fleetScope === scope
                    ? 'bg-white dark:bg-slate-700 text-blue-700 dark:text-blue-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {scope === 'ALL' ? 'Semua' : scope}
              </button>
            ))}
          </div>

          {report.simulationActiveCount > 0 && (
            <button
              type="button"
              onClick={() => setSimulations({})}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-950 border border-indigo-200 dark:border-indigo-800 rounded-md cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reset Simulasi</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleCopySummaryWa()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-950 border border-emerald-200 dark:border-emerald-800 rounded-md cursor-pointer"
          >
            {copiedWa ? (
              <>
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Tersalin!</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Salin Ringkasan WA</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onBackToBoard}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Board</span>
          </button>
        </div>
      </div>

      {/* Top 4 KPI Horizon Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {/* Card 1: Live Now */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>PA Live Saat Ini</span>
            <Activity className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className={`text-2xl font-bold tabular-nums ${getPaToneText(report.livePaPct, report.targetPaPct)}`}>
              {report.livePaPct.toFixed(1)}%
            </span>
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
              Target {report.targetPaPct.toFixed(1)}%
            </span>
          </div>
          <div className="text-xs text-slate-600 dark:text-slate-400 flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800 tabular-nums">
            <span>{report.currentRunningCount} Running</span>
            <span className="font-semibold text-red-600 dark:text-red-400">{report.currentBdCount} BD Aktif</span>
          </div>
        </div>

        {/* Card 2: Active Shift Forecast */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Forecast {activeShiftForecast.shortLabel}</span>
            <Clock className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span
              className={`text-2xl font-bold tabular-nums ${getPaToneText(
                activeShiftForecast.predictedPaPct,
                report.targetPaPct
              )}`}
            >
              {activeShiftForecast.predictedPaPct.toFixed(1)}%
            </span>
            <span
              className={`text-[11px] font-semibold tabular-nums ${
                activeShiftForecast.deltaVsTargetPct >= 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-red-700 dark:text-red-400'
              }`}
            >
              {activeShiftForecast.deltaVsTargetPct >= 0 ? '+' : ''}
              {activeShiftForecast.deltaVsTargetPct.toFixed(1)}% vs Target
            </span>
          </div>
          <div className="text-[11px] text-slate-600 dark:text-slate-400 flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800 tabular-nums">
            <span>
              Aktual s/d kini:{' '}
              <strong>
                {activeShiftForecast.realizedPaPct !== null
                  ? `${activeShiftForecast.realizedPaPct.toFixed(1)}%`
                  : '-'}
              </strong>
            </span>
            <span>Konservatif: {activeShiftForecast.conservativePaPct.toFixed(1)}%</span>
          </div>
        </div>

        {/* Card 3: 24H Today Forecast */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Forecast Harian (24 Jam)</span>
            <TrendingUp className="w-4 h-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span
              className={`text-2xl font-bold tabular-nums ${getPaToneText(
                today24Forecast.predictedPaPct,
                report.targetPaPct
              )}`}
            >
              {today24Forecast.predictedPaPct.toFixed(1)}%
            </span>
            <span
              className={`text-[11px] font-semibold tabular-nums ${
                today24Forecast.deltaVsTargetPct >= 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-red-700 dark:text-red-400'
              }`}
            >
              {today24Forecast.deltaVsTargetPct >= 0 ? '+' : ''}
              {today24Forecast.deltaVsTargetPct.toFixed(1)}% vs Target
            </span>
          </div>
          <div className="text-[11px] text-slate-600 dark:text-slate-400 flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800 tabular-nums">
            <span>Risiko BD Baru: {today24Forecast.riskPaPct.toFixed(1)}%</span>
            <span>Konservatif: {today24Forecast.conservativePaPct.toFixed(1)}%</span>
          </div>
        </div>

        {/* Card 4: Monthly EOM Forecast & Required Run Rate */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Forecast Akhir {monthlyForecast.monthLabel}</span>
            <CalendarRange className="w-4 h-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span
              className={`text-2xl font-bold tabular-nums ${getPaToneText(
                monthlyForecast.projectedEomRealisticPct,
                report.targetPaPct
              )}`}
            >
              {monthlyForecast.projectedEomRealisticPct.toFixed(1)}%
            </span>
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
              MTD {monthlyForecast.mtdRealizedPaPct.toFixed(1)}%
            </span>
          </div>
          <div className="text-[11px] text-slate-600 dark:text-slate-400 flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800 tabular-nums">
            <span>Optimis: {monthlyForecast.projectedEomOptimisticPct.toFixed(1)}%</span>
            <span>Konservatif: {monthlyForecast.projectedEomConservativePct.toFixed(1)}%</span>
          </div>
        </div>
      </div>

      {/* Required Run-Rate & Scenario Comparison Banner */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Monthly Target Run-rate Guide */}
        <div
          className={`lg:col-span-5 rounded-lg border p-3.5 flex items-start gap-3 ${
            monthlyForecast.targetStatus === 'ON_TRACK'
              ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900'
              : monthlyForecast.targetStatus === 'NEED_PUSH'
              ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900'
              : 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-900'
          }`}
        >
          {monthlyForecast.targetStatus === 'ON_TRACK' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
          ) : (
            <AlertTriangle
              className={`w-5 h-5 shrink-0 mt-0.5 ${
                monthlyForecast.targetStatus === 'NEED_PUSH'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
              aria-hidden="true"
            />
          )}
          <div className="space-y-1 text-xs">
            <div className="font-bold text-slate-900 dark:text-slate-100">
              {monthlyForecast.targetStatus === 'ON_TRACK'
                ? 'Target Akhir Bulan Aman (On Track)'
                : monthlyForecast.targetStatus === 'NEED_PUSH'
                ? 'Perlu Percepatan RFU untuk Tembus Target Bulanan'
                : 'Kritis — Selisih MTD Terlalu Lebar untuk Target Bulanan'}
            </div>
            <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
              Sisa <strong>{monthlyForecast.remainingDaysFloat} hari</strong> bulan ini: agar akhir{' '}
              {monthlyForecast.monthLabel} ditutup di <strong>{report.targetPaPct.toFixed(1)}%</strong>, PA harian sisa bulan harus dijaga minimal{' '}
              <strong className="tabular-nums">{monthlyForecast.requiredRemainingDailyPaPct.toFixed(1)}%</strong>{' '}
              (maksimal rata-rata <strong className="tabular-nums">{monthlyForecast.maxAvgBdUnitsToHitTarget} unit BD</strong> bersamaan).
              {!monthlyForecast.isAchievable && ' (Butuh >100% — secara matematis sulit terkejar penuh kecuali durasi BD ditekan ekstrem.)'}
            </p>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              Tren 7 hari terakhir: <strong>{monthlyForecast.recent7dAvgPaPct.toFixed(1)}%</strong> · Rata-rata BD masuk:{' '}
              <strong>{report.historicalSummary.avgDailyEvents.toFixed(1)} kejadian/hari</strong>
            </div>
          </div>
        </div>

        {/* Shift 1 vs Shift 2 vs 24H Breakdown Table */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5">
          <div className="text-xs font-bold text-slate-800 dark:text-slate-200 mb-2">
            Perbandingan Skenario Forecast Hari Ini ({formatReadableDateId(report.opShiftDate)})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-1.5 text-left font-semibold">Jendela Waktu</th>
                  <th className="py-1.5 text-right font-semibold">Aktual s/d Kini</th>
                  <th className="py-1.5 text-right font-semibold">Prediksi (ETR/Histori)</th>
                  <th className="py-1.5 text-right font-semibold">+Risiko BD Baru</th>
                  <th className="py-1.5 text-right font-semibold">Konservatif</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                {report.shiftForecasts.map((sf) => (
                  <tr key={sf.id}>
                    <td className="py-2 font-semibold text-slate-800 dark:text-slate-200">
                      {sf.label}
                      {sf.id === report.activeShiftId && (
                        <span className="ml-1.5 px-1.5 py-0.5 text-[10px] font-semibold bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 rounded">
                          Berjalan
                        </span>
                      )}
                    </td>
                    <td className="py-2 text-right text-slate-600 dark:text-slate-400">
                      {sf.realizedPaPct !== null ? `${sf.realizedPaPct.toFixed(1)}%` : 'Belum mulai'}
                    </td>
                    <td className={`py-2 text-right font-bold ${getPaToneText(sf.predictedPaPct, report.targetPaPct)}`}>
                      {sf.predictedPaPct.toFixed(1)}%
                    </td>
                    <td className="py-2 text-right text-amber-700 dark:text-amber-400 font-medium">
                      {sf.riskPaPct.toFixed(1)}%
                    </td>
                    <td className="py-2 text-right text-rose-700 dark:text-rose-400 font-medium">
                      {sf.conservativePaPct.toFixed(1)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Dual Charts: Hourly 24H Projection & Monthly EOM Trajectory */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 sm:p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Kurva Proyeksi PA Per Jam (24 Jam)
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Realisasi historis shift berjalan dilanjutkan proyeksi kesiapan unit per jam s/d 06:00 besok.
              </p>
            </div>
          </div>
          <HourlyProjectionChart points={report.hourlyCurve} targetPaPct={report.targetPaPct} />
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 sm:p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Lintasan Kumulatif PA Akhir Bulan ({monthlyForecast.monthLabel})
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Realisasi MTD (tgl 1 s/d hari ini) + proyeksi akhir bulan dibanding target {report.targetPaPct.toFixed(1)}%.
              </p>
            </div>
          </div>
          <MonthlyTrajectoryChart points={monthlyForecast.trajectory} targetPaPct={report.targetPaPct} />
        </section>
      </div>

      {/* Priority Rescue List + Interactive What-If Simulation */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Prioritas Unit Penyelamat PA &amp; Simulasi What-If ({report.unitPredictions.length} BD Aktif)
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Diurutkan dari unit yang paling besar mendongkrak PA jika dipercepat RFU. Klik tombol simulasi untuk menguji skenario tanpa mengubah data asli.
            </p>
          </div>
          {report.simulationActiveCount > 0 && (
            <button
              type="button"
              onClick={() => setSimulations({})}
              className="self-start sm:self-auto inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 rounded cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reset Semua Simulasi</span>
            </button>
          )}
        </div>

        {report.unitPredictions.length === 0 ? (
          <div className="py-8 text-center text-sm text-emerald-700 dark:text-emerald-400 bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900 rounded-lg">
            Semua unit dalam kondisi Running (0 BD Aktif). Forecast PA 24 jam berada pada performa optimal!
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/50">
                  <th className="py-2 px-2.5 text-left font-semibold">Unit</th>
                  <th className="py-2 px-2.5 text-left font-semibold">Status &amp; Komponen</th>
                  <th className="py-2 px-2.5 text-right font-semibold">Aging BD</th>
                  <th className="py-2 px-2.5 text-left font-semibold">Prediksi Selesai &amp; Basis</th>
                  <th className="py-2 px-2.5 text-right font-semibold">Dampak PA</th>
                  <th className="py-2 px-2.5 text-left font-semibold">Simulasi What-If</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {report.unitPredictions.map((u: UnitForecastPrediction) => {
                  const statusStyle = BD_STATUS_STYLES[u.status];
                  const sim = simulations[u.bdId];
                  return (
                    <tr
                      key={u.bdId}
                      className={
                        u.hasSimulationOverride
                          ? 'bg-indigo-50/50 dark:bg-indigo-950/20'
                          : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                      }
                    >
                      <td className="py-2.5 px-2.5 align-top whitespace-nowrap">
                        <div className="font-bold text-slate-900 dark:text-slate-100">{u.unitCode}</div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          {u.fleetGroup} · {u.lokasi}
                        </div>
                      </td>
                      <td className="py-2.5 px-2.5 align-top max-w-[230px]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`px-1.5 py-0.5 text-[10px] font-bold rounded border ${statusStyle.bg} ${statusStyle.text} ${statusStyle.border}`}
                          >
                            {formatBdStatus(u.status)}
                          </span>
                          <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                            {u.komponen}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5">
                          {u.keterangan}
                        </div>
                      </td>
                      <td className="py-2.5 px-2.5 align-top text-right whitespace-nowrap tabular-nums">
                        <div className="font-semibold text-slate-800 dark:text-slate-200">
                          {formatDurationId(u.elapsedMinutes)}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          Sisa est: {formatDurationId(u.remainingMinutes)}
                        </div>
                      </td>
                      <td className="py-2.5 px-2.5 align-top">
                        <div className="font-bold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                          {u.remainingMinutes >= 72 * 60
                            ? 'Tetap BD (>72j)'
                            : formatShortDateClockId(u.predictedEndMs)}
                        </div>
                        <span
                          className={`inline-block mt-0.5 px-1.5 py-0.5 text-[10px] font-semibold rounded border ${getSourceBadgeStyle(
                            u.source,
                            u.isOverdueEtr
                          )}`}
                        >
                          {u.sourceLabel}
                        </span>
                      </td>
                      <td className="py-2.5 px-2.5 align-top text-right whitespace-nowrap tabular-nums">
                        <div className="font-bold text-emerald-700 dark:text-emerald-400">
                          +{u.impactTodayPaPct.toFixed(2)}% <span className="text-[10px] font-normal text-slate-500">24J</span>
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          +{u.impactShiftPaPct.toFixed(2)}% Shift
                        </div>
                      </td>
                      <td className="py-2.5 px-2.5 align-top">
                        <div className="flex flex-wrap items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setUnitSimulation(u.bdId, { mode: 'RFU_NOW' })}
                            className={`px-2 py-1 text-[10px] font-semibold rounded border cursor-pointer ${
                              sim?.mode === 'RFU_NOW'
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/50'
                            }`}
                          >
                            RFU Skrg
                          </button>
                          {[2, 4, 8].map((hrs) => (
                            <button
                              key={hrs}
                              type="button"
                              onClick={() =>
                                setUnitSimulation(u.bdId, {
                                  mode: 'CUSTOM_HOURS',
                                  customHoursFromNow: hrs,
                                })
                              }
                              className={`px-2 py-1 text-[10px] font-semibold rounded border cursor-pointer tabular-nums ${
                                sim?.mode === 'CUSTOM_HOURS' && sim.customHoursFromNow === hrs
                                  ? 'bg-indigo-600 text-white border-indigo-600'
                                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-indigo-50 dark:hover:bg-indigo-950/50'
                              }`}
                            >
                              +{hrs}j
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => setUnitSimulation(u.bdId, { mode: 'KEEP_BD' })}
                            className={`px-2 py-1 text-[10px] font-semibold rounded border cursor-pointer ${
                              sim?.mode === 'KEEP_BD'
                                ? 'bg-rose-600 text-white border-rose-600'
                                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-rose-50 dark:hover:bg-rose-950/50'
                            }`}
                          >
                            Tetap BD
                          </button>
                          {sim && (
                            <button
                              type="button"
                              onClick={() => setUnitSimulation(u.bdId, null)}
                              className="px-1.5 py-1 text-[10px] font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
                            >
                              Reset
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Historical MTTR Reference Card */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Referensi Rata-Rata Durasi Perbaikan Histori ({report.historicalSummary.totalSamples} Catatan RFU)
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            MTTR Global: <strong>{formatDurationId(report.historicalSummary.globalAvgMinutes)}</strong> · P75:{' '}
            <strong>{formatDurationId(report.historicalSummary.globalP75Minutes)}</strong>
          </span>
        </div>

        {report.historicalSummary.totalSamples === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Belum ada catatan Riwayat RFU untuk menghitung rata-rata historis; unit tanpa ETR memakai estimasi bawaan 4 jam hingga data RFU terkumpul.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div>
              <div className="font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Rata-Rata Durasi per Status BD
              </div>
              <div className="space-y-1.5">
                {report.historicalSummary.byStatus.slice(0, 6).map((s) => (
                  <div
                    key={s.status}
                    className="flex items-center justify-between px-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 tabular-nums"
                  >
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {s.status} · {s.label}
                    </span>
                    <span className="text-slate-600 dark:text-slate-400">
                      Avg <strong className="text-slate-900 dark:text-slate-100">{formatDurationId(s.avgMinutes)}</strong> ({s.sampleCount}x)
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <div className="font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Rata-Rata Durasi per Komponen Terbanyak
              </div>
              {report.historicalSummary.byComponent.length === 0 ? (
                <div className="px-2.5 py-3 rounded bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400">
                  Belum ada data komponen di Riwayat RFU.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {report.historicalSummary.byComponent.slice(0, 6).map((c) => (
                    <div
                      key={c.komponen}
                      className="flex items-center justify-between px-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 tabular-nums"
                    >
                      <span className="font-semibold text-slate-800 dark:text-slate-200 truncate pr-2">
                        {c.komponen}
                      </span>
                      <span className="text-slate-600 dark:text-slate-400 shrink-0">
                        Avg <strong className="text-slate-900 dark:text-slate-100">{formatDurationId(c.avgMinutes)}</strong> ({c.sampleCount}x)
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
