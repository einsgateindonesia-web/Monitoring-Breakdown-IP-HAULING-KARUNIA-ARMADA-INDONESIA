import { useMemo, useState } from 'react';
import { Clock, RotateCcw, Search, X } from 'lucide-react';
import { formatBdStatus } from '../data/initialUnits';
import { FleetGroup } from '../types/fleet';
import { formatDurationId, formatReadableDateId } from '../utils/fleetUtils';
import {
  DailyPaMatrixCell,
  DailyPaMatrixDayColumn,
  DailyPaMatrixReport,
  DailyPaMatrixRow,
  formatHoursDecimalId,
} from '../utils/unitPaUtils';

export type MatrixSortMode =
  | 'ORDER_INDEX'
  | 'AVG_PA_ASC'
  | 'AVG_PA_DESC'
  | 'BD_DESC'
  | 'UNIT_ASC';

export type MatrixConditionFilter =
  | 'ALL'
  | 'HAS_BD'
  | 'PERFECT_100'
  | 'CURRENTLY_BD';

interface UnitPaMatrixViewProps {
  matrix: DailyPaMatrixReport;
  filteredRows: DailyPaMatrixRow[];
  targetPaPct: number;
  search: string;
  onSearchChange: (val: string) => void;
  groupFilter: 'ALL' | FleetGroup;
  onGroupFilterChange: (grp: 'ALL' | FleetGroup) => void;
  conditionFilter: MatrixConditionFilter;
  onConditionFilterChange: (cond: MatrixConditionFilter) => void;
  sortMode: MatrixSortMode;
  onSortModeChange: (mode: MatrixSortMode) => void;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
  onSelectUnitPeriod: (unitCode: string) => void;
}

interface SelectedCellModalState {
  row: DailyPaMatrixRow;
  day: DailyPaMatrixDayColumn;
  cell: DailyPaMatrixCell;
}

function formatMsTimeId(ms: number): string {
  const dt = new Date(ms);
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const hh = String(dt.getHours()).padStart(2, '0');
  const min = String(dt.getMinutes()).padStart(2, '0');
  return `${dd}/${mm} ${hh}:${min}`;
}

function formatCellPaValue(cell: DailyPaMatrixCell): string {
  if (!cell.hasStarted || cell.paPct === null) return '-';
  if (cell.bdMinutes === 0) return '100%';
  return `${cell.paPct.toFixed(1)}%`;
}

function formatSummaryPaValue(paPct: number | null, bdMinutes: number): string {
  if (paPct === null) return '-';
  if (bdMinutes === 0) return '100%';
  return `${paPct.toFixed(1)}%`;
}

function getCellToneClasses(
  paPct: number | null,
  bdMinutes: number,
  targetPaPct: number
): string {
  if (paPct === null) {
    return 'bg-slate-50/40 dark:bg-slate-900/40 text-slate-300 dark:text-slate-600';
  }
  if (bdMinutes === 0) {
    return 'bg-emerald-50/60 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-400';
  }
  if (paPct >= targetPaPct) {
    return 'bg-emerald-100/70 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 font-semibold';
  }
  if (paPct >= targetPaPct - 10) {
    return 'bg-amber-50 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300 font-semibold';
  }
  return 'bg-red-50 dark:bg-red-950/45 text-red-700 dark:text-red-300 font-bold';
}

function getTextPaColor(paPct: number | null, targetPaPct: number): string {
  if (paPct === null) return 'text-slate-400 dark:text-slate-500';
  if (paPct >= targetPaPct) return 'text-emerald-700 dark:text-emerald-400';
  if (paPct >= targetPaPct - 10) return 'text-amber-700 dark:text-amber-400';
  return 'text-red-700 dark:text-red-400';
}

