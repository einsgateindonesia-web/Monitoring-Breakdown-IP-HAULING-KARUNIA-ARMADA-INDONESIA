import { forwardRef, useMemo } from 'react';
import { formatBdStatus } from '../data/initialUnits';
import {
  formatDurationId,
  formatReadableDateId,
  getCurrentDateYYYYMMDD,
  getCurrentTimeHHMM,
} from '../utils/fleetUtils';
import {
  computePaBracketDistribution,
  DailyPaMatrixCell,
  DailyPaMatrixReport,
  DailyPaMatrixRow,
  formatHoursDecimalId,
  getPaBracketLabel,
  PaBracketKey,
} from '../utils/unitPaUtils';

interface UnitPaMatrixPrintSheetProps {
  matrix: DailyPaMatrixReport;
  preBracketRows?: DailyPaMatrixRow[];
  filteredRows: DailyPaMatrixRow[];
  paBracketFilter?: PaBracketKey;
  targetPaPct: number;
  activeFilterSummaryText: string;
}

function formatMatrixPrintCell(cell: DailyPaMatrixCell, compact: boolean): string {
  if (!cell.hasStarted || cell.paPct === null) return '-';
  if (cell.bdMinutes === 0) return compact ? '100' : '100%';
  return compact ? cell.paPct.toFixed(1) : `${cell.paPct.toFixed(1)}%`;
}

function formatMatrixSummaryPa(paPct: number | null, bdMinutes: number, compact: boolean): string {
  if (paPct === null) return '-';
  if (bdMinutes === 0) return compact ? '100' : '100%';
  return compact ? paPct.toFixed(1) : `${paPct.toFixed(1)}%`;
}

function getPrintCellClasses(
  paPct: number | null,
  bdMinutes: number,
  targetPaPct: number
): string {
  if (paPct === null) {
    return 'bg-slate-50 text-slate-300';
  }
  if (bdMinutes === 0) {
    return 'bg-emerald-50/70 text-emerald-800';
  }
  if (paPct >= targetPaPct) {
    return 'bg-emerald-100/80 text-emerald-900 font-semibold';
  }
  if (paPct >= targetPaPct - 10) {
    return 'bg-amber-50 text-amber-900 font-semibold';
  }
  return 'bg-red-50 text-red-800 font-bold';
}

