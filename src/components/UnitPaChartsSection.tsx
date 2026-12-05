import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { BD_STATUS_LABELS } from '../data/initialUnits';
import { BdStatus, FleetGroup } from '../types/fleet';
import { formatDurationId } from '../utils/fleetUtils';
import {
  formatHoursDecimalId,
  StatusDistributionRow,
  UnitPaReport,
  UnitPaRow,
} from '../utils/unitPaUtils';

export const BD_STATUS_HEX_COLORS: Record<BdStatus, string> = {
  B1: '#dc2626', // Waiting Part - Crimson
  B0: '#2563eb', // On Progress - Royal Blue
  BS: '#0d9488', // Scheduled Maintenance - Teal
  B2: '#d97706', // Waiting Man power - Amber
  B3: '#7c3aed', // Warranty Dealer - Violet
  B4: '#be123c', // Accident / Fiss - Rose
  B5: '#ea580c', // Breakdown Tyre - Orange
  B6: '#0284c7', // Out Site Repair - Sky
  B7: '#65a30d', // Waiting Transportation - Lime
  B8: '#4f46e5', // Waiting Vessel - Indigo
  B9: '#ca8a04', // Waiting Tool - Gold
  B10: '#64748b', // Bad Weather - Slate
};

export function getBdStatusHexColor(code: BdStatus): string {
  return BD_STATUS_HEX_COLORS[code] ?? '#475569';
}

interface DonutSliceGeometry {
  row: StatusDistributionRow;
  color: string;
  dashLength: number;
  dashOffset: number;
}

interface UnitPaDonutSvgProps {
  activeStatuses: StatusDistributionRow[];
  totalBdMinutes: number;
  avgPaPct: number;
  hasStarted: boolean;
  selectedStatus: 'ALL' | BdStatus;
  hoveredStatus: BdStatus | null;
  size?: number;
  interactive?: boolean;
  forceLight?: boolean;
  onHoverStatus?: (status: BdStatus | null) => void;
  onSelectStatus?: (status: BdStatus) => void;
}

