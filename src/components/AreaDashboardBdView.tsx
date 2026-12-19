import { useEffect, useState } from 'react';
import { Check, Copy, Download, FileText } from 'lucide-react';
import {
  BD_STATUS_CATALOG,
  BD_STATUS_STYLES,
  ETR_NOTE_SUGGESTIONS,
} from '../data/initialUnits';
import {
  BreakdownRecord,
  FleetGroup,
  FleetUnit,
  HourlySlotOverride,
  RfuHistoryRecord,
} from '../types/fleet';
import {
  buildWhatsappReport,
  getEstimasiReadyBdRecords,
  getHourlyWindowRfuRecords,
} from '../utils/fleetUtils';
import { AnalyticsParetoSection } from './AnalyticsParetoSection';
import { HourlyPaMonitoringSection } from './HourlyPaMonitoringSection';
import { Time24Input } from './Time24Input';

interface AreaDashboardBdViewProps {
  runningUnits: FleetUnit[];
  bdRecords: BreakdownRecord[];
  rfuHistory: RfuHistoryRecord[];
  totalFleetCount: number;
  targetPaPct: number;
  isOwnerOrAdmin: boolean;
  onUpdateTargetPa: (nextTarget: number) => void;
  shiftDate: string;
  onChangeShiftDate: (date: string) => void;
  hourlyOverrides: Record<string, HourlySlotOverride>;
  onSetHourlyOverride: (slot: {
    shiftDate: string;
    slotIndex: number;
    totalPopulasi: number;
    bdCount: number;
  }) => void;
  onClearHourlyOverride: (key: string) => void;
  onCopyWaReport: (opts?: {
    includeReadyUnits?: boolean;
    includePicEtr?: boolean;
    includeHourlyRfu?: boolean;
    rfuStartTime?: string;
    rfuEndTime?: string;
  }) => void;
  onExportCsv: () => void;
  onOpenPdfReport: () => void;
  copiedWa: boolean;
  onUpdateBd?: (
    id: string,
    patch: Partial<Pick<BreakdownRecord, 'etr' | 'etrNote'>>
  ) => void;
  onBackToBoard: () => void;
  onOpenHistoricalTab?: () => void;
  readOnly?: boolean;
}