export const UnitPaMatrixPrintSheet = forwardRef<HTMLDivElement, UnitPaMatrixPrintSheetProps>(
  function UnitPaMatrixPrintSheet(
    {
      matrix,
      preBracketRows,
      filteredRows,
      paBracketFilter = 'ALL',
      targetPaPct,
      activeFilterSummaryText,
    },
    ref
  ) {
    const todayStr = getCurrentDateYYYYMMDD();
    const nowTimeStr = getCurrentTimeHHMM();
    const readablePrintDate = formatReadableDateId(todayStr);

    const dayCount = matrix.days.length;
    // Use compact numeric format (e.g. "95.2" instead of "95.2%") when printing > 16 days
    const compactValues = dayCount > 16;

    const bracketDistribution = useMemo(
      () => computePaBracketDistribution(preBracketRows ?? filteredRows),
      [preBracketRows, filteredRows]
    );

    const visiblePrintBrackets = useMemo(
      () =>
        bracketDistribution.filter(
          (b) =>
            b.unitCount > 0 ||
            b.key === paBracketFilter ||
            ['90_100', '80_90', '70_80', '60_70', '50_60'].includes(b.key)
        ),
      [bracketDistribution, paBracketFilter]
    );

    const bdJustificationRows = useMemo(
      () =>
        [...filteredRows]
          .filter((r) => r.periodEvents.length > 0)
          .sort((a, b) => {
            const av = a.avgPaPct ?? 101;
            const bv = b.avgPaPct ?? 101;
            if (av !== bv) return av - bv;
            return b.totalBdMinutes - a.totalBdMinutes;
          }),
      [filteredRows]
    );

    const filteredSummary = useMemo(() => {
      const perDay = matrix.days.map((day, dayIdx) => {
        if (!day.hasStarted) {
          return { paPct: null as number | null, bdMinutes: 0 };
        }
        let p = 0;
        let r = 0;
        let bd = 0;
        for (const row of filteredRows) {
          const cell = row.cells[dayIdx];
          if (cell && cell.hasStarted) {
            p += cell.periodMinutes;
            r += cell.readyMinutes;
            bd += cell.bdMinutes;
          }
        }
        return {
          paPct: p > 0 ? (r / p) * 100 : null,
          bdMinutes: bd,
        };
      });

      const totalPeriod = filteredRows.reduce((acc, r) => acc + r.totalPeriodMinutes, 0);
      const totalReady = filteredRows.reduce((acc, r) => acc + r.totalReadyMinutes, 0);
      const totalBd = filteredRows.reduce((acc, r) => acc + r.totalBdMinutes, 0);
      const totalEvents = filteredRows.reduce((acc, r) => acc + r.totalBdEvents, 0);
      const overallPa = totalPeriod > 0 ? (totalReady / totalPeriod) * 100 : null;

      return { perDay, totalPeriod, totalReady, totalBd, totalEvents, overallPa };
    }, [filteredRows, matrix.days]);

    const cellFontClass =
      dayCount > 24
        ? 'text-[7.5px] px-[1.5px] py-[2.5px]'
        : dayCount > 14
        ? 'text-[8.5px] px-[2px] py-[3px]'
        : 'text-[10px] px-1.5 py-1';

    const headerFontClass =
      dayCount > 24
        ? 'text-[7.5px] px-[1.5px] py-1'
        : dayCount > 14
        ? 'text-[8.5px] px-[2px] py-1'
        : 'text-[10px] px-1.5 py-1.5';

    return (
      <div
        ref={ref}
        className="print-landscape-sheet space-y-3 bg-white text-slate-900"
      >
        {/* Letterhead */}
        <header
          data-png-letterhead
          className="border-b-2 border-slate-900 pb-2.5 flex items-start justify-between gap-4 print-avoid-break"
        >
          <div className="min-w-0">
            <p className="text-[9.5px] font-bold uppercase tracking-wider text-blue-800">
              PT KARUNIA ARMADA INDONESIA · IP HAULING
            </p>
            <h2 className="text-sm font-bold text-slate-900 mt-0.5">
              MATRIKS PHYSICAL AVAILABILITY (PA) DAILY — UNIT × TANGGAL
            </h2>
            <p className="text-[10.5px] text-slate-700 mt-0.5 tabular-nums">
              Periode: <strong>{matrix.rangeLabel}</strong> · Jam Operasional: 06:00 – 06:00 (24 Jam)
              {compactValues ? ' · Angka sel dalam persen (%)' : ''}
              {activeFilterSummaryText ? ` · Filter: ${activeFilterSummaryText}` : ''}
            </p>
          </div>

          <div
            data-png-letterhead-meta
            className="text-right font-mono text-[10.5px] tabular-nums shrink-0 space-y-0.5"
          >
            <div>
              <span className="font-sans text-slate-500">Cetak: </span>
              <span className="font-semibold text-slate-900">
                {readablePrintDate} {nowTimeStr}
              </span>
            </div>
            <div className="font-bold text-slate-900">
              PA Fleet:{' '}
              {filteredSummary.overallPa !== null
                ? `${filteredSummary.overallPa.toFixed(1)}%`
                : '—'}{' '}
              (Target {targetPaPct}%)
            </div>
            <div className="text-slate-600">
              {filteredRows.length} unit · {matrix.days.length} hari
            </div>
          </div>
        </header>

        {/* Compact Summary + PA Bracket Distribution + Color Legend */}
        <section data-png-section className="space-y-1.5 print-avoid-break">
          <div className="grid grid-cols-4 gap-2 text-[10.5px]">
            <div className="border border-slate-300 rounded px-2.5 py-1.5 bg-slate-50/70">
              <div className="text-[9.5px] font-semibold uppercase text-slate-500">
                Rata-rata PA Fleet
              </div>
              <div
                className={`font-mono font-bold text-sm tabular-nums ${
                  (filteredSummary.overallPa ?? 100) >= targetPaPct
                    ? 'text-emerald-700'
                    : (filteredSummary.overallPa ?? 100) >= targetPaPct - 10
                    ? 'text-amber-700'
                    : 'text-red-700'
                }`}
              >
                {filteredSummary.overallPa !== null
                  ? `${filteredSummary.overallPa.toFixed(1)}%`
                  : '—'}
              </div>
            </div>

            <div className="border border-slate-300 rounded px-2.5 py-1.5 bg-slate-50/70">
              <div className="text-[9.5px] font-semibold uppercase text-slate-500">
                Populasi Matriks
              </div>
              <div className="font-mono font-bold text-sm text-slate-900 tabular-nums">
                {filteredRows.length} Unit
              </div>
            </div>

            <div className="border border-slate-300 rounded px-2.5 py-1.5 bg-slate-50/70">
              <div className="text-[9.5px] font-semibold uppercase text-slate-500">
                Total Jam Ready
              </div>
              <div className="font-mono font-bold text-sm text-slate-900 tabular-nums">
                {formatHoursDecimalId(filteredSummary.totalReady)}
              </div>
            </div>

            <div className="border border-slate-300 rounded px-2.5 py-1.5 bg-slate-50/70">
              <div className="text-[9.5px] font-semibold uppercase text-slate-500">
                Total Jam BD ({filteredSummary.totalEvents}x)
              </div>
              <div className="font-mono font-bold text-sm text-red-700 tabular-nums">
                {filteredSummary.totalBd > 0
                  ? `${formatDurationId(filteredSummary.totalBd)} (${formatHoursDecimalId(
                      filteredSummary.totalBd
                    )})`
                  : '0m'}
              </div>
            </div>
          </div>

          {/* PA Bracket Distribution Row */}
          <div className="border border-slate-300 rounded px-2.5 py-1.5 bg-slate-50/60">
            <div className="text-[9px] font-bold uppercase tracking-wide text-slate-600 mb-1">
              Distribusi Jumlah Unit per Rentang Persentase PA
              {paBracketFilter !== 'ALL' ? ` (Filter Aktif: ${getPaBracketLabel(paBracketFilter)})` : ''}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[9.5px] font-mono tabular-nums">
              {visiblePrintBrackets.map((b) => {
                const isSelected = paBracketFilter === b.key;
                return (
                  <span
                    key={b.key}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border ${
                      isSelected
                        ? 'border-blue-700 bg-blue-100 text-blue-950 font-bold'
                        : b.unitCount > 0
                        ? 'border-slate-300 bg-white text-slate-900'
                        : 'border-slate-200 bg-slate-50 text-slate-400'
                    }`}
                  >
                    <span>{b.shortLabel}:</span>
                    <strong>{b.unitCount} unit</strong>
                  </span>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[9.5px] text-slate-600 pt-0.5">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 border border-emerald-400 bg-emerald-100 inline-block" />
              <span>≥ {targetPaPct}% (Memenuhi Target)</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 border border-amber-400 bg-amber-100 inline-block" />
              <span>
                {Math.max(0, targetPaPct - 10)}% – {(targetPaPct - 0.1).toFixed(1)}% (Mendekati)
              </span>
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 border border-red-400 bg-red-100 inline-block" />
              <span>&lt; {Math.max(0, targetPaPct - 10)}% (Di Bawah Target)</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 border border-slate-300 bg-slate-50 inline-block" />
              <span>- (Tanggal Belum Lewat)</span>
            </span>
          </div>
        </section>

        {/* Matrix Table */}
        <section data-png-section className="space-y-1.5">
          <h3
            data-png-section-header
            className="text-[11px] font-bold uppercase tracking-wide text-slate-800 border-b border-slate-200 pb-0.5"
          >
            Tabel Matriks PA Harian ({filteredRows.length} Unit × {matrix.days.length} Hari)
          </h3>

          <div data-png-table-wrap className="w-full">
            <table className="w-full border-collapse border border-slate-300 table-fixed">
              <thead>
                <tr className="bg-slate-100 text-slate-800 border-b border-slate-300">
                  <th className="border border-slate-300 w-[24px] py-1 px-0.5 text-center font-mono text-[8.5px] font-bold">
                    No
                  </th>
                  <th className="border border-slate-300 w-[72px] py-1 px-1.5 text-left text-[8.5px] font-bold">
                    Unit
                  </th>
                  {matrix.days.map((day) => (
                    <th
                      key={day.dateStr}
                      className={`border border-slate-300 text-center font-mono tabular-nums font-bold ${headerFontClass} ${
                        day.isOngoing
                          ? 'bg-blue-100 text-blue-900'
                          : day.isFuture
                          ? 'text-slate-400'
                          : ''
                      }`}
                    >
                      <div className="leading-none">{day.dayNumberLabel}</div>
                      {dayCount <= 14 && (
                        <div className="text-[7.5px] font-normal opacity-80 leading-tight mt-0.5">
                          {day.shortDateLabel}
                        </div>
                      )}
                    </th>
                  ))}
                  <th className="border border-slate-300 w-[44px] py-1 px-1 text-right font-mono text-[8.5px] font-bold bg-slate-200/70">
                    Avg
                  </th>
                </tr>
              </thead>

              <tbody>
                {filteredRows.map((row, idx) => {
                  const avgTone =
                    row.avgPaPct === null
                      ? 'text-slate-400'
                      : row.avgPaPct >= targetPaPct
                      ? 'text-emerald-800'
                      : row.avgPaPct >= targetPaPct - 10
                      ? 'text-amber-800'
                      : 'text-red-800';
                  return (
                    <tr key={row.unitCode}>
                      <td className="border border-slate-200 py-[2.5px] px-0.5 text-center font-mono tabular-nums text-[8px] text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="border border-slate-200 py-[2.5px] px-1.5 font-mono text-[8.5px] font-bold text-slate-900 truncate whitespace-nowrap">
                        {row.unitCode}
                      </td>
                      {row.cells.map((cell) => (
                        <td
                          key={cell.dateStr}
                          className={`border border-slate-200 text-center font-mono tabular-nums tracking-tighter ${cellFontClass} ${getPrintCellClasses(
                            cell.paPct,
                            cell.bdMinutes,
                            targetPaPct
                          )}`}
                        >
                          {formatMatrixPrintCell(cell, compactValues)}
                        </td>
                      ))}
                      <td
                        className={`border border-slate-300 py-[2.5px] px-1 text-right font-mono tabular-nums text-[8.5px] font-bold bg-slate-50 ${avgTone}`}
                      >
                        {formatMatrixSummaryPa(
                          row.avgPaPct,
                          row.totalBdMinutes,
                          compactValues
                        )}
                      </td>
                    </tr>
                  );
                })}

                {/* PA Fleet Summary Row inside tbody so it lands cleanly at the end of the table in both PDF & PNG */}
                <tr className="bg-slate-100 border-t-2 border-slate-400 font-bold">
                  <td className="border border-slate-300 py-1 px-0.5 text-center text-[8px]" />
                  <td className="border border-slate-300 py-1 px-1.5 text-left text-[8.5px] font-bold text-slate-900 whitespace-nowrap">
                    PA Fleet
                  </td>
                  {filteredSummary.perDay.map((dSum, idx) => {
                    const day = matrix.days[idx];
                    const tone =
                      dSum.paPct === null
                        ? 'text-slate-400'
                        : dSum.paPct >= targetPaPct
                        ? 'text-emerald-800'
                        : dSum.paPct >= targetPaPct - 10
                        ? 'text-amber-800'
                        : 'text-red-800';
                    return (
                      <td
                        key={day.dateStr}
                        className={`border border-slate-300 text-center font-mono tabular-nums tracking-tighter ${cellFontClass} ${tone}`}
                      >
                        {formatMatrixSummaryPa(
                          dSum.paPct,
                          dSum.bdMinutes,
                          compactValues
                        )}
                      </td>
                    );
                  })}
                  <td
                    className={`border border-slate-300 py-1 px-1 text-right font-mono tabular-nums text-[8.5px] font-bold bg-slate-200/70 ${
                      filteredSummary.overallPa === null
                        ? 'text-slate-400'
                        : filteredSummary.overallPa >= targetPaPct
                        ? 'text-emerald-800'
                        : filteredSummary.overallPa >= targetPaPct - 10
                        ? 'text-amber-800'
                        : 'text-red-800'
                    }`}
                  >
                    {formatMatrixSummaryPa(
                      filteredSummary.overallPa,
                      filteredSummary.totalBd,
                      compactValues
                    )}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* Per-Unit Breakdown Justification Section (automatically paginated cleanly by pngReportExporter) */}
        <section data-png-section className="space-y-1.5">
          <h3
            data-png-section-header
            className="text-[11px] font-bold uppercase tracking-wide text-slate-800 border-b border-slate-200 pb-0.5"
          >
            Justifikasi Breakdown Per Unit ({bdJustificationRows.length} Unit Mengalami BD)
          </h3>

          {bdJustificationRows.length === 0 ? (
            <div className="border border-slate-300 rounded px-3 py-2 text-[10px] text-emerald-800 bg-emerald-50/50">
              Seluruh unit pada filter ini mencapai 100% PA tanpa kejadian breakdown.
            </div>
          ) : (
            <div data-png-table-wrap className="w-full">
              <table className="w-full border-collapse border border-slate-300 text-[9px]">
                <thead>
                  <tr className="bg-slate-100 text-slate-800 border-b border-slate-300">
                    <th className="border border-slate-300 w-[26px] py-1 px-1 text-center font-mono font-bold">
                      No
                    </th>
                    <th className="border border-slate-300 w-[78px] py-1 px-1.5 text-left font-bold">
                      Unit
                    </th>
                    <th className="border border-slate-300 w-[52px] py-1 px-1 text-right font-mono font-bold">
                      Avg PA
                    </th>
                    <th className="border border-slate-300 w-[64px] py-1 px-1 text-center font-mono font-bold">
                      Rentang
                    </th>
                    <th className="border border-slate-300 w-[84px] py-1 px-1.5 text-right font-mono font-bold">
                      Total BD
                    </th>
                    <th className="border border-slate-300 py-1 px-2 text-left font-bold">
                      Justifikasi Breakdown (Status · Komponen · Kendala · Waktu)
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {bdJustificationRows.map((row, idx) => {
                    const avgTone =
                      row.avgPaPct === null
                        ? 'text-slate-400'
                        : row.avgPaPct >= targetPaPct
                        ? 'text-emerald-800'
                        : row.avgPaPct >= targetPaPct - 10
                        ? 'text-amber-800'
                        : 'text-red-800';
                    const bracketText = row.paBracketKey
                      ? getPaBracketLabel(row.paBracketKey)
                      : '-';

                    return (
                      <tr key={row.unitCode} className="align-top">
                        <td className="border border-slate-200 py-1 px-1 text-center font-mono tabular-nums text-slate-500">
                          {idx + 1}
                        </td>
                        <td className="border border-slate-200 py-1 px-1.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                          {row.unitCode}{' '}
                          <span className="font-normal text-[8px] text-slate-500">
                            ({row.fleetGroup})
                          </span>
                        </td>
                        <td
                          className={`border border-slate-200 py-1 px-1 text-right font-mono tabular-nums font-bold ${avgTone}`}
                        >
                          {row.avgPaPct !== null ? `${row.avgPaPct.toFixed(1)}%` : '-'}
                        </td>
                        <td className="border border-slate-200 py-1 px-1 text-center font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {bracketText}
                        </td>
                        <td className="border border-slate-200 py-1 px-1.5 text-right font-mono tabular-nums text-red-800 whitespace-nowrap">
                          {row.totalBdEvents}x · {formatDurationId(row.totalBdMinutes)}
                        </td>
                        <td className="border border-slate-200 py-1 px-2 text-slate-800 space-y-0.5">
                          {row.periodEvents.map((ev) => {
                            const comp = [ev.komponen.trim(), ev.subKomponen.trim()]
                              .filter(Boolean)
                              .join(' / ');
                            const desc = ev.keterangan.trim();
                            const timeRange = `${formatReadableDateId(ev.tanggalBd)} ${ev.jamBd} → ${
                              ev.isActiveBd
                                ? 'Masih BD Aktif'
                                : `${formatReadableDateId(ev.tanggalRfu ?? '')} ${ev.jamRfu ?? ''}`
                            }`;
                            return (
                              <div key={ev.id} className="leading-snug">
                                <span className="font-mono font-bold text-slate-900">
                                  [{formatBdStatus(ev.status)} ·{' '}
                                  {formatDurationId(ev.minutesInMatrixWindow)}]
                                </span>{' '}
                                {comp && <strong className="text-slate-900">{comp}: </strong>}
                                <span>{desc || '-'}</span>{' '}
                                <span className="font-mono text-[8px] text-slate-500">
                                  ({timeRange})
                                </span>
                              </div>
                            );
                          })}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Footer */}
        <footer
          data-png-footer
          className="border-t border-slate-300 pt-1.5 flex items-center justify-between text-[9.5px] text-slate-500 font-mono tabular-nums"
        >
          <span>PT Karunia Armada Indonesia · IP Hauling · Matriks PA Daily</span>
          <span>
            Dicetak {readablePrintDate} {nowTimeStr}
          </span>
        </footer>
      </div>
    );
  }
);