export function UnitPaDonutSvg({
  activeStatuses,
  totalBdMinutes,
  avgPaPct,
  hasStarted,
  selectedStatus,
  hoveredStatus,
  size = 196,
  interactive = true,
  forceLight = false,
  onHoverStatus,
  onSelectStatus,
}: UnitPaDonutSvgProps) {
  const radius = 70;
  const circumference = 2 * Math.PI * radius;

  const slices: DonutSliceGeometry[] = useMemo(() => {
    const totalMinutes = activeStatuses.reduce((sum, s) => sum + s.totalMinutes, 0);
    if (totalMinutes <= 0) return [];

    let cumulativeLength = 0;
    return activeStatuses.map((row) => {
      const fraction = row.totalMinutes / totalMinutes;
      const rawLength = fraction * circumference;
      const gap = activeStatuses.length > 1 ? Math.min(2, rawLength * 0.15) : 0;
      const dashLength = Math.max(0.5, rawLength - gap);
      const dashOffset = -cumulativeLength;
      cumulativeLength += rawLength;
      return {
        row,
        color: getBdStatusHexColor(row.code),
        dashLength,
        dashOffset,
      };
    });
  }, [activeStatuses, circumference]);

  const focusedCode = hoveredStatus ?? (selectedStatus !== 'ALL' ? selectedStatus : null);
  const focusedRow = focusedCode
    ? activeStatuses.find((s) => s.code === focusedCode) ?? null
    : null;

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 184 184"
        className="overflow-visible"
        role="img"
        aria-label="Diagram donat distribusi jam breakdown per status"
      >
        {/* Base neutral ring */}
        <circle
          cx="92"
          cy="92"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="24"
          className={forceLight ? 'text-slate-100' : 'text-slate-100 dark:text-slate-800'}
        />

        {slices.length > 0 && (
          <g transform="rotate(-90 92 92)">
            {slices.map((slice) => {
              const isFocused = focusedCode === slice.row.code;
              const isDimmed = focusedCode !== null && !isFocused;
              return (
                <circle
                  key={slice.row.code}
                  cx="92"
                  cy="92"
                  r={radius}
                  fill="none"
                  stroke={slice.color}
                  strokeWidth={isFocused ? 29 : 24}
                  strokeDasharray={`${slice.dashLength} ${circumference}`}
                  strokeDashoffset={slice.dashOffset}
                  strokeLinecap="butt"
                  opacity={isDimmed ? 0.35 : 1}
                  className={
                    interactive
                      ? 'transition-all duration-150 cursor-pointer focus:outline-none'
                      : ''
                  }
                  onMouseEnter={
                    interactive && onHoverStatus
                      ? () => onHoverStatus(slice.row.code)
                      : undefined
                  }
                  onMouseLeave={
                    interactive && onHoverStatus ? () => onHoverStatus(null) : undefined
                  }
                  onClick={
                    interactive && onSelectStatus
                      ? () => onSelectStatus(slice.row.code)
                      : undefined
                  }
                />
              );
            })}
          </g>
        )}
      </svg>

      {/* Center readout */}
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
        {focusedRow ? (
          <>
            <span
              className="font-mono text-xs font-bold tracking-tight"
              style={{ color: getBdStatusHexColor(focusedRow.code) }}
            >
              {focusedRow.code}
            </span>
            <span
              className={`font-mono text-lg font-bold tabular-nums leading-tight ${
                forceLight ? 'text-slate-900' : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {focusedRow.shareOfBdPct.toFixed(1)}%
            </span>
            <span
              className={`font-mono text-[11px] tabular-nums mt-0.5 ${
                forceLight ? 'text-slate-500' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {formatHoursDecimalId(focusedRow.totalMinutes)}
            </span>
          </>
        ) : slices.length > 0 ? (
          <>
            <span
              className={`text-[11px] font-medium ${
                forceLight ? 'text-slate-500' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Total Jam BD
            </span>
            <span
              className={`font-mono text-lg font-bold tabular-nums leading-tight mt-0.5 ${
                forceLight ? 'text-slate-900' : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {formatHoursDecimalId(totalBdMinutes)}
            </span>
            <span
              className={`font-mono text-[11px] tabular-nums mt-0.5 ${
                forceLight ? 'text-slate-500' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              PA {hasStarted ? `${avgPaPct.toFixed(1)}%` : '—'}
            </span>
          </>
        ) : (
          <>
            <span
              className={`text-[11px] font-medium ${
                forceLight ? 'text-emerald-700' : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              Tanpa BD
            </span>
            <span
              className={`font-mono text-lg font-bold tabular-nums leading-tight ${
                forceLight ? 'text-emerald-700' : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              100.0%
            </span>
            <span
              className={`text-[11px] mt-0.5 ${
                forceLight ? 'text-slate-500' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Armada Ready
            </span>
          </>
        )}
      </div>
    </div>
  );
}

interface UnitPaChartsSectionProps {
  report: UnitPaReport;
  targetPaPct: number;
  statusFilter: 'ALL' | BdStatus;
  groupFilter: 'ALL' | FleetGroup;
  onToggleStatusFilter: (status: BdStatus) => void;
  onResetStatusFilter: () => void;
  onSelectUnit: (unitCode: string) => void;
}

export function UnitPaChartsSection({
  report,
  targetPaPct,
  statusFilter,
  groupFilter,
  onToggleStatusFilter,
  onResetStatusFilter,
  onSelectUnit,
}: UnitPaChartsSectionProps) {
  const [distViewMode, setDistViewMode] = useState<'DIAGRAM' | 'LIST'>('DIAGRAM');
  const [showAllStatuses, setShowAllStatuses] = useState(false);
  const [hoveredStatus, setHoveredStatus] = useState<BdStatus | null>(null);
  const [showHeatmap, setShowHeatmap] = useState(true);

  const activeStatuses = useMemo(
    () =>
      [...report.statusDistribution]
        .filter((s) => s.totalMinutes > 0)
        .sort((a, b) => b.totalMinutes - a.totalMinutes),
    [report.statusDistribution]
  );

  const visibleListStatuses = useMemo(() => {
    if (showAllStatuses || activeStatuses.length === 0) {
      return report.statusDistribution;
    }
    return activeStatuses;
  }, [activeStatuses, report.statusDistribution, showAllStatuses]);

  const maxStatusMinutes = useMemo(() => {
    const maxVal = Math.max(...report.statusDistribution.map((s) => s.totalMinutes), 0);
    return maxVal > 0 ? maxVal : 1;
  }, [report.statusDistribution]);

  const maxWorstBdMinutes = useMemo(() => {
    const maxVal = Math.max(...report.worstUnits.map((u) => u.bdMinutes), 0);
    return maxVal > 0 ? maxVal : 1;
  }, [report.worstUnits]);

  const worstUnitsLegendStatuses = useMemo(() => {
    const seen = new Set<BdStatus>();
    for (const unit of report.worstUnits) {
      for (const slice of unit.statusSlices) {
        seen.add(slice.status);
      }
    }
    return activeStatuses.filter((s) => seen.has(s.code));
  }, [activeStatuses, report.worstUnits]);

  const groupedHeatmap = useMemo(() => {
    const order: FleetGroup[] = ['PMSC', 'PMVV', 'LAINNYA'];
    return order
      .map((grp) => {
        const units = report.rows.filter((r) => r.fleetGroup === grp);
        if (units.length === 0) return null;
        const totalPeriod = units.reduce((acc, u) => acc + u.periodMinutes, 0);
        const totalReady = units.reduce((acc, u) => acc + u.readyMinutes, 0);
        const grpAvgPa = totalPeriod > 0 ? (totalReady / totalPeriod) * 100 : 100;
        const currentlyBd = units.filter((u) => u.currentState === 'BD').length;
        return {
          fleetGroup: grp,
          units,
          grpAvgPa,
          currentlyBd,
        };
      })
      .filter((g): g is NonNullable<typeof g> => g !== null);
  }, [report.rows]);

  const getTileColorClasses = (row: UnitPaRow) => {
    if (row.paPct >= targetPaPct) {
      return 'bg-emerald-50/80 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800/80 text-emerald-900 dark:text-emerald-200 hover:border-emerald-400 dark:hover:border-emerald-600';
    }
    if (row.paPct >= targetPaPct - 10) {
      return 'bg-amber-50/90 dark:bg-amber-950/35 border-amber-200 dark:border-amber-800/80 text-amber-950 dark:text-amber-200 hover:border-amber-400 dark:hover:border-amber-600';
    }
    return 'bg-red-50/90 dark:bg-red-950/40 border-red-200 dark:border-red-800/80 text-red-950 dark:text-red-200 hover:border-red-400 dark:hover:border-red-600';
  };

  return (
    <div className="space-y-4">
      {/* Row 1: Donut + Breakdown Status (Left) & Stacked Bar Worst PA Units (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Left: Donut Chart + Status BD Breakdown */}
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Diagram &amp; Distribusi Jam Status BD
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Porsi akumulasi jam BD ({report.windowLabel}) · Klik status untuk menyaring tabel unit
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {statusFilter !== 'ALL' && (
                <button
                  type="button"
                  onClick={onResetStatusFilter}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 rounded-md cursor-pointer whitespace-nowrap"
                >
                  <X className="w-3 h-3" aria-hidden="true" />
                  <span>Reset {statusFilter}</span>
                </button>
              )}

              <div
                className="flex items-center gap-0.5 p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-md"
                role="group"
                aria-label="Mode tampilan distribusi status BD"
              >
                <button
                  type="button"
                  onClick={() => setDistViewMode('DIAGRAM')}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    distViewMode === 'DIAGRAM'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  Diagram Donat
                </button>
                <button
                  type="button"
                  onClick={() => setDistViewMode('LIST')}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    distViewMode === 'LIST'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  Daftar Detail
                </button>
              </div>

              {distViewMode === 'LIST' && (
                <button
                  type="button"
                  onClick={() => setShowAllStatuses((prev) => !prev)}
                  className="px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer whitespace-nowrap"
                >
                  {showAllStatuses ? 'Yang Ada BD' : '12 Status'}
                </button>
              )}
            </div>
          </div>

          {distViewMode === 'DIAGRAM' ? (
            <div className="p-4 flex-1 flex flex-col justify-center">
              {activeStatuses.length === 0 ? (
                <div className="py-4 flex flex-col sm:flex-row items-center justify-center gap-6">
                  <UnitPaDonutSvg
                    activeStatuses={activeStatuses}
                    totalBdMinutes={0}
                    avgPaPct={report.avgPaPct}
                    hasStarted={report.hasStarted}
                    selectedStatus={statusFilter}
                    hoveredStatus={hoveredStatus}
                    size={180}
                    interactive={false}
                  />
                  <div className="text-center sm:text-left space-y-1 max-w-xs">
                    <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                      Tidak Ada Downtime Breakdown
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Seluruh {report.totalFleetCount} unit siap operasi pada periode ini tanpa catatan jam BD.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-[204px_1fr] gap-5 items-center">
                  <div className="flex flex-col items-center justify-center">
                    <UnitPaDonutSvg
                      activeStatuses={activeStatuses}
                      totalBdMinutes={report.totalBdUnitMinutes}
                      avgPaPct={report.avgPaPct}
                      hasStarted={report.hasStarted}
                      selectedStatus={statusFilter}
                      hoveredStatus={hoveredStatus}
                      size={192}
                      onHoverStatus={setHoveredStatus}
                      onSelectStatus={onToggleStatusFilter}
                    />
                    <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums text-center">
                      {activeStatuses.length} status aktif · {report.totalBdEventCount} kejadian BD
                    </p>
                  </div>

                  {/* Interactive Ranked Status Legend + Horizontal Bars */}
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-100 dark:border-slate-800 rounded-md overflow-hidden">
                    {activeStatuses.map((st) => {
                      const isSelected = statusFilter === st.code;
                      const isHovered = hoveredStatus === st.code;
                      const hex = getBdStatusHexColor(st.code);
                      const widthPct = Math.max(3, (st.totalMinutes / maxStatusMinutes) * 100);

                      return (
                        <button
                          key={st.code}
                          type="button"
                          onMouseEnter={() => setHoveredStatus(st.code)}
                          onMouseLeave={() => setHoveredStatus(null)}
                          onClick={() => onToggleStatusFilter(st.code)}
                          className={`w-full text-left px-3 py-2 transition-colors cursor-pointer block ${
                            isSelected
                              ? 'bg-blue-50/80 dark:bg-blue-950/40'
                              : isHovered
                              ? 'bg-slate-50 dark:bg-slate-800/50'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <div className="min-w-0 flex items-center gap-2">
                              <span
                                className="w-2.5 h-2.5 rounded-[2px] shrink-0"
                                style={{ backgroundColor: hex }}
                                aria-hidden="true"
                              />
                              <span className="font-mono font-bold text-slate-900 dark:text-slate-100 shrink-0">
                                {st.code}
                              </span>
                              <span className="text-slate-600 dark:text-slate-300 truncate">
                                {st.label}
                              </span>
                            </div>

                            <div className="flex items-baseline gap-2 font-mono tabular-nums shrink-0">
                              <span className="hidden sm:inline text-[11px] text-slate-500 dark:text-slate-400">
                                {st.unitCount}u / {st.eventCount}x
                              </span>
                              <span className="font-bold text-slate-900 dark:text-slate-100">
                                {formatDurationId(st.totalMinutes)}
                              </span>
                              <span className="w-11 text-right font-semibold text-slate-700 dark:text-slate-300">
                                {st.shareOfBdPct.toFixed(1)}%
                              </span>
                            </div>
                          </div>

                          <div className="mt-1.5 h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-sm overflow-hidden">
                            <div
                              className="h-full transition-all duration-200"
                              style={{ width: `${widthPct}%`, backgroundColor: hex }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 flex-1">
              {visibleListStatuses.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  Tidak ada kejadian breakdown pada periode ini.
                </div>
              ) : (
                visibleListStatuses.map((st) => {
                  const isSelected = statusFilter === st.code;
                  const hex = getBdStatusHexColor(st.code);
                  const widthPct =
                    st.totalMinutes > 0
                      ? Math.max(3, (st.totalMinutes / maxStatusMinutes) * 100)
                      : 0;
                  const unitPreview = st.unitBreakdowns
                    .slice(0, 4)
                    .map((u) => `${u.unitCode} (${formatDurationId(u.minutes)})`)
                    .join(' · ');
                  const extraUnitCount = Math.max(0, st.unitBreakdowns.length - 4);

                  return (
                    <button
                      key={st.code}
                      type="button"
                      onClick={() => onToggleStatusFilter(st.code)}
                      className={`w-full text-left px-4 py-2.5 transition-colors cursor-pointer block ${
                        isSelected
                          ? 'bg-blue-50/70 dark:bg-blue-950/40'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div className="min-w-0 flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-[2px] shrink-0"
                            style={{ backgroundColor: hex }}
                            aria-hidden="true"
                          />
                          <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100 w-8 shrink-0">
                            {st.code}
                          </span>
                          <span className="text-xs font-medium text-slate-700 dark:text-slate-300 truncate">
                            {st.label}
                          </span>
                        </div>

                        <div className="flex items-baseline gap-2.5 text-xs font-mono tabular-nums shrink-0">
                          <span className="text-slate-500 dark:text-slate-400">
                            {st.unitCount} unit / {st.eventCount}x
                          </span>
                          <span className="font-bold text-slate-900 dark:text-slate-100">
                            {st.totalMinutes > 0 ? formatDurationId(st.totalMinutes) : '0m'}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">
                            ({formatHoursDecimalId(st.totalMinutes)})
                          </span>
                          <span className="w-12 text-right font-semibold text-blue-700 dark:text-blue-400">
                            {st.shareOfBdPct.toFixed(1)}%
                          </span>
                        </div>
                      </div>

                      <div className="mt-1.5 h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-sm overflow-hidden">
                        <div
                          className="h-full transition-all duration-200"
                          style={{ width: `${widthPct}%`, backgroundColor: hex }}
                        />
                      </div>

                      {unitPreview && (
                        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
                          {unitPreview}
                          {extraUnitCount > 0 ? ` · +${extraUnitCount} unit lain` : ''}
                        </p>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          )}
        </section>

        {/* Right: Stacked Horizontal Bar — Top Unit Jam BD Terbesar */}
        <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Stacked Bar: Top Unit Jam BD Terbesar
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Total jam BD per unit dipecah warna per status penyebab · Klik unit untuk detail
            </p>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 flex-1">
            {report.worstUnits.length === 0 ? (
              <div className="p-6 text-center space-y-1">
                <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                  100.0% Physical Availability
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Seluruh {report.totalFleetCount} unit beroperasi tanpa downtime BD pada periode ini.
                </p>
              </div>
            ) : (
              report.worstUnits.map((unit, idx) => {
                const outerWidthPct = Math.max(
                  6,
                  (unit.bdMinutes / maxWorstBdMinutes) * 100
                );
                const sliceMinutesTotal = Math.max(
                  1,
                  unit.statusSlices.reduce((sum, s) => sum + s.minutes, 0)
                );
                const paTone =
                  unit.paPct >= targetPaPct
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : unit.paPct >= targetPaPct - 10
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-red-700 dark:text-red-400';

                return (
                  <button
                    key={unit.unitCode}
                    type="button"
                    onClick={() => onSelectUnit(unit.unitCode)}
                    className="w-full text-left px-4 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer block"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <div className="min-w-0 flex items-baseline gap-1.5">
                        <span className="font-mono text-xs text-slate-400 dark:text-slate-500 w-5 shrink-0 tabular-nums">
                          #{idx + 1}
                        </span>
                        <span className="font-mono text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                          {unit.unitCode}
                        </span>
                        {unit.currentState === 'BD' && unit.activeBdStatus && (
                          <span className="text-[11px] font-mono text-red-700 dark:text-red-400 shrink-0">
                            · Aktif {unit.activeBdStatus}
                          </span>
                        )}
                      </div>

                      <div className="flex items-baseline gap-2 font-mono tabular-nums shrink-0 text-xs">
                        <span className="text-slate-600 dark:text-slate-300 font-medium">
                          {formatDurationId(unit.bdMinutes)}
                        </span>
                        <span className={`font-bold ${paTone}`}>
                          {unit.paPct.toFixed(1)}%
                        </span>
                      </div>
                    </div>

                    {/* Stacked Status Bar */}
                    <div className="mt-1.5 h-2.5 w-full bg-slate-100 dark:bg-slate-800 rounded-sm overflow-hidden">
                      <div
                        className="h-full flex overflow-hidden rounded-sm transition-all duration-200"
                        style={{ width: `${outerWidthPct}%` }}
                      >
                        {unit.statusSlices.map((slice) => {
                          const segPct = (slice.minutes / sliceMinutesTotal) * 100;
                          return (
                            <div
                              key={slice.status}
                              title={`${slice.status} (${BD_STATUS_LABELS[slice.status]}): ${formatDurationId(
                                slice.minutes
                              )}`}
                              style={{
                                width: `${segPct}%`,
                                backgroundColor: getBdStatusHexColor(slice.status),
                              }}
                              className="h-full border-r border-white/40 dark:border-slate-900/50 last:border-r-0"
                            />
                          );
                        })}
                      </div>
                    </div>

                    <p className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                      {unit.statusSlices
                        .map((s) => `${s.status} ${formatDurationId(s.minutes)}`)
                        .join(' · ')}
                    </p>
                  </button>
                );
              })
            )}
          </div>

          {worstUnitsLegendStatuses.length > 0 && (
            <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
              {worstUnitsLegendStatuses.map((st) => (
                <span key={st.code} className="inline-flex items-center gap-1.5">
                  <span
                    className="w-2 h-2 rounded-[2px] shrink-0"
                    style={{ backgroundColor: getBdStatusHexColor(st.code) }}
                    aria-hidden="true"
                  />
                  <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                    {st.code}
                  </span>
                  <span className="truncate max-w-[120px]">{st.label}</span>
                </span>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Row 2: Peta Kesehatan Semua Unit (Compact Heatmap Grid 75 Unit) */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Peta Kesehatan PA Seluruh Unit ({report.totalFleetCount} Unit)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Semua unit dalam satu layar (PMSC &amp; PMVV) · Klik kotak unit untuk lihat rincian BD
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-[2px] bg-emerald-500/80 border border-emerald-600"
                  aria-hidden="true"
                />
                <span>PA ≥ {targetPaPct}%</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-[2px] bg-amber-400/90 border border-amber-500"
                  aria-hidden="true"
                />
                <span>
                  {Math.max(0, targetPaPct - 10)}–{(targetPaPct - 0.1).toFixed(1)}%
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-[2px] bg-red-500/85 border border-red-600"
                  aria-hidden="true"
                />
                <span>&lt; {Math.max(0, targetPaPct - 10)}%</span>
              </span>
            </div>

            <button
              type="button"
              onClick={() => setShowHeatmap((prev) => !prev)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer whitespace-nowrap"
            >
              {showHeatmap ? (
                <>
                  <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Lipat Peta</span>
                </>
              ) : (
                <>
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Buka Peta</span>
                </>
              )}
            </button>
          </div>
        </div>

        {showHeatmap && (
          <div className="p-4 space-y-4">
            {groupedHeatmap.map((grp) => (
              <div key={grp.fleetGroup} className="space-y-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                  <div className="flex items-baseline gap-2">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      Armada {grp.fleetGroup}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                      {grp.units.length} unit
                    </span>
                  </div>
                  <div className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    Rata-rata PA:{' '}
                    <strong className="text-slate-900 dark:text-slate-100">
                      {report.hasStarted ? `${grp.grpAvgPa.toFixed(1)}%` : '—'}
                    </strong>
                    {grp.currentlyBd > 0 && (
                      <span className="ml-2 text-red-700 dark:text-red-400">
                        · {grp.currentlyBd} sedang BD
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-8 lg:grid-cols-10 xl:grid-cols-12 gap-1.5">
                  {grp.units.map((unit) => {
                    const matchesGroup =
                      groupFilter === 'ALL' || unit.fleetGroup === groupFilter;
                    const matchesStatus =
                      statusFilter === 'ALL' ||
                      unit.statusSlices.some((s) => s.status === statusFilter);
                    const isHighlighted = matchesGroup && matchesStatus;

                    return (
                      <button
                        key={unit.unitCode}
                        type="button"
                        onClick={() => onSelectUnit(unit.unitCode)}
                        title={`${unit.unitCode} · PA ${unit.paPct.toFixed(1)}% · BD ${
                          unit.bdMinutes > 0 ? formatDurationId(unit.bdMinutes) : '0m'
                        }`}
                        className={`min-h-[46px] px-2 py-1.5 border rounded text-left transition-all cursor-pointer flex flex-col justify-between ${getTileColorClasses(
                          unit
                        )} ${
                          !isHighlighted
                            ? 'opacity-25'
                            : statusFilter !== 'ALL'
                            ? 'ring-1 ring-blue-600/60 dark:ring-blue-400/60'
                            : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono text-[10px] font-bold truncate">
                            {unit.unitCode}
                          </span>
                          {unit.currentState === 'BD' && unit.activeBdStatus && (
                            <span className="font-mono text-[9px] font-bold text-red-700 dark:text-red-300 shrink-0">
                              {unit.activeBdStatus}
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-xs font-bold tabular-nums leading-none mt-1">
                          {unit.paPct.toFixed(1)}%
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
