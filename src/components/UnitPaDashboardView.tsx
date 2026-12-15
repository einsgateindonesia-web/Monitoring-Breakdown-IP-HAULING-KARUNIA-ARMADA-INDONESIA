import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileDown,
  FileText,
  ImageDown,
  Printer,
  RotateCcw,
  Search,
  Table2,
  X,
} from 'lucide-react';
import { BD_STATUS_LABELS, formatBdStatus } from '../data/initialUnits';
import {
  BdStatus,
  BreakdownRecord,
  FleetGroup,
  FleetUnit,
  RfuHistoryRecord,
} from '../types/fleet';
import {
  formatDurationId,
  formatReadableDateId,
  getCurrentDateYYYYMMDD,
} from '../utils/fleetUtils';
import { getCurrentOperationalShiftDate } from '../utils/hourlyShiftUtils';
import {
  exportReportAsPagedPdf,
  exportReportAsPagedPngs,
} from '../utils/pngReportExporter';
import {
  computeDailyPaMatrix,
  computeUnitPaReport,
  exportDailyPaMatrixCsv,
  exportUnitPaCsv,
  formatHoursDecimalId,
  getPaBracketLabel,
  matchesPaBracket,
  PaBracketKey,
  UnitPaPeriodPreset,
  UnitPaPeriodSelection,
  UnitPaRow,
} from '../utils/unitPaUtils';
import { UnitPaChartsSection } from './UnitPaChartsSection';
import { UnitPaMatrixPrintSheet } from './UnitPaMatrixPrintSheet';
import { MatrixSortMode, UnitPaMatrixView } from './UnitPaMatrixView';
import { UnitPaPrintSheet } from './UnitPaPrintSheet';

interface UnitPaDashboardViewProps {
  masterUnits: FleetUnit[];
  bdRecords: BreakdownRecord[];
  rfuHistory: RfuHistoryRecord[];
  targetPaPct: number;
  onBackToBoard: () => void;
}

type UnitConditionFilter =
  | 'ALL'
  | 'HAS_BD'
  | 'PERFECT_100'
  | 'CURRENTLY_BD';

type UnitSortMode = 'PA_ASC' | 'PA_DESC' | 'BD_DESC' | 'UNIT_ASC';

const PRESET_OPTIONS: { id: UnitPaPeriodPreset; label: string }[] = [
  { id: 'SHIFT_1', label: 'Shift 1 (06–18)' },
  { id: 'SHIFT_2', label: 'Shift 2 (18–06)' },
  { id: 'TODAY_24H', label: 'Hari Ini (24 Jam)' },
  { id: '7D', label: '7 Hari' },
  { id: 'THIS_MONTH', label: 'Bulan Ini' },
  { id: 'CUSTOM', label: 'Custom' },
];