export function UnitPaMatrixView({
  matrix,
  filteredRows,
  targetPaPct,
  search,
  onSearchChange,
  groupFilter,
  onGroupFilterChange,
  conditionFilter,
  onConditionFilterChange,
  sortMode,
  onSortModeChange,
  hasActiveFilters,
  onResetFilters,
  onSelectUnitPeriod,
}: UnitPaMatrixViewProps) {
  const [selectedCell, setSelectedCell] = useState<SelectedCellModalState | null>(null);

  // Compute dynamic footer fleet average across the filtered rows
  const filteredFleetSummary = useMemo(() => {
    const perDay = matrix.days.map((day, dayIdx) => {
      if (!day.hasStarted) {
        return { paPct: null as number | null, bdMinutes: 0, bdUnits: 0 };
      }
      let p = 0;
      let r = 0;
      let bd = 0;
      let bdUnits = 0;
      for (const row of filteredRows) {
        const cell = row.cells[dayIdx];
        if (cell && cell.hasStarted) {
          p += cell.periodMinutes;
          r += cell.readyMinutes;
          bd += cell.bdMinutes;
          if (cell.bdMinutes > 0) bdUnits += 1;
        }
      }
      return {
        paPct: p > 0 ? (r / p) * 100 : null,
        bdMinutes: bd,
        bdUnits,
      };
    });

    const totalPeriod = filteredRows.reduce((acc, r) => acc + r.totalPeriodMinutes, 0);
    const totalReady = filteredRows.reduce((acc, r) => acc + r.totalReadyMinutes, 0);
    const totalBd = filteredRows.reduce((acc, r) => acc + r.totalBdMinutes, 0);
    const overallPa = totalPeriod > 0 ? (totalReady / totalPeriod) * 100 : null;

    return { perDay, overallPa, totalBd };
  }, [filteredRows, matrix.days]);

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
      {/* Header & Filter Bar */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Matriks PA Daily — Unit × Tanggal ({filteredRows.length} / {matrix.rows.length} Unit ·{' '}
              {matrix.days.length} Hari)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Unit menurun ke bawah, tanggal operasional (06:00 – 06:00) ke samping kanan · Klik sel tanggal untuk detail BD unit
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Search Unit */}
            <div className="relative flex-1 sm:flex-initial min-w-[165px]">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Cari kode unit..."
                className="w-full min-h-[38px] md:min-h-[32px] pl-8 pr-3 py-1 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            {/* Group Filter */}
            <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md">
              {(['ALL', 'PMSC', 'PMVV'] as const).map((grp) => (
                <button
                  key={grp}
                  type="button"
                  onClick={() => onGroupFilterChange(grp)}
                  className={`min-h-[34px] md:min-h-[28px] px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                    groupFilter === grp
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {grp === 'ALL' ? 'Semua' : grp}
                </button>
              ))}
            </div>

            {/* Condition Filter */}
            <select
              value={conditionFilter}
              onChange={(e) =>
                onConditionFilterChange(e.target.value as MatrixConditionFilter)
              }
              aria-label="Filter kondisi unit"
              className="min-h-[38px] md:min-h-[32px] px-2.5 py-1 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              <option value="ALL">Semua Kondisi</option>
              <option value="HAS_BD">Pernah BD di Rentang Ini</option>
              <option value="PERFECT_100">100% Tanpa BD</option>
              <option value="CURRENTLY_BD">Sedang BD Sekarang</option>
            </select>

            {/* Sort Selector */}
            <select
              value={sortMode}
              onChange={(e) => onSortModeChange(e.target.value as MatrixSortMode)}
              aria-label="Urutkan baris unit"
              className="min-h-[38px] md:min-h-[32px] px-2.5 py-1 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              <option value="ORDER_INDEX">Urut: Master Populasi (PMSC → PMVV)</option>
              <option value="AVG_PA_ASC">Urut: Avg PA Terendah</option>
              <option value="AVG_PA_DESC">Urut: Avg PA Tertinggi</option>
              <option value="BD_DESC">Urut: Total Jam BD Terlama</option>
              <option value="UNIT_ASC">Urut: Kode Unit A–Z</option>
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={onResetFilters}
                className="inline-flex items-center gap-1 min-h-[38px] md:min-h-[32px] px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-md cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {/* Compact Color Legend */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-xs bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700" />
              <span>Memenuhi Target (≥ {targetPaPct}%)</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-xs bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700" />
              <span>Mendekati ({Math.max(0, targetPaPct - 10)}% – {(targetPaPct - 0.1).toFixed(1)}%)</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-xs bg-red-100 dark:bg-red-950/60 border border-red-300 dark:border-red-700" />
              <span>Di Bawah Target (&lt; {Math.max(0, targetPaPct - 10)}%)</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-xs bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700" />
              <span>Belum Lewat (-)</span>
            </span>
          </div>

          {matrix.wasTruncated && (
            <span className="text-amber-700 dark:text-amber-400 font-medium">
              Rentang custom dibatasi maksimal 62 hari agar matriks tetap ringan.
            </span>
          )}
        </div>
      </div>

      {/* Matrix Table */}
      {filteredRows.length === 0 ? (
        <div className="p-8 text-center space-y-2">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            Tidak ada unit yang sesuai dengan filter.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="px-3 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 rounded-md cursor-pointer"
            >
              Reset Filter
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto max-h-[72vh] ops-scroll relative">
          <table className="border-collapse text-xs w-max min-w-full">
            <thead className="sticky top-0 z-30 bg-slate-100 dark:bg-slate-800">
              <tr className="border-b border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                {/* Sticky No Column */}
                <th className="sticky left-0 z-40 bg-slate-100 dark:bg-slate-800 py-2 px-2 w-10 min-w-[40px] text-center font-semibold border-r border-slate-200 dark:border-slate-700">
                  No
                </th>
                {/* Sticky Unit Code Column */}
                <th className="sticky left-[40px] z-40 bg-slate-100 dark:bg-slate-800 py-2 px-3 min-w-[128px] text-left font-semibold border-r-2 border-slate-300 dark:border-slate-600 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]">
                  Kode Unit
                </th>

                {/* Date Columns expanding horizontally */}
                {matrix.days.map((day) => (
                  <th
                    key={day.dateStr}
                    title={`${day.readableDate} (06:00 – 06:00)`}
                    className={`py-1.5 px-1.5 min-w-[58px] text-center font-mono tabular-nums border-r border-slate-200 dark:border-slate-700/80 ${
                      day.isOngoing
                        ? 'bg-blue-100/90 dark:bg-blue-950/80 text-blue-900 dark:text-blue-200'
                        : day.isFuture
                        ? 'text-slate-400 dark:text-slate-500'
                        : ''
                    }`}
                  >
                    <div className="text-[11px] font-bold leading-tight">
                      {day.dayNumberLabel}
                    </div>
                    <div className="text-[10px] font-normal opacity-80 leading-tight">
                      {day.isOngoing ? 'Hari Ini' : day.shortDateLabel}
                    </div>
                  </th>
                ))}

                {/* Sticky Right Summary Column */}
                <th className="md:sticky md:right-0 md:z-40 bg-slate-100 dark:bg-slate-800 py-2 px-3 min-w-[82px] text-right font-semibold border-l-2 border-slate-300 dark:border-slate-600 shadow-[-2px_0_4px_-2px_rgba(0,0,0,0.08)]">
                  <div>Avg PA</div>
                  <div className="text-[10px] font-normal text-slate-500 dark:text-slate-400">
                    Unit
                  </div>
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredRows.map((row, idx) => {
                const avgColor = getTextPaColor(row.avgPaPct, targetPaPct);
                return (
                  <tr
                    key={row.unitCode}
                    className="group hover:bg-slate-50/90 dark:hover:bg-slate-800/40"
                  >
                    {/* Sticky No */}
                    <td className="sticky left-0 z-20 bg-white dark:bg-slate-900 group-hover:bg-slate-50 dark:group-hover:bg-slate-800 py-1.5 px-2 text-center font-mono tabular-nums text-[11px] text-slate-400 dark:text-slate-500 border-r border-slate-200 dark:border-slate-800">
                      {idx + 1}
                    </td>

                    {/* Sticky Unit Code */}
                    <td className="sticky left-[40px] z-20 bg-white dark:bg-slate-900 group-hover:bg-slate-50 dark:group-hover:bg-slate-800 py-1.5 px-2.5 border-r-2 border-slate-300 dark:border-slate-700 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)]">
                      <button
                        type="button"
                        onClick={() => onSelectUnitPeriod(row.unitCode)}
                        className="w-full text-left flex items-center justify-between gap-1.5 cursor-pointer hover:text-blue-700 dark:hover:text-blue-400"
                        title={`Klik untuk rincian periode ${row.unitCode}`}
                      >
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {row.unitCode}
                        </span>
                        <span className="inline-flex items-center gap-1 shrink-0">
                          {row.currentState === 'BD' && (
                            <span
                              className="w-1.5 h-1.5 rounded-full bg-red-600 dark:bg-red-400"
                              title={`Sedang BD (${row.activeBdStatus ?? ''})`}
                            />
                          )}
                          <span className="text-[10px] font-medium text-slate-400 dark:text-slate-500">
                            {row.fleetGroup}
                          </span>
                        </span>
                      </button>
                    </td>

                    {/* Daily PA Cells */}
                    {row.cells.map((cell, dayIdx) => {
                      const day = matrix.days[dayIdx];
                      const tone = getCellToneClasses(
                        cell.paPct,
                        cell.bdMinutes,
                        targetPaPct
                      );
                      const valText = formatCellPaValue(cell);

                      return (
                        <td
                          key={cell.dateStr}
                          className={`p-0 text-center font-mono tabular-nums border-r border-slate-200/80 dark:border-slate-800 ${tone}`}
                        >
                          {cell.hasStarted ? (
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedCell({ row, day, cell })
                              }
                              title={`${row.unitCode} · ${day.readableDate}: PA ${valText}${
                                cell.bdMinutes > 0
                                  ? ` (BD ${formatDurationId(cell.bdMinutes)})`
                                  : ''
                              }`}
                              className="w-full h-full py-1.5 px-1 text-[11px] hover:ring-1 hover:ring-inset hover:ring-slate-500/60 dark:hover:ring-slate-300/60 cursor-pointer block"
                            >
                              {valText}
                            </button>
                          ) : (
                            <span className="block py-1.5 px-1 text-[11px] select-none">
                              -
                            </span>
                          )}
                        </td>
                      );
                    })}

                    {/* Sticky Right Average Column */}
                    <td className="md:sticky md:right-0 md:z-20 bg-white dark:bg-slate-900 group-hover:bg-slate-50 dark:group-hover:bg-slate-800 py-1.5 px-3 text-right font-mono tabular-nums border-l-2 border-slate-300 dark:border-slate-700 shadow-[-2px_0_4px_-2px_rgba(0,0,0,0.06)]">
                      <span className={`font-bold ${avgColor}`}>
                        {formatSummaryPaValue(row.avgPaPct, row.totalBdMinutes)}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>

            {/* Sticky Bottom Fleet Summary Row */}
            <tfoot className="sticky bottom-0 z-30 bg-slate-100 dark:bg-slate-800 border-t-2 border-slate-300 dark:border-slate-600">
              <tr className="font-mono tabular-nums text-xs">
                <td className="sticky left-0 z-40 bg-slate-100 dark:bg-slate-800 py-2 px-2 border-r border-slate-200 dark:border-slate-700" />
                <td className="sticky left-[40px] z-40 bg-slate-100 dark:bg-slate-800 py-2 px-2.5 text-left font-sans font-bold text-slate-900 dark:text-slate-100 border-r-2 border-slate-300 dark:border-slate-600 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)] whitespace-nowrap">
                  PA Fleet ({filteredRows.length})
                </td>

                {filteredFleetSummary.perDay.map((daySum, idx) => {
                  const day = matrix.days[idx];
                  const color = getTextPaColor(daySum.paPct, targetPaPct);
                  return (
                    <td
                      key={day.dateStr}
                      title={
                        daySum.paPct !== null
                          ? `${day.readableDate}: PA Fleet ${daySum.paPct.toFixed(
                              1
                            )}% (${daySum.bdUnits} unit BD · Total ${formatDurationId(
                              daySum.bdMinutes
                            )})`
                          : 'Belum dimulai'
                      }
                      className={`py-2 px-1 text-center font-bold text-[11px] border-r border-slate-200 dark:border-slate-700 ${color}`}
                    >
                      {formatSummaryPaValue(daySum.paPct, daySum.bdMinutes)}
                    </td>
                  );
                })}

                <td className="md:sticky md:right-0 md:z-40 bg-slate-100 dark:bg-slate-800 py-2 px-3 text-right font-bold border-l-2 border-slate-300 dark:border-slate-600 shadow-[-2px_0_4px_-2px_rgba(0,0,0,0.08)]">
                  <span
                    className={getTextPaColor(
                      filteredFleetSummary.overallPa,
                      targetPaPct
                    )}
                  >
                    {formatSummaryPaValue(
                      filteredFleetSummary.overallPa,
                      filteredFleetSummary.totalBd
                    )}
                  </span>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {/* Daily Cell Detail Modal */}
      {selectedCell && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Detail PA Harian ${selectedCell.row.unitCode}`}
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg max-w-xl w-full max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 font-mono">
                  {selectedCell.row.unitCode} · PA{' '}
                  {formatCellPaValue(selectedCell.cell)}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {selectedCell.day.readableDate} (06:00 – 06:00) · Ready{' '}
                  {formatHoursDecimalId(selectedCell.cell.readyMinutes)} · BD{' '}
                  {selectedCell.cell.bdMinutes > 0
                    ? `${formatDurationId(
                        selectedCell.cell.bdMinutes
                      )} (${formatHoursDecimalId(selectedCell.cell.bdMinutes)})`
                    : '0m'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCell(null)}
                aria-label="Tutup detail harian"
                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto ops-scroll space-y-3">
              {selectedCell.cell.events.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-md">
                  Tidak ada catatan breakdown pada tanggal operasional ini (100% PA).
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md">
                  {selectedCell.cell.events.map((ev) => (
                    <div key={ev.id} className="p-3 space-y-1 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          {formatBdStatus(ev.status)}
                        </div>
                        <div className="font-mono font-bold tabular-nums text-red-700 dark:text-red-400 flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            {formatDurationId(ev.overlapMinutes)} di hari ini (
                            {formatHoursDecimalId(ev.overlapMinutes)})
                          </span>
                        </div>
                      </div>
                      <div className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        BD: {formatReadableDateId(ev.tanggalBd)} {ev.jamBd} →{' '}
                        {ev.isActiveBd
                          ? 'Masih BD Aktif'
                          : `RFU: ${formatReadableDateId(ev.tanggalRfu ?? '')} ${
                              ev.jamRfu ?? ''
                            }`}
                      </div>
                      <div className="text-slate-500 dark:text-slate-400 font-mono text-[11px] tabular-nums">
                        Irisan di tanggal ini: {formatMsTimeId(ev.overlapStartMs)} –{' '}
                        {formatMsTimeId(ev.overlapEndMs)}
                      </div>
                      {(ev.lokasi || ev.picMekanik || ev.komponen || ev.keterangan) && (
                        <div className="pt-1 text-slate-700 dark:text-slate-300 space-y-0.5">
                          {(ev.lokasi || ev.picMekanik) && (
                            <p>
                              {ev.lokasi ? `Lokasi: ${ev.lokasi}` : ''}
                              {ev.lokasi && ev.picMekanik ? ' · ' : ''}
                              {ev.picMekanik ? `PIC: ${ev.picMekanik}` : ''}
                            </p>
                          )}
                          {ev.komponen && <p>Komponen: {ev.komponen}</p>}
                          {ev.keterangan && (
                            <p className="text-slate-600 dark:text-slate-400">
                              Keterangan: {ev.keterangan}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-1 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const code = selectedCell.row.unitCode;
                    setSelectedCell(null);
                    onSelectUnitPeriod(code);
                  }}
                  className="px-3 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-950 border border-blue-200 dark:border-blue-800 rounded-md cursor-pointer"
                >
                  Lihat Ringkasan Periode {selectedCell.row.unitCode}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