export function AreaDashboardBdView({
  runningUnits,
  bdRecords,
  rfuHistory,
  totalFleetCount,
  targetPaPct,
  isOwnerOrAdmin,
  onUpdateTargetPa,
  shiftDate,
  onChangeShiftDate,
  hourlyOverrides,
  onSetHourlyOverride,
  onClearHourlyOverride,
  onCopyWaReport,
  onExportCsv,
  onOpenPdfReport,
  copiedWa,
  onUpdateBd,
  onBackToBoard,
  onOpenHistoricalTab,
  readOnly = false,
}: AreaDashboardBdViewProps) {
  const groups: FleetGroup[] = ['PMSC', 'PMVV', 'LAINNYA'];
  const groupStats = groups
    .map((grp) => {
      const run = runningUnits.filter((u) => u.fleetGroup === grp).length;
      const bd = bdRecords.filter((b) => b.fleetGroup === grp).length;
      const total = run + bd;
      const pa = total > 0 ? ((run / total) * 100).toFixed(1) : '0.0';
      return { grp, run, bd, total, pa };
    })
    .filter((s) => s.total > 0);

  const statusBreakdown = BD_STATUS_CATALOG.map((meta) => {
    const items = bdRecords.filter((b) => b.status === meta.code);
    return {
      no: meta.no,
      code: meta.code,
      label: meta.label,
      count: items.length,
      units: items.map((i) => i.unitCode),
      pct: bdRecords.length > 0 ? (items.length / bdRecords.length) * 100 : 0,
    };
  });

  const positionBreakdown = (() => {
    const map = new Map<string, BreakdownRecord[]>();
    bdRecords.forEach((rec) => {
      const key = rec.lokasi?.trim() ? rec.lokasi.trim() : 'Belum Diisi';
      const existing = map.get(key) ?? [];
      existing.push(rec);
      map.set(key, existing);
    });
    return Array.from(map.entries())
      .map(([posisi, items]) => ({
        posisi,
        count: items.length,
        units: items.map((i) => `${i.unitCode} (${i.jamBd})`),
      }))
      .sort((a, b) => b.count - a.count);
  })();

  const [includeReadyInWa, setIncludeReadyInWa] = useState(true);
  const [includePicEtrInWa, setIncludePicEtrInWa] = useState(true);
  const [includeHourlyRfuInWa, setIncludeHourlyRfuInWa] = useState(true);
  const [rfuStartOverride, setRfuStartOverride] = useState('');
  const [rfuEndOverride, setRfuEndOverride] = useState('');
  const [waClockTick, setWaClockTick] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => setWaClockTick((t) => t + 1), 60000);
    return () => clearInterval(timer);
  }, []);

  void waClockTick;
  const estimasiReadyRecords = getEstimasiReadyBdRecords(bdRecords);
  const estimasiReadyCount = estimasiReadyRecords.length;
  const hourlyRfuWindow = getHourlyWindowRfuRecords(
    rfuHistory,
    new Date(),
    rfuStartOverride || undefined,
    rfuEndOverride || undefined
  );
  const waReportText = buildWhatsappReport(runningUnits, bdRecords, totalFleetCount, {
    includeReadyUnits: includeReadyInWa,
    includePicEtr: includePicEtrInWa,
    includeHourlyRfu: includeHourlyRfuInWa,
    rfuHistory,
    rfuStartTime: rfuStartOverride || undefined,
    rfuEndTime: rfuEndOverride || undefined,
    shiftDate,
  });

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100">Area Dashboard BD</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Rekapitulasi ketersediaan armada per tipe unit, distribusi status BD, dan laporan shift.
          </p>
        </div>
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onBackToBoard}
            className="min-h-[40px] sm:min-h-0 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer whitespace-nowrap shrink-0 text-center"
          >
            Kembali ke Board
          </button>
          <button
            type="button"
            onClick={onExportCsv}
            className="min-h-[40px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={onOpenPdfReport}
            className="min-h-[40px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileText className="w-3.5 h-3.5 text-red-600 dark:text-red-400" aria-hidden="true" />
            <span>Unduh PDF</span>
          </button>
          <button
            type="button"
            onClick={() =>
              onCopyWaReport({
                includeReadyUnits: includeReadyInWa,
                includePicEtr: includePicEtrInWa,
                includeHourlyRfu: includeHourlyRfuInWa,
                rfuStartTime: rfuStartOverride || undefined,
                rfuEndTime: rfuEndOverride || undefined,
              })
            }
            className="col-span-2 sm:col-span-1 min-h-[42px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 rounded-md cursor-pointer whitespace-nowrap shrink-0"
          >
            {copiedWa ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                <span>Laporan Tersalin</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Salin Laporan WA</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Main Grid: Fleet Group Availability + Status Distribution + WA Report Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 7 Cols: Fleet Group & Status Breakdown */}
        <div className="lg:col-span-7 space-y-6">
          {/* Fleet Group Table */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Ketersediaan Berdasarkan Grup Armada
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs min-w-[460px]">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/40 dark:bg-slate-800/40">
                  <tr>
                    <th className="py-2.5 pl-4 pr-2">GRUP UNIT</th>
                    <th className="py-2.5 px-2 text-right">TOTAL</th>
                    <th className="py-2.5 px-2 text-right">RUNNING</th>
                    <th className="py-2.5 px-2 text-right">BD</th>
                    <th className="py-2.5 px-2 text-right">PA %</th>
                    <th className="py-2.5 pl-2 pr-4 w-32 sm:w-36">PROPORSI</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {groupStats.map((g) => (
                    <tr key={g.grp} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                      <td className="py-3 pl-4 pr-2 font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {g.grp}
                      </td>
                      <td className="py-3 px-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {g.total}
                      </td>
                      <td className="py-3 px-2 text-right font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                        {g.run}
                      </td>
                      <td className="py-3 px-2 text-right font-mono tabular-nums font-semibold text-red-700 dark:text-red-400">
                        {g.bd}
                      </td>
                      <td className="py-3 px-2 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {g.pa}%
                      </td>
                      <td className="py-3 pl-2 pr-4">
                        <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-sm overflow-hidden flex">
                          <div
                            className="bg-emerald-600"
                            style={{ width: `${g.total > 0 ? (g.run / g.total) * 100 : 0}%` }}
                          />
                          <div
                            className="bg-red-600"
                            style={{ width: `${g.total > 0 ? (g.bd / g.total) * 100 : 0}%` }}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Status BD Breakdown */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Distribusi Status Unit BD</h2>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                Total {bdRecords.length} unit BD
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/40 dark:bg-slate-800/40">
                  <tr>
                    <th className="py-2 pl-4 pr-2 w-10 font-mono">NO</th>
                    <th className="py-2 px-2 w-16 font-mono">CODE</th>
                    <th className="py-2 px-2">DISTRIBUSI STATUS UNIT BD</th>
                    <th className="py-2 px-2 w-20 text-right">UNIT</th>
                    <th className="py-2 pl-2 pr-4 w-28">PROPORSI</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {statusBreakdown.map((item) => {
                    const st = BD_STATUS_STYLES[item.code];
                    return (
                      <tr key={item.code} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                        <td className="py-2 pl-4 pr-2 font-mono tabular-nums text-slate-400 dark:text-slate-500">
                          {item.no}
                        </td>
                        <td className="py-2 px-2 font-mono font-bold">
                          <span className={st.text}>{item.code}</span>
                        </td>
                        <td className="py-2 px-2">
                          <p className="font-medium text-slate-900 dark:text-slate-100">{item.label}</p>
                          {item.units.length > 0 && (
                            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                              {item.units.join(' · ')}
                            </p>
                          )}
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {item.count}
                        </td>
                        <td className="py-2 pl-2 pr-4">
                          <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-sm overflow-hidden">
                            <div
                              className={`h-full ${st.bar} transition-all duration-200`}
                              style={{ width: `${item.pct}%` }}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Posisi / Lokasi Unit BD Breakdown */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Sebaran Posisi / Lokasi Unit BD
              </h2>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {positionBreakdown.length} titik lokasi
              </span>
            </div>
            {positionBreakdown.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                Belum ada unit BD aktif saat ini.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {positionBreakdown.map((loc) => (
                  <div
                    key={loc.posisi}
                    className="px-4 py-2.5 flex items-start justify-between gap-4 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">{loc.posisi}</p>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                        {loc.units.join(' · ')}
                      </p>
                    </div>
                    <span className="font-mono tabular-nums font-semibold text-red-700 dark:text-red-400 shrink-0">
                      {loc.count} unit
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right 5 Cols: Shift Handover / WhatsApp Report */}
        <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Preview Laporan Shift (WA)</h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Otomatis terupdate sesuai data Running/Ready &amp; BD terkini
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onCopyWaReport({
                    includeReadyUnits: includeReadyInWa,
                    includePicEtr: includePicEtrInWa,
                    includeHourlyRfu: includeHourlyRfuInWa,
                    rfuStartTime: rfuStartOverride || undefined,
                    rfuEndTime: rfuEndOverride || undefined,
                  })
                }
                className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 hover:underline cursor-pointer shrink-0"
              >
                {copiedWa ? 'Tersalin' : 'Salin Teks'}
              </button>
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="inline-flex items-center gap-2 text-[11px] font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includePicEtrInWa}
                  onChange={(e) => setIncludePicEtrInWa(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-600 text-blue-700 focus:ring-blue-600 cursor-pointer"
                />
                <span>Tampilkan PIC &amp; ETR di Detail BD ({estimasiReadyCount} unit)</span>
              </label>
              <label className="inline-flex items-center gap-2 text-[11px] font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeReadyInWa}
                  onChange={(e) => setIncludeReadyInWa(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-600 text-emerald-700 focus:ring-emerald-600 cursor-pointer"
                />
                <span>Tampilkan Daftar Unit Ready / Running ({runningUnits.length} unit)</span>
              </label>
              <div className="space-y-1.5">
                <label className="inline-flex items-center gap-2 text-[11px] font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeHourlyRfuInWa}
                    onChange={(e) => setIncludeHourlyRfuInWa(e.target.checked)}
                    className="rounded border-slate-300 dark:border-slate-600 text-indigo-700 focus:ring-indigo-600 cursor-pointer"
                  />
                  <span>
                    Tampilkan Last RFU Jam Sebelumnya ±15m ({hourlyRfuWindow.records.length} unit)
                  </span>
                </label>
                {includeHourlyRfuInWa && (
                  <div className="pl-5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                    <span>Rentang:</span>
                    <Time24Input
                      value={rfuStartOverride || hourlyRfuWindow.defaultStart}
                      ariaLabel="Jam mulai RFU laporan WA"
                      onChange={(val) => setRfuStartOverride(val)}
                      className="w-[62px] px-1.5 py-0.5 text-[11px] font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
                    />
                    <span>–</span>
                    <Time24Input
                      value={rfuEndOverride || hourlyRfuWindow.defaultEnd}
                      ariaLabel="Jam selesai RFU laporan WA"
                      onChange={(val) => setRfuEndOverride(val)}
                      className="w-[62px] px-1.5 py-0.5 text-[11px] font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
                    />
                    {(rfuStartOverride || rfuEndOverride) && (
                      <button
                        type="button"
                        onClick={() => {
                          setRfuStartOverride('');
                          setRfuEndOverride('');
                        }}
                        className="px-1.5 py-0.5 text-[10px] font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 rounded cursor-pointer hover:underline"
                      >
                        Auto (±15m)
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
          <div className="p-4 space-y-3">
            {!readOnly && includePicEtrInWa && estimasiReadyRecords.length > 0 && onUpdateBd && (
              <div className="border border-slate-200 dark:border-slate-700 rounded-md bg-slate-50/70 dark:bg-slate-800/60 p-2.5 space-y-2">
                <datalist id="wa-etr-note-suggestions">
                  {ETR_NOTE_SUGGESTIONS.map((note) => (
                    <option key={note} value={note} />
                  ))}
                </datalist>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    Edit Cepat Estimasi Ready &amp; Keterangan
                  </span>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400">
                    Troubleshooting / Recommended Part
                  </span>
                </div>
                <div className="space-y-2 max-h-64 overflow-y-auto ops-scroll pr-0.5">
                  {estimasiReadyRecords.map((rec) => {
                    const stStyle = BD_STATUS_STYLES[rec.status];
                    const ketBd = rec.keterangan?.trim() || '—';
                    const lokasi = rec.lokasi?.trim() || '—';
                    return (
                      <div
                        key={rec.id}
                        className="p-2 rounded border border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-slate-900/70 space-y-1.5"
                      >
                        <div className="grid grid-cols-[minmax(0,1fr)_72px] sm:grid-cols-[114px_72px_minmax(0,1fr)] gap-1.5 items-center text-[11px]">
                          <div className="flex items-center gap-1 min-w-0">
                            <span className="font-mono font-bold text-slate-900 dark:text-slate-100 truncate">
                              {rec.unitCode}
                            </span>
                            <span
                              className={`px-1 py-0.5 text-[9.5px] font-mono font-semibold rounded border shrink-0 ${stStyle.bg} ${stStyle.text} ${stStyle.border}`}
                            >
                              {rec.status}
                            </span>
                          </div>
                          <Time24Input
                            value={rec.etr ?? ''}
                            allowEmpty
                            ariaLabel={`Estimasi Ready ${rec.unitCode}`}
                            placeholder="HH:mm"
                            onChange={(val) => onUpdateBd(rec.id, { etr: val })}
                            className="w-full px-1.5 py-1 text-[11px] font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-600"
                          />
                          <input
                            type="text"
                            list="wa-etr-note-suggestions"
                            value={rec.etrNote ?? ''}
                            aria-label={`Keterangan Estimasi Ready ${rec.unitCode}`}
                            placeholder="Troubleshooting / Recommended Part..."
                            onChange={(e) => onUpdateBd(rec.id, { etrNote: e.target.value })}
                            className="col-span-2 sm:col-span-1 w-full px-2 py-1 text-[11px] bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-600"
                          />
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug break-words">
                          <span className="font-semibold text-slate-700 dark:text-slate-300">Lokasi:</span>{' '}
                          {lokasi}
                          <span className="mx-1.5 text-slate-300 dark:text-slate-600">|</span>
                          <span className="font-semibold text-slate-700 dark:text-slate-300">Ket. BD:</span>{' '}
                          {ketBd}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <pre className="p-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-xs font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed max-h-[520px] overflow-auto ops-scroll">
              {waReportText}
            </pre>
          </div>
        </section>
      </div>

      {/* Management Analytics: Pareto, Bad Actors, MTTR & Daily PA Trend */}
      <AnalyticsParetoSection
        bdRecords={bdRecords}
        rfuHistory={rfuHistory}
        hourlyOverrides={hourlyOverrides}
        totalFleetCount={totalFleetCount}
        targetPaPct={targetPaPct}
        onOpenHistoricalTab={onOpenHistoricalTab}
      />

      {/* Hourly PA, Total Population & BD Monitoring (06:00 Shift 1 - 06:00 Shift 2) */}
      <HourlyPaMonitoringSection
        shiftDate={shiftDate}
        onChangeShiftDate={onChangeShiftDate}
        totalPopulasi={totalFleetCount}
        targetPaPct={targetPaPct}
        isOwnerOrAdmin={isOwnerOrAdmin}
        onUpdateTargetPa={onUpdateTargetPa}
        bdRecords={bdRecords}
        rfuHistory={rfuHistory}
        overrides={hourlyOverrides}
        onSetOverride={onSetHourlyOverride}
        onClearOverride={onClearHourlyOverride}
        readOnly={readOnly}
      />
    </div>
  );
}
