import { forwardRef, useMemo } from 'react';
import { BD_STATUS_LABELS, formatBdStatus } from '../data/initialUnits';
import { BdStatus, FleetGroup } from '../types/fleet';
import {
  formatDurationId,
  formatReadableDateId,
  getCurrentDateYYYYMMDD,
  getCurrentTimeHHMM,
} from '../utils/fleetUtils';
import {
  formatHoursDecimalId,
  StatusDistributionRow,
  UnitPaReport,
  UnitPaRow,
} from '../utils/unitPaUtils';
import { getBdStatusHexColor, UnitPaDonutSvg } from './UnitPaChartsSection';

interface UnitPaPrintSheetProps {
  report: UnitPaReport;
  filteredRows: UnitPaRow[];
  targetPaPct: number;
  activePrintStatuses: StatusDistributionRow[];
  activeFilterSummaryText: string;
  includeHeatmap: boolean;
  includeEventLogs: boolean;
}

function formatMsTimeId(ms: number): string {
  const dt = new Date(ms);
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const hh = String(dt.getHours()).padStart(2, '0');
  const min = String(dt.getMinutes()).padStart(2, '0');
  return `${dd}/${mm} ${hh}:${min}`;
}

export const UnitPaPrintSheet = forwardRef<HTMLDivElement, UnitPaPrintSheetProps>(
  function UnitPaPrintSheet(
    {
      report,
      filteredRows,
      targetPaPct,
      activePrintStatuses,
      activeFilterSummaryText,
      includeHeatmap,
      includeEventLogs,
    },
    ref
  ) {
    const todayStr = getCurrentDateYYYYMMDD();
    const nowTimeStr = getCurrentTimeHHMM();
    const readablePrintDate = formatReadableDateId(todayStr);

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
      return activePrintStatuses.filter((s) => seen.has(s.code));
    }, [activePrintStatuses, report.worstUnits]);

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

    const eventRows = useMemo(() => {
      const items: Array<{
        unitCode: string;
        fleetGroup: FleetGroup;
        paPct: number;
        ev: UnitPaRow['events'][number];
      }> = [];
      for (const row of filteredRows) {
        for (const ev of row.events) {
          items.push({
            unitCode: row.unitCode,
            fleetGroup: row.fleetGroup,
            paPct: row.paPct,
            ev,
          });
        }
      }
      return items;
    }, [filteredRows]);

    const getPrintTileClasses = (row: UnitPaRow) => {
      if (row.paPct >= targetPaPct) {
        return 'bg-emerald-50 border-emerald-300 text-emerald-950';
      }
      if (row.paPct >= targetPaPct - 10) {
        return 'bg-amber-50 border-amber-300 text-amber-950';
      }
      return 'bg-red-50 border-red-300 text-red-950';
    };

    const waitingPartSharePct =
      report.hasStarted && report.totalBdUnitMinutes > 0
        ? Math.min(100, (report.totalWaitingPartMinutes / report.totalBdUnitMinutes) * 100)
        : 0;
    const waitingPartUnitCount = report.rows.filter((r) => r.waitingPartMinutes > 0).length;

    let secNum = 0;
    const secKpi = ++secNum;
    const secDist = ++secNum;
    const secStacked = ++secNum;
    const secHeatmap = includeHeatmap ? ++secNum : 0;
    const secTable = ++secNum;
    const secEvents = includeEventLogs ? ++secNum : 0;

    return (
      <div ref={ref} className="space-y-5 bg-white text-slate-900">
        {/* Letterhead */}
        <header
          data-png-letterhead
          className="border-b-2 border-slate-900 pb-3 flex items-start justify-between gap-4 print-avoid-break"
        >
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-blue-800">
              PT KARUNIA ARMADA INDONESIA · IP HAULING
            </p>
            <h2 className="text-base font-bold text-slate-900 mt-0.5">
              LAPORAN PHYSICAL AVAILABILITY (PA) PER UNIT &amp; DISTRIBUSI STATUS BD
            </h2>
            <p className="text-[11px] text-slate-700 mt-0.5 tabular-nums">
              Periode: <strong>{report.windowLabel}</strong> ({report.windowRangeText})
            </p>
            <p className="text-[11px] text-slate-600 tabular-nums">
              Durasi Periode:{' '}
              <strong>
                {report.hasStarted
                  ? `${formatDurationId(report.periodMinutes)} (${formatHoursDecimalId(
                      report.periodMinutes
                    )})`
                  : 'Belum dimulai'}
              </strong>{' '}
              ·{' '}
              {!report.hasStarted
                ? 'Jadwal belum dimulai'
                : report.isOngoing
                ? 'Sedang berjalan (s/d menit cetak)'
                : 'Periode selesai penuh'}
              {activeFilterSummaryText ? ` · Filter: ${activeFilterSummaryText}` : ''}
            </p>
          </div>

          <div
            data-png-letterhead-meta
            className="text-right font-mono text-[11px] tabular-nums shrink-0 space-y-0.5"
          >
            <div>
              <span className="font-sans text-slate-500">Cetak: </span>
              <span className="font-semibold text-slate-900">
                {readablePrintDate} {nowTimeStr}
              </span>
            </div>
            <div className="font-bold text-slate-900">
              PA Rata-rata: {report.hasStarted ? `${report.avgPaPct.toFixed(1)}%` : '—'}
            </div>
            <div className="text-slate-600">
              Basis {report.totalFleetCount} unit ({filteredRows.length} di tabel)
            </div>
          </div>
        </header>

        {/* Section 1: 4 KPI Summary */}
        <section data-png-section className="space-y-2 print-avoid-break">
          <h3
            data-png-section-header
            className="text-xs font-bold uppercase tracking-wide text-slate-800 border-b border-slate-200 pb-1"
          >
            {secKpi}. Ringkasan Kinerja &amp; Keandalan Armada
          </h3>
          <div className="grid grid-cols-4 gap-2 text-xs">
            <div className="border border-slate-300 rounded p-2 bg-slate-50/60">
              <div className="text-[10px] font-semibold uppercase text-slate-500">
                Rata-rata PA Armada
              </div>
              <div
                className={`font-mono font-bold text-sm tabular-nums mt-0.5 ${
                  report.avgPaPct >= targetPaPct
                    ? 'text-emerald-700'
                    : report.avgPaPct >= targetPaPct - 10
                    ? 'text-amber-700'
                    : 'text-red-700'
                }`}
              >
                {report.hasStarted ? `${report.avgPaPct.toFixed(1)}%` : '—'} /{' '}
                {report.totalFleetCount} unit
              </div>
              <div className="text-[10px] text-slate-600 mt-0.5 tabular-nums">
                {report.unitsWithBdCount} unit BD · {report.unitsPerfectCount} tanpa BD
              </div>
            </div>

            <div className="border border-slate-300 rounded p-2 bg-slate-50/60">
              <div className="text-[10px] font-semibold uppercase text-slate-500">
                Dampak Waiting Part (B1)
              </div>
              <div
                className={`font-mono font-bold text-sm tabular-nums mt-0.5 ${
                  report.hasStarted && report.totalWaitingPartMinutes > 0
                    ? 'text-amber-700'
                    : 'text-slate-900'
                }`}
              >
                {report.hasStarted
                  ? `${formatHoursDecimalId(report.totalWaitingPartMinutes)}`
                  : '0.0 jam'}{' '}
                ({waitingPartSharePct.toFixed(1)}% BD)
              </div>
              <div className="text-[10px] text-slate-600 mt-0.5 tabular-nums">
                {report.hasStarted && report.totalBdUnitMinutes > 0
                  ? `Dari ${formatHoursDecimalId(report.totalBdUnitMinutes)} total BD · ${waitingPartUnitCount} unit`
                  : 'Belum ada jam BD pada periode ini'}
              </div>
            </div>

            <div className="border border-slate-300 rounded p-2 bg-slate-50/60">
              <div className="text-[10px] font-semibold uppercase text-slate-500">
                MTTR (Rata-rata Lama BD)
              </div>
              <div className="font-mono font-bold text-sm text-slate-900 tabular-nums mt-0.5">
                {report.avgMttrMinutes !== null
                  ? formatDurationId(report.avgMttrMinutes)
                  : '—'}
              </div>
              <div className="text-[10px] text-slate-600 mt-0.5 tabular-nums">
                {report.totalBdEventCount > 0
                  ? `${report.totalBdEventCount} kejadian (${formatHoursDecimalId(
                      report.avgMttrMinutes ?? 0
                    )})`
                  : 'Belum ada kejadian BD'}
              </div>
            </div>

            <div className="border border-slate-300 rounded p-2 bg-slate-50/60">
              <div className="text-[10px] font-semibold uppercase text-slate-500">
                MTBF (Jeda Antar BD)
              </div>
              <div className="font-mono font-bold text-sm text-blue-700 tabular-nums mt-0.5">
                {report.avgMtbfMinutes !== null
                  ? formatDurationId(report.avgMtbfMinutes)
                  : '—'}
              </div>
              <div className="text-[10px] text-slate-600 mt-0.5 tabular-nums">
                {report.totalBdEventCount > 0
                  ? `Jam Ready ÷ ${report.totalBdEventCount} (${formatHoursDecimalId(
                      report.avgMtbfMinutes ?? 0
                    )})`
                  : 'Belum ada kejadian BD'}
              </div>
            </div>
          </div>
        </section>

        {/* Section 2: Donut Chart + Status BD Breakdown Table */}
        <section data-png-section className="space-y-2 print-avoid-break">
          <h3
            data-png-section-header
            className="text-xs font-bold uppercase tracking-wide text-slate-800 border-b border-slate-200 pb-1"
          >
            {secDist}. Diagram Donat &amp; Distribusi Status Unit BD &amp; Durasi Jam
          </h3>
          <div className="grid grid-cols-[164px_1fr] gap-4 items-center">
            <div className="flex flex-col items-center justify-center">
              <UnitPaDonutSvg
                activeStatuses={activePrintStatuses}
                totalBdMinutes={report.totalBdUnitMinutes}
                avgPaPct={report.avgPaPct}
                hasStarted={report.hasStarted}
                selectedStatus="ALL"
                hoveredStatus={null}
                size={156}
                interactive={false}
                forceLight={true}
              />
              <p className="mt-1 text-[10px] text-slate-500 tabular-nums text-center">
                {activePrintStatuses.length} status aktif · {report.totalBdEventCount}x BD
              </p>
            </div>
            <table className="w-full text-[10.5px] border-collapse border border-slate-300">
              <thead>
                <tr className="bg-slate-100 text-slate-800">
                  <th className="border border-slate-300 px-2 py-1 text-left">Kode</th>
                  <th className="border border-slate-300 px-2 py-1 text-left">
                    Status Breakdown &amp; Unit Terdampak
                  </th>
                  <th className="border border-slate-300 px-2 py-1 text-right">
                    Unit / Kejadian
                  </th>
                  <th className="border border-slate-300 px-2 py-1 text-right">
                    Total Jam BD
                  </th>
                  <th className="border border-slate-300 px-2 py-1 text-right">
                    Porsi
                  </th>
                </tr>
              </thead>
              <tbody>
                {activePrintStatuses.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="border border-slate-300 px-2 py-3 text-center text-slate-500"
                    >
                      Tidak ada kejadian breakdown pada periode ini.
                    </td>
                  </tr>
                ) : (
                  activePrintStatuses.map((st) => {
                    const unitPreview = st.unitBreakdowns
                      .slice(0, 5)
                      .map((u) => `${u.unitCode} (${formatDurationId(u.minutes)})`)
                      .join(' · ');
                    const extraUnits = Math.max(0, st.unitBreakdowns.length - 5);
                    return (
                      <tr key={st.code}>
                        <td className="border border-slate-300 px-2 py-1 font-mono font-bold align-top">
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="inline-block w-2 h-2 rounded-[2px]"
                              style={{ backgroundColor: getBdStatusHexColor(st.code) }}
                            />
                            <span>{st.code}</span>
                          </span>
                        </td>
                        <td className="border border-slate-300 px-2 py-1 align-top">
                          <div className="font-medium text-slate-900">{st.label}</div>
                          {unitPreview && (
                            <div className="text-[9.5px] font-mono text-slate-500 tabular-nums mt-0.5">
                              {unitPreview}
                              {extraUnits > 0 ? ` · +${extraUnits} unit lain` : ''}
                            </div>
                          )}
                        </td>
                        <td className="border border-slate-300 px-2 py-1 text-right font-mono tabular-nums align-top whitespace-nowrap">
                          {st.unitCount} unit / {st.eventCount}x
                        </td>
                        <td className="border border-slate-300 px-2 py-1 text-right font-mono font-semibold tabular-nums align-top whitespace-nowrap">
                          {formatDurationId(st.totalMinutes)} (
                          {formatHoursDecimalId(st.totalMinutes)})
                        </td>
                        <td className="border border-slate-300 px-2 py-1 text-right font-mono font-semibold tabular-nums align-top whitespace-nowrap">
                          {st.shareOfBdPct.toFixed(1)}%
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Section 3: Stacked Horizontal Bar Top Unit Jam BD Terbesar */}
        <section data-png-section className="space-y-2 print-avoid-break">
          <h3
            data-png-section-header
            className="text-xs font-bold uppercase tracking-wide text-slate-800 border-b border-slate-200 pb-1"
          >
            {secStacked}. Stacked Bar: Top {report.worstUnits.length} Unit Jam BD Terbesar (Per Status)
          </h3>

          {report.worstUnits.length === 0 ? (
            <div className="border border-slate-200 rounded p-3 text-center text-xs text-emerald-800 bg-emerald-50/50">
              Seluruh {report.totalFleetCount} unit beroperasi tanpa downtime BD (100.0% PA) pada periode ini.
            </div>
          ) : (
            <div className="border border-slate-300 rounded overflow-hidden">
              <div className="divide-y divide-slate-200">
                {report.worstUnits.map((unit, idx) => {
                  const outerWidthPct = Math.max(
                    6,
                    (unit.bdMinutes / maxWorstBdMinutes) * 100
                  );
                  const sliceMinutesTotal = Math.max(
                    1,
                    unit.statusSlices.reduce((sum, s) => sum + s.minutes, 0)
                  );
                  return (
                    <div key={unit.unitCode} className="px-3 py-2 space-y-1">
                      <div className="flex items-baseline justify-between gap-2 text-[11px]">
                        <div className="flex items-baseline gap-1.5">
                          <span className="font-mono text-slate-500 w-5 tabular-nums">
                            #{idx + 1}
                          </span>
                          <span className="font-mono font-bold text-slate-900">
                            {unit.unitCode}
                          </span>
                          <span className="text-slate-500">({unit.fleetGroup})</span>
                          {unit.currentState === 'BD' && unit.activeBdStatus && (
                            <span className="font-mono text-[10px] font-semibold text-red-700">
                              · BD Aktif {unit.activeBdStatus}
                            </span>
                          )}
                        </div>
                        <div className="flex items-baseline gap-2.5 font-mono tabular-nums">
                          <span className="text-slate-700 font-semibold">
                            BD {formatDurationId(unit.bdMinutes)} ({formatHoursDecimalId(unit.bdMinutes)})
                          </span>
                          <span
                            className={`font-bold ${
                              unit.paPct >= targetPaPct
                                ? 'text-emerald-700'
                                : unit.paPct >= targetPaPct - 10
                                ? 'text-amber-700'
                                : 'text-red-700'
                            }`}
                          >
                            PA {unit.paPct.toFixed(1)}%
                          </span>
                        </div>
                      </div>

                      <div className="h-2.5 w-full bg-slate-100 rounded-sm overflow-hidden">
                        <div
                          className="h-full flex overflow-hidden rounded-sm"
                          style={{ width: `${outerWidthPct}%` }}
                        >
                          {unit.statusSlices.map((slice) => {
                            const segPct = (slice.minutes / sliceMinutesTotal) * 100;
                            return (
                              <div
                                key={slice.status}
                                style={{
                                  width: `${segPct}%`,
                                  backgroundColor: getBdStatusHexColor(slice.status),
                                }}
                                className="h-full border-r border-white/60 last:border-r-0"
                              />
                            );
                          })}
                        </div>
                      </div>

                      <p className="text-[10px] font-mono tabular-nums text-slate-600">
                        {unit.statusSlices
                          .map(
                            (s) =>
                              `${s.status} (${BD_STATUS_LABELS[s.status]}): ${formatDurationId(
                                s.minutes
                              )}`
                          )
                          .join(' · ')}
                      </p>
                    </div>
                  );
                })}
              </div>

              {worstUnitsLegendStatuses.length > 0 && (
                <div className="px-3 py-1.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-700">
                  {worstUnitsLegendStatuses.map((st) => (
                    <span key={st.code} className="inline-flex items-center gap-1">
                      <span
                        className="inline-block w-2 h-2 rounded-[2px]"
                        style={{ backgroundColor: getBdStatusHexColor(st.code) }}
                      />
                      <span className="font-mono font-bold">{st.code}</span>
                      <span>{st.label}</span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Section 4: Peta Kesehatan PA Seluruh Unit (75 Unit) */}
        {includeHeatmap && (
          <section data-png-section className="space-y-2.5 print-avoid-break">
            <div
              data-png-section-header
              className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-1"
            >
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800">
                {secHeatmap}. Peta Kesehatan PA Seluruh Unit ({report.totalFleetCount} Unit)
              </h3>
              <div className="flex items-center gap-3 text-[10px] text-slate-600 tabular-nums">
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block w-2 h-2 rounded-[2px] bg-emerald-500 border border-emerald-600" />
                  <span>PA ≥ {targetPaPct}%</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block w-2 h-2 rounded-[2px] bg-amber-400 border border-amber-500" />
                  <span>
                    {Math.max(0, targetPaPct - 10)}–{(targetPaPct - 0.1).toFixed(1)}%
                  </span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block w-2 h-2 rounded-[2px] bg-red-500 border border-red-600" />
                  <span>&lt; {Math.max(0, targetPaPct - 10)}%</span>
                </span>
              </div>
            </div>

            <div className="space-y-3">
              {groupedHeatmap.map((grp) => (
                <div key={grp.fleetGroup} className="space-y-1.5">
                  <div className="flex items-baseline justify-between text-[11px]">
                    <span className="font-bold text-slate-900">
                      Armada {grp.fleetGroup} ({grp.units.length} unit)
                    </span>
                    <span className="font-mono tabular-nums text-slate-700">
                      Rata-rata PA:{' '}
                      <strong>
                        {report.hasStarted ? `${grp.grpAvgPa.toFixed(1)}%` : '—'}
                      </strong>
                      {grp.currentlyBd > 0 ? ` · ${grp.currentlyBd} sedang BD` : ''}
                    </span>
                  </div>
                  <div className="grid grid-cols-8 gap-1">
                    {grp.units.map((unit) => (
                      <div
                        key={unit.unitCode}
                        className={`px-1.5 py-1 border rounded ${getPrintTileClasses(unit)}`}
                      >
                        <div className="flex items-center justify-between gap-0.5">
                          <span className="font-mono text-[9px] font-bold truncate">
                            {unit.unitCode}
                          </span>
                          {unit.currentState === 'BD' && unit.activeBdStatus && (
                            <span className="font-mono text-[8.5px] font-bold text-red-700 shrink-0">
                              {unit.activeBdStatus}
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[10px] font-bold tabular-nums leading-tight mt-0.5">
                          {unit.paPct.toFixed(1)}%
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Section 5: Tabel PA Semua Unit */}
        <section data-png-section className="space-y-1.5">
          <h3
            data-png-section-header
            className="text-xs font-bold uppercase tracking-wide text-slate-800 border-b border-slate-200 pb-1"
          >
            {secTable}. Tabel Physical Availability (PA) Per Unit ({filteredRows.length} Unit)
          </h3>
          <div data-png-table-wrap>
            <table className="w-full text-[10px] border-collapse border border-slate-300">
              <thead>
                <tr className="bg-slate-100 text-slate-800">
                  <th className="border border-slate-300 px-1.5 py-1 text-center">No</th>
                  <th className="border border-slate-300 px-1.5 py-1 text-left">Unit</th>
                  <th className="border border-slate-300 px-1.5 py-1 text-left">Grup</th>
                  <th className="border border-slate-300 px-1.5 py-1 text-left">Status Kini</th>
                  <th className="border border-slate-300 px-1.5 py-1 text-right">Periode</th>
                  <th className="border border-slate-300 px-1.5 py-1 text-right">Ready</th>
                  <th className="border border-slate-300 px-1.5 py-1 text-right">Jam BD</th>
                  <th className="border border-slate-300 px-1.5 py-1 text-right">PA (%)</th>
                  <th className="border border-slate-300 px-1.5 py-1 text-right">BD x</th>
                  <th className="border border-slate-300 px-1.5 py-1 text-right">MTTR</th>
                  <th className="border border-slate-300 px-1.5 py-1 text-right">MTBF</th>
                  <th className="border border-slate-300 px-1.5 py-1 text-left">
                    Rincian Status &amp; Jam BD
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row, idx) => (
                  <tr key={row.unitCode}>
                    <td className="border border-slate-300 px-1.5 py-1 text-center font-mono tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="border border-slate-300 px-1.5 py-1 font-mono font-bold whitespace-nowrap">
                      {row.unitCode}
                    </td>
                    <td className="border border-slate-300 px-1.5 py-1 whitespace-nowrap">
                      {row.fleetGroup}
                    </td>
                    <td className="border border-slate-300 px-1.5 py-1 font-mono whitespace-nowrap">
                      {row.currentState === 'BD' && row.activeBdStatus ? (
                        <span className="font-semibold text-red-700">
                          BD · {row.activeBdStatus}
                        </span>
                      ) : (
                        <span className="text-emerald-700">Running</span>
                      )}
                    </td>
                    <td className="border border-slate-300 px-1.5 py-1 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatHoursDecimalId(row.periodMinutes)}
                    </td>
                    <td className="border border-slate-300 px-1.5 py-1 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatHoursDecimalId(row.readyMinutes)}
                    </td>
                    <td className="border border-slate-300 px-1.5 py-1 text-right font-mono tabular-nums whitespace-nowrap">
                      {row.bdMinutes > 0
                        ? `${formatDurationId(row.bdMinutes)} (${(
                            row.bdMinutes / 60
                          ).toFixed(1)}j)`
                        : '0m'}
                    </td>
                    <td
                      className={`border border-slate-300 px-1.5 py-1 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                        row.paPct >= targetPaPct
                          ? 'text-emerald-700'
                          : row.paPct >= targetPaPct - 10
                          ? 'text-amber-700'
                          : 'text-red-700'
                      }`}
                    >
                      {row.paPct.toFixed(1)}%
                    </td>
                    <td className="border border-slate-300 px-1.5 py-1 text-right font-mono tabular-nums">
                      {row.bdEventCount}
                    </td>
                    <td className="border border-slate-300 px-1.5 py-1 text-right font-mono tabular-nums whitespace-nowrap">
                      {row.mttrMinutes !== null ? formatDurationId(row.mttrMinutes) : '—'}
                    </td>
                    <td className="border border-slate-300 px-1.5 py-1 text-right font-mono tabular-nums whitespace-nowrap">
                      {row.mtbfMinutes !== null ? formatDurationId(row.mtbfMinutes) : '—'}
                    </td>
                    <td className="border border-slate-300 px-1.5 py-1 font-mono">
                      {row.statusSlices.length > 0 ? (
                        <div>
                          <div>
                            {row.statusSlices
                              .map(
                                (s) =>
                                  `${s.status} ${formatDurationId(s.minutes)} (${(
                                    s.minutes / 60
                                  ).toFixed(1)}j)`
                              )
                              .join(' · ')}
                          </div>
                          {row.waitingPartMinutes > 0 && (
                            <div className="text-[9.5px] text-red-700">
                              Waiting Part: {formatDurationId(row.waitingPartMinutes)}
                            </div>
                          )}
                        </div>
                      ) : (
                        'Tidak ada BD'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Section 6: Rincian Kejadian Breakdown Per Unit */}
        {includeEventLogs && (
          <section data-png-section className="space-y-1.5">
            <h3
              data-png-section-header
              className="text-xs font-bold uppercase tracking-wide text-slate-800 border-b border-slate-200 pb-1"
            >
              {secEvents}. Rincian Kejadian Breakdown Per Unit pada Periode Ini ({eventRows.length}{' '}
              Kejadian)
            </h3>

            {eventRows.length === 0 ? (
              <div className="border border-slate-200 rounded p-3 text-center text-xs text-slate-500">
                Tidak ada riwayat kejadian breakdown untuk unit yang ditampilkan pada periode ini.
              </div>
            ) : (
              <div data-png-table-wrap>
                <table className="w-full text-[10px] border-collapse border border-slate-300">
                  <thead>
                    <tr className="bg-slate-100 text-slate-800">
                      <th className="border border-slate-300 px-1.5 py-1 text-center">No</th>
                      <th className="border border-slate-300 px-1.5 py-1 text-left">Unit</th>
                      <th className="border border-slate-300 px-1.5 py-1 text-left">Status BD</th>
                      <th className="border border-slate-300 px-1.5 py-1 text-left">
                        Waktu BD → RFU
                      </th>
                      <th className="border border-slate-300 px-1.5 py-1 text-right">
                        Durasi di Periode
                      </th>
                      <th className="border border-slate-300 px-1.5 py-1 text-left">
                        Lokasi &amp; PIC Mekanik
                      </th>
                      <th className="border border-slate-300 px-1.5 py-1 text-left">
                        Komponen &amp; Keterangan
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {eventRows.map((item, idx) => {
                      const { ev } = item;
                      return (
                        <tr key={`${item.unitCode}-${ev.id}`}>
                          <td className="border border-slate-300 px-1.5 py-1 text-center font-mono tabular-nums align-top">
                            {idx + 1}
                          </td>
                          <td className="border border-slate-300 px-1.5 py-1 font-mono align-top whitespace-nowrap">
                            <div className="font-bold text-slate-900">{item.unitCode}</div>
                            <div className="text-[9px] text-slate-500">
                              PA {item.paPct.toFixed(1)}%
                            </div>
                          </td>
                          <td className="border border-slate-300 px-1.5 py-1 align-top">
                            <span className="font-mono font-bold text-slate-900">
                              {formatBdStatus(ev.status)}
                            </span>
                          </td>
                          <td className="border border-slate-300 px-1.5 py-1 font-mono tabular-nums align-top">
                            <div>
                              BD: {formatReadableDateId(ev.tanggalBd)} {ev.jamBd}
                            </div>
                            <div className={ev.isActiveBd ? 'text-red-700 font-semibold' : ''}>
                              {ev.isActiveBd
                                ? 'Status: Masih BD Aktif'
                                : `RFU: ${formatReadableDateId(ev.tanggalRfu ?? '')} ${
                                    ev.jamRfu ?? ''
                                  }`}
                            </div>
                            <div className="text-[9px] text-slate-500">
                              Irisan: {formatMsTimeId(ev.overlapStartMs)} –{' '}
                              {formatMsTimeId(ev.overlapEndMs)}
                            </div>
                          </td>
                          <td className="border border-slate-300 px-1.5 py-1 text-right font-mono font-bold text-red-700 tabular-nums align-top whitespace-nowrap">
                            <div>{formatDurationId(ev.overlapMinutes)}</div>
                            <div className="text-[9px] font-normal text-slate-500">
                              ({formatHoursDecimalId(ev.overlapMinutes)})
                            </div>
                          </td>
                          <td className="border border-slate-300 px-1.5 py-1 align-top">
                            {ev.lokasi && <div>Lok: {ev.lokasi}</div>}
                            {ev.picMekanik && (
                              <div className="text-slate-600">PIC: {ev.picMekanik}</div>
                            )}
                            {!ev.lokasi && !ev.picMekanik && (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                          <td className="border border-slate-300 px-1.5 py-1 align-top">
                            {ev.komponen && (
                              <div className="font-medium text-slate-900">{ev.komponen}</div>
                            )}
                            {ev.keterangan && (
                              <div className="text-slate-600">{ev.keterangan}</div>
                            )}
                            {!ev.komponen && !ev.keterangan && (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* Footer */}
        <footer
          data-png-footer
          className="pt-2 border-t border-slate-300 flex items-center justify-between text-[10px] text-slate-500 font-mono tabular-nums"
        >
          <span>PT Karunia Armada Indonesia · IP Hauling · Dashboard PA Per Unit</span>
          <span>
            Dicetak {readablePrintDate} {nowTimeStr}
          </span>
        </footer>
      </div>
    );
  }
);