function shiftDaysYYYYMMDD(dateStr: string, deltaDays: number): string {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return dateStr;
  const dt = new Date(parts[0], parts[1] - 1, parts[2] + deltaDays);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function formatMsTimeId(ms: number): string {
  const dt = new Date(ms);
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const hh = String(dt.getHours()).padStart(2, '0');
  const min = String(dt.getMinutes()).padStart(2, '0');
  return `${dd}/${mm} ${hh}:${min}`;
}

function getPaTextTone(paPct: number, targetPaPct: number): string {
  if (paPct >= targetPaPct) return 'text-emerald-700 dark:text-emerald-400';
  if (paPct >= targetPaPct - 10) return 'text-amber-700 dark:text-amber-400';
  return 'text-red-700 dark:text-red-400';
}

function getPaBarTone(paPct: number, targetPaPct: number): string {
  if (paPct >= targetPaPct) return 'bg-emerald-600 dark:bg-emerald-500';
  if (paPct >= targetPaPct - 10) return 'bg-amber-500';
  return 'bg-red-600 dark:bg-red-500';
}

export function UnitPaDashboardView({
  masterUnits,
  bdRecords,
  rfuHistory,
  targetPaPct,
  onBackToBoard,
}: UnitPaDashboardViewProps) {
  const opToday = getCurrentOperationalShiftDate();
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);

  const [viewMode, setViewMode] = useState<'SUMMARY' | 'MATRIX'>('SUMMARY');
  const [preset, setPreset] = useState<UnitPaPeriodPreset>('TODAY_24H');
  const [shiftDate, setShiftDate] = useState<string>(() => opToday);
  const [customStartDate, setCustomStartDate] = useState<string>(() =>
    shiftDaysYYYYMMDD(opToday, -6)
  );
  const [customEndDate, setCustomEndDate] = useState<string>(() => opToday);

  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState<'ALL' | FleetGroup>('ALL');
  const [conditionFilter, setConditionFilter] = useState<UnitConditionFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | BdStatus>('ALL');
  const [paBracketFilter, setPaBracketFilter] = useState<PaBracketKey>('ALL');
  const [sortMode, setSortMode] = useState<UnitSortMode>('PA_ASC');
  const [matrixSortMode, setMatrixSortMode] = useState<MatrixSortMode>('ORDER_INDEX');

  const [detailUnitCode, setDetailUnitCode] = useState<string | null>(null);
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [includeHeatmapInPrint, setIncludeHeatmapInPrint] = useState(true);
  const [includeEventLogsInPrint, setIncludeEventLogsInPrint] = useState(true);
  const [exportingPng, setExportingPng] = useState(false);
  const [pngProgress, setPngProgress] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfProgress, setPdfProgress] = useState<string | null>(null);
  const [pngError, setPngError] = useState<string | null>(null);
  const printSheetRef = useRef<HTMLDivElement | null>(null);

  const selection: UnitPaPeriodSelection = useMemo(
    () => ({
      preset,
      shiftDate,
      customStartDate,
      customEndDate,
    }),
    [preset, shiftDate, customStartDate, customEndDate]
  );

  const report = useMemo(
    () =>
      computeUnitPaReport({
        masterUnits,
        bdRecords,
        rfuHistory,
        selection,
        targetPaPct,
        nowMs,
      }),
    [masterUnits, bdRecords, rfuHistory, selection, targetPaPct, nowMs]
  );

  const activePrintStatuses = useMemo(
    () =>
      [...report.statusDistribution]
        .filter((s) => s.totalMinutes > 0)
        .sort((a, b) => b.totalMinutes - a.totalMinutes),
    [report.statusDistribution]
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toUpperCase();
    const list = report.rows.filter((row) => {
      if (q && !row.unitCode.toUpperCase().includes(q)) return false;
      if (groupFilter !== 'ALL' && row.fleetGroup !== groupFilter) return false;
      if (conditionFilter === 'HAS_BD' && row.bdMinutes <= 0) return false;
      if (conditionFilter === 'PERFECT_100' && row.bdMinutes > 0) return false;
      if (conditionFilter === 'CURRENTLY_BD' && row.currentState !== 'BD') return false;
      if (
        statusFilter !== 'ALL' &&
        !row.statusSlices.some((s) => s.status === statusFilter)
      ) {
        return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortMode === 'PA_ASC') {
        if (a.paPct !== b.paPct) return a.paPct - b.paPct;
        if (a.bdMinutes !== b.bdMinutes) return b.bdMinutes - a.bdMinutes;
        return a.orderIndex - b.orderIndex;
      }
      if (sortMode === 'PA_DESC') {
        if (a.paPct !== b.paPct) return b.paPct - a.paPct;
        return a.orderIndex - b.orderIndex;
      }
      if (sortMode === 'BD_DESC') {
        if (a.bdMinutes !== b.bdMinutes) return b.bdMinutes - a.bdMinutes;
        return a.orderIndex - b.orderIndex;
      }
      return a.unitCode.localeCompare(b.unitCode);
    });
  }, [
    report.rows,
    search,
    groupFilter,
    conditionFilter,
    statusFilter,
    sortMode,
    targetPaPct,
  ]);

  const matrixReport = useMemo(
    () =>
      computeDailyPaMatrix({
        masterUnits,
        bdRecords,
        rfuHistory,
        selection,
        targetPaPct,
        nowMs,
      }),
    [masterUnits, bdRecords, rfuHistory, selection, targetPaPct, nowMs]
  );

  const preBracketMatrixRows = useMemo(() => {
    const q = search.trim().toUpperCase();
    return matrixReport.rows.filter((row) => {
      if (q && !row.unitCode.toUpperCase().includes(q)) return false;
      if (groupFilter !== 'ALL' && row.fleetGroup !== groupFilter) return false;
      if (conditionFilter === 'HAS_BD' && row.totalBdMinutes <= 0) return false;
      if (conditionFilter === 'PERFECT_100' && row.totalBdMinutes > 0) return false;
      if (conditionFilter === 'CURRENTLY_BD' && row.currentState !== 'BD') return false;
      return true;
    });
  }, [matrixReport.rows, search, groupFilter, conditionFilter]);

  const filteredMatrixRows = useMemo(() => {
    const list =
      paBracketFilter === 'ALL'
        ? preBracketMatrixRows
        : preBracketMatrixRows.filter((row) =>
            matchesPaBracket(row.avgPaPct, paBracketFilter)
          );

    return [...list].sort((a, b) => {
      if (matrixSortMode === 'AVG_PA_ASC') {
        const av = a.avgPaPct ?? 101;
        const bv = b.avgPaPct ?? 101;
        if (av !== bv) return av - bv;
        return a.orderIndex - b.orderIndex;
      }
      if (matrixSortMode === 'AVG_PA_DESC') {
        const av = a.avgPaPct ?? -1;
        const bv = b.avgPaPct ?? -1;
        if (av !== bv) return bv - av;
        return a.orderIndex - b.orderIndex;
      }
      if (matrixSortMode === 'BD_DESC') {
        if (a.totalBdMinutes !== b.totalBdMinutes) {
          return b.totalBdMinutes - a.totalBdMinutes;
        }
        return a.orderIndex - b.orderIndex;
      }
      if (matrixSortMode === 'UNIT_ASC') {
        return a.unitCode.localeCompare(b.unitCode);
      }
      return a.orderIndex - b.orderIndex;
    });
  }, [preBracketMatrixRows, paBracketFilter, matrixSortMode]);

  const handleSwitchViewMode = (mode: 'SUMMARY' | 'MATRIX') => {
    setViewMode(mode);
    if (
      mode === 'MATRIX' &&
      (preset === 'SHIFT_1' || preset === 'SHIFT_2' || preset === 'TODAY_24H')
    ) {
      setPreset('THIS_MONTH');
    }
  };

  const detailRow: UnitPaRow | null = useMemo(() => {
    if (!detailUnitCode) return null;
    return (
      report.rows.find(
        (r) => r.unitCode.trim().toUpperCase() === detailUnitCode.trim().toUpperCase()
      ) ?? null
    );
  }, [detailUnitCode, report.rows]);

  const hasActiveTableFilters =
    search.trim() !== '' ||
    groupFilter !== 'ALL' ||
    conditionFilter !== 'ALL' ||
    statusFilter !== 'ALL';

  const activeFilterSummaryText = useMemo(() => {
    const parts: string[] = [];
    if (groupFilter !== 'ALL') parts.push(`Grup ${groupFilter}`);
    if (conditionFilter === 'HAS_BD') parts.push('Ada Kejadian BD');
    else if (conditionFilter === 'PERFECT_100') parts.push('100% Tanpa BD');
    else if (conditionFilter === 'CURRENTLY_BD') parts.push('Sedang BD Sekarang');
    if (viewMode === 'MATRIX' && paBracketFilter !== 'ALL') {
      parts.push(`Rentang PA ${getPaBracketLabel(paBracketFilter)}`);
    }
    if (viewMode === 'SUMMARY' && statusFilter !== 'ALL') {
      parts.push(`Status ${statusFilter}`);
    }
    if (search.trim()) parts.push(`Cari "${search.trim().toUpperCase()}"`);
    return parts.join(', ');
  }, [conditionFilter, groupFilter, paBracketFilter, search, statusFilter, viewMode]);

  const resetTableFilters = () => {
    setSearch('');
    setGroupFilter('ALL');
    setConditionFilter('ALL');
    setStatusFilter('ALL');
    setPaBracketFilter('ALL');
  };

  const avgPaColor = getPaTextTone(report.avgPaPct, targetPaPct);

  const waitingPartSharePct =
    report.hasStarted && report.totalBdUnitMinutes > 0
      ? Math.min(100, (report.totalWaitingPartMinutes / report.totalBdUnitMinutes) * 100)
      : 0;
  const waitingPartUnitCount = useMemo(
    () => report.rows.filter((r) => r.waitingPartMinutes > 0).length,
    [report.rows]
  );

  const handleDownloadPng = async () => {
    if (!printSheetRef.current || exportingPng || exportingPdf) return;
    setExportingPng(true);
    setPngError(null);
    setPngProgress('Menyiapkan halaman...');
    try {
      const stamp = getCurrentDateYYYYMMDD();
      if (viewMode === 'MATRIX') {
        await exportReportAsPagedPngs({
          sourceElement: printSheetRef.current,
          documentTitle: 'MATRIKS PA DAILY — UNIT × TANGGAL',
          periodSummaryText: `${matrixReport.rangeLabel} · ${filteredMatrixRows.length} unit × ${matrixReport.days.length} hari`,
          fileBaseName: `Matriks_PA_Daily_${stamp}`,
          pageWidth: 1160,
          maxPageHeight: 800,
          onProgress: (cur, tot) => setPngProgress(`Memproses halaman ${cur} / ${tot}...`),
        });
      } else {
        await exportReportAsPagedPngs({
          sourceElement: printSheetRef.current,
          documentTitle: 'DASHBOARD PA PER UNIT & DISTRIBUSI STATUS BD',
          periodSummaryText: `${report.windowLabel} · Basis ${report.totalFleetCount} unit`,
          fileBaseName: `Laporan_PA_Per_Unit_${report.preset}_${stamp}`,
          onProgress: (cur, tot) => setPngProgress(`Memproses halaman ${cur} / ${tot}...`),
        });
      }
      setPngProgress(null);
    } catch (err) {
      setPngError(
        err instanceof Error ? err.message : 'Gagal mengekspor gambar PNG.'
      );
      setPngProgress(null);
    } finally {
      setExportingPng(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!printSheetRef.current || exportingPdf || exportingPng) return;
    setExportingPdf(true);
    setPngError(null);
    setPdfProgress('Menyiapkan PDF...');
    try {
      const stamp = getCurrentDateYYYYMMDD();
      if (viewMode === 'MATRIX') {
        await exportReportAsPagedPdf({
          sourceElement: printSheetRef.current,
          documentTitle: 'MATRIKS PA DAILY — UNIT × TANGGAL',
          periodSummaryText: `${matrixReport.rangeLabel} · ${filteredMatrixRows.length} unit × ${matrixReport.days.length} hari`,
          fileBaseName: `Matriks_PA_Daily_${stamp}`,
          orientation: 'landscape',
          pageWidth: 1160,
          maxPageHeight: 800,
          onProgress: (cur, tot) => setPdfProgress(`Membuat PDF ${cur} / ${tot}...`),
        });
      } else {
        await exportReportAsPagedPdf({
          sourceElement: printSheetRef.current,
          documentTitle: 'DASHBOARD PA PER UNIT & DISTRIBUSI STATUS BD',
          periodSummaryText: `${report.windowLabel} · Basis ${report.totalFleetCount} unit`,
          fileBaseName: `Laporan_PA_Per_Unit_${report.preset}_${stamp}`,
          orientation: 'portrait',
          onProgress: (cur, tot) => setPdfProgress(`Membuat PDF ${cur} / ${tot}...`),
        });
      }
      setPdfProgress(null);
    } catch (err) {
      setPngError(
        err instanceof Error ? err.message : 'Gagal mengekspor file PDF.'
      );
      setPdfProgress(null);
    } finally {
      setExportingPdf(false);
    }
  };

  const usesSingleDayPicker =
    preset === 'SHIFT_1' || preset === 'SHIFT_2' || preset === 'TODAY_24H';

  return (
    <div className="space-y-4">
      {/* Header & Period Controls */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Dashboard PA Per Unit
            </h1>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Physical Availability per unit ({report.totalFleetCount} unit) · Semua status BD · Pelengkap MTTR &amp; MTBF
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onBackToBoard}
              className="inline-flex items-center gap-1.5 min-h-[40px] md:min-h-0 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-md cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Board Operasi</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (viewMode === 'MATRIX') {
                  exportDailyPaMatrixCsv(matrixReport, filteredMatrixRows);
                } else {
                  exportUnitPaCsv(report, filteredRows);
                }
              }}
              className="inline-flex items-center gap-1.5 min-h-[40px] md:min-h-0 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-md cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {viewMode === 'MATRIX'
                  ? `Export CSV Matriks (${filteredMatrixRows.length})`
                  : `Export CSV (${filteredRows.length})`}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setPrintModalOpen(true)}
              className="inline-flex items-center gap-1.5 min-h-[40px] md:min-h-0 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-md cursor-pointer whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Cetak / PDF / PNG</span>
            </button>
          </div>
        </div>

        {/* Period & Shift Bar */}
        <div className="p-3.5 sm:p-4 space-y-3">
          {/* Sub-view Switcher: Ringkasan vs Matriks PA Daily */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
            <div
              className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
              role="tablist"
              aria-label="Mode Tampilan PA Per Unit"
            >
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'SUMMARY'}
                onClick={() => handleSwitchViewMode('SUMMARY')}
                className={`min-h-[36px] md:min-h-0 px-3 py-1.5 text-xs rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  viewMode === 'SUMMARY'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 font-medium'
                }`}
              >
                Ringkasan &amp; Grafik
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'MATRIX'}
                onClick={() => handleSwitchViewMode('MATRIX')}
                className={`inline-flex items-center gap-1.5 min-h-[36px] md:min-h-0 px-3 py-1.5 text-xs rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  viewMode === 'MATRIX'
                    ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 font-medium'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Matriks PA Daily (Unit × Tanggal)</span>
              </button>
            </div>

            {viewMode === 'MATRIX' && (
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Format horizontal tanggal ke samping kanan · 1 kolom = 1 hari operasional (06:00–06:00)
              </span>
            )}
          </div>

          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            {/* Segmented Period Presets */}
            <div
              className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-full xl:w-auto"
              role="group"
              aria-label="Pilih Periode PA Per Unit"
            >
              {(viewMode === 'MATRIX'
                ? PRESET_OPTIONS.filter(
                    (o) => o.id !== 'SHIFT_1' && o.id !== 'SHIFT_2'
                  )
                : PRESET_OPTIONS
              ).map((opt) => {
                const active = preset === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPreset(opt.id)}
                    className={`min-h-[38px] md:min-h-0 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs font-semibold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* Contextual Date Controls */}
            {usesSingleDayPicker && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-slate-500 dark:text-slate-400 mr-1">
                  Tanggal Operasional:
                </span>
                <button
                  type="button"
                  onClick={() => setShiftDate((d) => shiftDaysYYYYMMDD(d, -1))}
                  aria-label="Hari sebelumnya"
                  className="inline-flex items-center justify-center min-h-[38px] min-w-[38px] md:min-h-[32px] md:min-w-[32px] border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-md text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                </button>
                <div className="relative">
                  <input
                    type="date"
                    value={shiftDate}
                    onChange={(e) => {
                      if (e.target.value) setShiftDate(e.target.value);
                    }}
                    className="min-h-[38px] md:min-h-[32px] px-2.5 py-1 text-xs font-mono tabular-nums bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setShiftDate((d) => shiftDaysYYYYMMDD(d, 1))}
                  aria-label="Hari berikutnya"
                  className="inline-flex items-center justify-center min-h-[38px] min-w-[38px] md:min-h-[32px] md:min-w-[32px] border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-md text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
                {shiftDate !== opToday && (
                  <button
                    type="button"
                    onClick={() => setShiftDate(opToday)}
                    className="min-h-[38px] md:min-h-[32px] px-2.5 py-1 text-xs font-medium text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-950 border border-blue-200 dark:border-blue-800 rounded-md cursor-pointer whitespace-nowrap"
                  >
                    Hari Ini
                  </button>
                )}
              </div>
            )}

            {preset === 'CUSTOM' && (
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  <span>Dari:</span>
                  <input
                    type="date"
                    value={customStartDate}
                    onChange={(e) => {
                      if (e.target.value) setCustomStartDate(e.target.value);
                    }}
                    className="min-h-[38px] md:min-h-[32px] px-2.5 py-1 text-xs font-mono tabular-nums bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                  />
                </label>
                <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                  <span>Sampai:</span>
                  <input
                    type="date"
                    value={customEndDate}
                    onChange={(e) => {
                      if (e.target.value) setCustomEndDate(e.target.value);
                    }}
                    className="min-h-[38px] md:min-h-[32px] px-2.5 py-1 text-xs font-mono tabular-nums bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100"
                  />
                </label>
              </div>
            )}
          </div>

          {/* Active Window Metadata Line (Unboxed text with typographic separators) */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-400 tabular-nums pt-1 border-t border-slate-100 dark:border-slate-800">
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              {report.windowLabel}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{report.windowRangeText}</span>
            <span aria-hidden="true">·</span>
            <span>
              Durasi Periode:{' '}
              <strong className="font-mono text-slate-800 dark:text-slate-200">
                {report.hasStarted ? formatDurationId(report.periodMinutes) : 'Belum dimulai'}
              </strong>{' '}
              {report.hasStarted && (
                <span className="text-slate-500 dark:text-slate-400">
                  ({formatHoursDecimalId(report.periodMinutes)})
                </span>
              )}
            </span>
            <span aria-hidden="true">·</span>
            <span
              className={
                !report.hasStarted
                  ? 'text-slate-500 dark:text-slate-400'
                  : report.isOngoing
                  ? 'font-medium text-blue-700 dark:text-blue-400'
                  : 'text-slate-600 dark:text-slate-400'
              }
            >
              {!report.hasStarted
                ? 'Jadwal shift/tanggal belum dimulai'
                : report.isOngoing
                ? 'Sedang berjalan (dihitung s/d menit ini)'
                : 'Periode selesai penuh'}
            </span>
          </div>
        </div>
      </section>

      {/* 4 KPI Strip (1px hairline dividers, no nested cards) */}
      <section
        aria-label="Ringkasan KPI PA Per Unit"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden"
      >
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200 dark:bg-slate-800">
          {/* KPI 1: Rata-rata PA */}
          <div className="bg-white dark:bg-slate-900 px-4 py-3.5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Rata-rata PA Armada
            </p>
            <div className="mt-1 flex items-baseline gap-2">
              <span className={`text-2xl font-bold font-mono tabular-nums ${avgPaColor}`}>
                {report.hasStarted ? `${report.avgPaPct.toFixed(1)}%` : '—'}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                / {report.totalFleetCount} unit
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {report.unitsWithBdCount} unit BD · {report.unitsPerfectCount} unit tanpa BD
            </p>
          </div>

          {/* KPI 2: Dampak Waiting Part (Jam Tunggu Sparepart) */}
          <div className="bg-white dark:bg-slate-900 px-4 py-3.5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Dampak Waiting Part (B1)
            </p>
            <div className="mt-1 flex items-baseline gap-2">
              <span
                className={`text-2xl font-bold font-mono tabular-nums ${
                  report.hasStarted && report.totalWaitingPartMinutes > 0
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {report.hasStarted ? formatHoursDecimalId(report.totalWaitingPartMinutes) : '0.0 jam'}
              </span>
              <span className="text-xs font-semibold font-mono tabular-nums text-amber-700 dark:text-amber-400">
                {waitingPartSharePct.toFixed(1)}% dari BD
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {report.hasStarted && report.totalBdUnitMinutes > 0
                ? `Dari total ${formatHoursDecimalId(report.totalBdUnitMinutes)} BD · ${waitingPartUnitCount} unit`
                : 'Belum ada jam BD pada periode ini'}
            </p>
          </div>

          {/* KPI 3: MTTR (Rata-rata Lama Perbaikan / BD) */}
          <div className="bg-white dark:bg-slate-900 px-4 py-3.5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              MTTR (Rata-rata Lama BD)
            </p>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {report.avgMttrMinutes !== null ? formatDurationId(report.avgMttrMinutes) : '—'}
              </span>
              {report.avgMttrMinutes !== null && (
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  ({formatHoursDecimalId(report.avgMttrMinutes)})
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {report.totalBdEventCount > 0
                ? `Dari ${report.totalBdEventCount} kejadian BD`
                : 'Belum ada kejadian BD pada periode ini'}
            </p>
          </div>

          {/* KPI 4: MTBF (Rata-rata Jeda Siap Operasi Antar BD) */}
          <div className="bg-white dark:bg-slate-900 px-4 py-3.5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              MTBF (Rata-rata Jeda Antar BD)
            </p>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-bold font-mono tabular-nums text-blue-700 dark:text-blue-400">
                {report.avgMtbfMinutes !== null ? formatDurationId(report.avgMtbfMinutes) : '—'}
              </span>
              {report.avgMtbfMinutes !== null && (
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  ({formatHoursDecimalId(report.avgMtbfMinutes)})
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {report.totalBdEventCount > 0
                ? `Jam Ready ÷ ${report.totalBdEventCount} kejadian`
                : 'Belum ada kejadian BD pada periode ini'}
            </p>
          </div>
        </div>
      </section>

      {viewMode === 'MATRIX' ? (
        <UnitPaMatrixView
          matrix={matrixReport}
          preBracketRows={preBracketMatrixRows}
          filteredRows={filteredMatrixRows}
          targetPaPct={targetPaPct}
          search={search}
          onSearchChange={setSearch}
          groupFilter={groupFilter}
          onGroupFilterChange={setGroupFilter}
          conditionFilter={conditionFilter}
          onConditionFilterChange={setConditionFilter}
          paBracketFilter={paBracketFilter}
          onPaBracketFilterChange={setPaBracketFilter}
          sortMode={matrixSortMode}
          onSortModeChange={setMatrixSortMode}
          hasActiveFilters={
            search.trim() !== '' ||
            groupFilter !== 'ALL' ||
            conditionFilter !== 'ALL' ||
            paBracketFilter !== 'ALL'
          }
          onResetFilters={resetTableFilters}
          onSelectUnitPeriod={(unitCode) => setDetailUnitCode(unitCode)}
        />
      ) : (
        <>
          {/* Visual Charts: Donut Status BD, Stacked Bar Worst Units, & 75-Unit Health Heatmap */}
          <UnitPaChartsSection
            report={report}
            targetPaPct={targetPaPct}
            statusFilter={statusFilter}
            groupFilter={groupFilter}
            onToggleStatusFilter={(code) =>
              setStatusFilter((prev) => (prev === code ? 'ALL' : code))
            }
            onResetStatusFilter={() => setStatusFilter('ALL')}
            onSelectUnit={(unitCode) => setDetailUnitCode(unitCode)}
          />

          {/* Main Unit PA Table Section */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Daftar PA Per Unit ({filteredRows.length} / {report.totalFleetCount} Unit)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Klik baris unit untuk melihat rincian riwayat jam BD dan statusnya pada periode terpilih
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Search Unit */}
            <div className="relative flex-1 sm:flex-initial min-w-[170px]">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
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
                  onClick={() => setGroupFilter(grp)}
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
              onChange={(e) => setConditionFilter(e.target.value as UnitConditionFilter)}
              aria-label="Filter kondisi PA"
              className="min-h-[38px] md:min-h-[32px] px-2.5 py-1 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              <option value="ALL">Semua Kondisi</option>
              <option value="HAS_BD">Ada Kejadian BD</option>
              <option value="PERFECT_100">100% Tanpa BD</option>
              <option value="CURRENTLY_BD">Sedang BD Sekarang</option>
            </select>

            {/* Sort Selector */}
            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as UnitSortMode)}
              aria-label="Urutkan unit"
              className="min-h-[38px] md:min-h-[32px] px-2.5 py-1 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              <option value="PA_ASC">Urut: PA Terendah</option>
              <option value="PA_DESC">Urut: PA Tertinggi</option>
              <option value="BD_DESC">Urut: Jam BD Terlama</option>
              <option value="UNIT_ASC">Urut: Kode Unit A–Z</option>
            </select>

            {hasActiveTableFilters && (
              <button
                type="button"
                onClick={resetTableFilters}
                className="inline-flex items-center gap-1 min-h-[38px] md:min-h-[32px] px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-md cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {/* Active Status Filter Notice */}
        {statusFilter !== 'ALL' && (
          <div className="px-4 py-2 bg-blue-50/70 dark:bg-blue-950/30 border-b border-blue-200 dark:border-blue-900 flex items-center justify-between gap-2 text-xs">
            <span className="text-blue-900 dark:text-blue-200">
              Menyaring unit dengan jam BD pada status{' '}
              <strong className="font-mono">{formatBdStatus(statusFilter)}</strong>
            </span>
            <button
              type="button"
              onClick={() => setStatusFilter('ALL')}
              className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
            >
              Tampilkan Semua Status
            </button>
          </div>
        )}

        {filteredRows.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Tidak ada unit yang sesuai dengan filter.
            </p>
            {hasActiveTableFilters && (
              <button
                type="button"
                onClick={resetTableFilters}
                className="px-3 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 rounded-md cursor-pointer"
              >
                Reset Filter
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto ops-scroll">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-slate-600 dark:text-slate-400 font-semibold">
                    <th className="py-2.5 px-3 w-10 text-center">No</th>
                    <th className="py-2.5 px-3">Kode Unit</th>
                    <th className="py-2.5 px-3">Grup</th>
                    <th className="py-2.5 px-3">Status Saat Ini</th>
                    <th className="py-2.5 px-3 text-right">Jam Periode</th>
                    <th className="py-2.5 px-3 text-right">Jam Ready</th>
                    <th className="py-2.5 px-3 text-right">Jam BD</th>
                    <th className="py-2.5 px-3 text-right w-36">PA (%)</th>
                    <th className="py-2.5 px-3 text-right">Kejadian</th>
                    <th className="py-2.5 px-3 text-right">MTTR</th>
                    <th className="py-2.5 px-3 text-right">MTBF</th>
                    <th className="py-2.5 px-3 min-w-[220px]">Rincian Status &amp; Jam BD</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredRows.map((row, idx) => {
                    const paTone = getPaTextTone(row.paPct, targetPaPct);
                    const barTone = getPaBarTone(row.paPct, targetPaPct);
                    return (
                      <tr
                        key={row.unitCode}
                        onClick={() => setDetailUnitCode(row.unitCode)}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                      >
                        <td className="py-2.5 px-3 text-center font-mono tabular-nums text-slate-400 dark:text-slate-500">
                          {idx + 1}
                        </td>
                        <td className="py-2.5 px-3 font-mono font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {row.unitCode}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {row.fleetGroup}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {row.currentState === 'BD' && row.activeBdStatus ? (
                            <span className="font-medium text-red-700 dark:text-red-400 font-mono">
                              BD · {row.activeBdStatus}
                            </span>
                          ) : (
                            <span className="font-medium text-emerald-700 dark:text-emerald-400">
                              Running
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {formatHoursDecimalId(row.periodMinutes)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                          {formatHoursDecimalId(row.readyMinutes)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {row.bdMinutes > 0 ? (
                            <span className="font-semibold text-red-700 dark:text-red-400">
                              {formatDurationId(row.bdMinutes)}{' '}
                              <span className="font-normal text-slate-500 dark:text-slate-400">
                                ({formatHoursDecimalId(row.bdMinutes)})
                              </span>
                            </span>
                          ) : (
                            <span className="text-slate-400 dark:text-slate-500">0m</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          <div className="flex items-center justify-end gap-2">
                            <div className="w-16 h-1.5 bg-slate-100 dark:bg-slate-800 rounded-sm overflow-hidden">
                              <div
                                className={`h-full ${barTone}`}
                                style={{
                                  width: `${Math.min(100, Math.max(0, row.paPct))}%`,
                                }}
                              />
                            </div>
                            <span className={`font-bold w-12 text-right ${paTone}`}>
                              {row.paPct.toFixed(1)}%
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {row.bdEventCount}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {row.mttrMinutes !== null ? formatDurationId(row.mttrMinutes) : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {row.mtbfMinutes !== null ? formatDurationId(row.mtbfMinutes) : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                          {row.statusSlices.length > 0 ? (
                            <div className="font-mono text-[11px] tabular-nums space-y-0.5">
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
                                <div className="text-red-700 dark:text-red-400">
                                  Waiting Part: {formatDurationId(row.waitingPartMinutes)}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400 dark:text-slate-500">
                              Tidak ada BD
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
              {filteredRows.map((row) => {
                const paTone = getPaTextTone(row.paPct, targetPaPct);
                const barTone = getPaBarTone(row.paPct, targetPaPct);
                return (
                  <button
                    key={row.unitCode}
                    type="button"
                    onClick={() => setDetailUnitCode(row.unitCode)}
                    className="w-full text-left p-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer block"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <div>
                        <span className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
                          {row.unitCode}
                        </span>
                        <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">
                          {row.fleetGroup} ·{' '}
                          <span
                            className={
                              row.currentState === 'BD'
                                ? 'text-red-700 dark:text-red-400 font-medium'
                                : 'text-emerald-700 dark:text-emerald-400 font-medium'
                            }
                          >
                            {row.currentState === 'BD' && row.activeBdStatus
                              ? `BD (${row.activeBdStatus})`
                              : 'Running'}
                          </span>
                        </span>
                      </div>
                      <span className={`font-mono text-base font-bold tabular-nums ${paTone}`}>
                        {row.paPct.toFixed(1)}%
                      </span>
                    </div>

                    <div className="mt-2 h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-sm overflow-hidden">
                      <div
                        className={`h-full ${barTone}`}
                        style={{ width: `${Math.min(100, Math.max(0, row.paPct))}%` }}
                      />
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      <span>Ready {formatHoursDecimalId(row.readyMinutes)}</span>
                      <span
                        className={
                          row.bdMinutes > 0
                            ? 'text-red-700 dark:text-red-400 font-semibold'
                            : ''
                        }
                      >
                        BD {row.bdMinutes > 0 ? formatDurationId(row.bdMinutes) : '0m'}
                      </span>
                      <span>{row.bdEventCount} kejadian</span>
                      {row.mttrMinutes !== null && (
                        <span>MTTR {formatDurationId(row.mttrMinutes)}</span>
                      )}
                      {row.mtbfMinutes !== null && (
                        <span>MTBF {formatDurationId(row.mtbfMinutes)}</span>
                      )}
                    </div>

                    {row.statusSlices.length > 0 && (
                      <p className="mt-1.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {row.statusSlices
                          .map((s) => `${s.status}: ${formatDurationId(s.minutes)}`)
                          .join(' · ')}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          </>
        )}
      </section>
        </>
      )}

      {/* Unit Event Detail Modal */}
      {detailRow && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Detail PA Unit ${detailRow.unitCode}`}
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 font-mono">
                  {detailRow.unitCode} · PA {detailRow.paPct.toFixed(1)}%
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {report.windowLabel} · Ready {formatHoursDecimalId(detailRow.readyMinutes)} · BD{' '}
                  {formatDurationId(detailRow.bdMinutes)} ({formatHoursDecimalId(detailRow.bdMinutes)})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailUnitCode(null)}
                aria-label="Tutup detail unit"
                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto ops-scroll space-y-3">
              {detailRow.statusSlices.length > 0 && (
                <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3 bg-slate-50/70 dark:bg-slate-800/40">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                    Ringkasan Durasi per Status BD pada Periode Ini
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    {detailRow.statusSlices.map((s) => (
                      <div
                        key={s.status}
                        className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded px-2.5 py-1.5"
                      >
                        <span className="font-mono font-medium text-slate-800 dark:text-slate-200 truncate">
                          {s.status} · {BD_STATUS_LABELS[s.status]}
                        </span>
                        <span className="font-mono font-bold tabular-nums text-red-700 dark:text-red-400 shrink-0">
                          {formatDurationId(s.minutes)} ({s.events}x)
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {detailRow.events.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-md">
                  Unit ini tidak memiliki catatan breakdown pada periode yang dipilih (100.0% PA).
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md">
                  {detailRow.events.map((ev) => (
                    <div key={ev.id} className="p-3 space-y-1 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          {formatBdStatus(ev.status)}
                        </div>
                        <div className="font-mono font-bold tabular-nums text-red-700 dark:text-red-400 flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            {formatDurationId(ev.overlapMinutes)} di periode (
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
                        Irisan di periode: {formatMsTimeId(ev.overlapStartMs)} –{' '}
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
            </div>
          </div>
        </div>
      )}

      {/* Printable / PDF / PNG Export Modal rendered via Portal outside .no-print main */}
      {printModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="print-modal-root fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-label={
              viewMode === 'MATRIX'
                ? 'Pratinjau Cetak Laporan Matriks PA Daily'
                : 'Pratinjau Cetak Laporan PA Per Unit'
            }
          >
            <div
              className={`print-sheet-wrapper bg-white text-slate-900 rounded-lg ${
                viewMode === 'MATRIX' ? 'max-w-6xl' : 'max-w-5xl'
              } w-full max-h-[92vh] flex flex-col overflow-hidden border border-slate-300`}
            >
              {/* Modal Toolbar */}
              <div className="no-print px-4 py-3 border-b border-slate-200 bg-slate-50 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      {viewMode === 'MATRIX'
                        ? 'Pratinjau Laporan Matriks PA Daily (A4 Landscape)'
                        : 'Pratinjau Laporan PA Per Unit & Distribusi Status BD'}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {viewMode === 'MATRIX'
                        ? `${matrixReport.rangeLabel} · ${filteredMatrixRows.length} unit × ${matrixReport.days.length} hari`
                        : `${report.windowLabel} · ${filteredRows.length} unit ditampilkan`}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={exportingPdf || exportingPng}
                      onClick={() => void handleDownloadPdf()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer disabled:opacity-60"
                    >
                      <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {pdfProgress ??
                          (viewMode === 'MATRIX'
                            ? 'Unduh PDF (Landscape)'
                            : 'Unduh PDF (A4)')}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={exportingPng || exportingPdf}
                      onClick={() => void handleDownloadPng()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-800 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md cursor-pointer disabled:opacity-60"
                    >
                      <ImageDown className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {pngProgress ??
                          (viewMode === 'MATRIX'
                            ? 'Unduh PNG (Landscape)'
                            : 'Unduh PNG (A4)')}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Cetak / Print</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPrintModalOpen(false)}
                      aria-label="Tutup pratinjau cetak"
                      className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-200 rounded-md cursor-pointer"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {viewMode === 'SUMMARY' && (
                  <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-200 text-xs text-slate-700">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={includeHeatmapInPrint}
                        onChange={(e) => setIncludeHeatmapInPrint(e.target.checked)}
                        className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                      />
                      <span>Sertakan Peta Kesehatan {report.totalFleetCount} Unit</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={includeEventLogsInPrint}
                        onChange={(e) => setIncludeEventLogsInPrint(e.target.checked)}
                        className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                      />
                      <span>Sertakan Rincian Log Kejadian BD Per Unit</span>
                    </label>
                  </div>
                )}
              </div>

              {pngError && (
                <div className="no-print px-4 py-2 bg-red-50 border-b border-red-200 text-xs text-red-800">
                  {pngError}
                </div>
              )}

              {/* Printable Sheet Content */}
              <div className="overflow-y-auto p-6 bg-white text-slate-900">
                {viewMode === 'MATRIX' ? (
                  <UnitPaMatrixPrintSheet
                    ref={printSheetRef}
                    matrix={matrixReport}
                    preBracketRows={preBracketMatrixRows}
                    filteredRows={filteredMatrixRows}
                    paBracketFilter={paBracketFilter}
                    targetPaPct={targetPaPct}
                    activeFilterSummaryText={activeFilterSummaryText}
                  />
                ) : (
                  <UnitPaPrintSheet
                    ref={printSheetRef}
                    report={report}
                    filteredRows={filteredRows}
                    targetPaPct={targetPaPct}
                    activePrintStatuses={activePrintStatuses}
                    activeFilterSummaryText={activeFilterSummaryText}
                    includeHeatmap={includeHeatmapInPrint}
                    includeEventLogs={includeEventLogsInPrint}
                  />
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
