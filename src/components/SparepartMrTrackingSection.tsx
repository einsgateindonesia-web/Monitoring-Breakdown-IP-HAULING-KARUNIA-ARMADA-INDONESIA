import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ClipboardPaste,
  Copy,
  FileText,
  PackageCheck,
  Plus,
  Search,
  Trash2,
  Wrench,
} from 'lucide-react';
import {
  BD_STATUS_LABELS,
  getPartLineStatusTone,
  PART_LINE_STATUS_SUGGESTIONS,
} from '../data/initialUnits';
import { BreakdownRecord, PartProcurementLine } from '../types/fleet';
import {
  buildSparepartWhatsappReport,
  computeBdTimeSplit,
  formatDurationId,
  getAgingSeverity,
  getEffectivePartLines,
  getNonEmptyPartLines,
  parseBulkExcelPartRows,
} from '../utils/fleetUtils';

interface SparepartMrTrackingSectionProps {
  bdRecords: BreakdownRecord[];
  onUpdateBd: (
    id: string,
    patch: Partial<
      Pick<
        BreakdownRecord,
        | 'jamBd'
        | 'lokasi'
        | 'mrNumbers'
        | 'prNumber'
        | 'poNumber'
        | 'partName'
        | 'partLines'
        | 'keterangan'
        | 'status'
        | 'picMekanik'
        | 'etr'
        | 'partStatus'
        | 'partNote'
      >
    >
  ) => void;
  onOpenWaitingPartPdf?: () => void;
  onBackToBoard?: () => void;
  readOnly?: boolean;
}

type LineFilter = 'ALL' | 'B1_NO_MR' | 'WAIT_PO_PR' | 'READY_STOCK';

function makeStarterRow(rec: BreakdownRecord): PartProcurementLine {
  return {
    id: `pl-${rec.id}-0`,
    item: rec.partName?.trim() || '',
    mr: '',
    prPo: '',
    status: '',
  };
}

export function SparepartMrTrackingSection({
  bdRecords,
  onUpdateBd,
  onOpenWaitingPartPdf,
  onBackToBoard,
  readOnly = false,
}: SparepartMrTrackingSectionProps) {
  const [search, setSearch] = useState('');
  const [lineFilter, setLineFilter] = useState<LineFilter>('ALL');
  const [copiedPartWa, setCopiedPartWa] = useState(false);
  const [pasteOpenForId, setPasteOpenForId] = useState<string | null>(null);
  const [pasteBuffer, setPasteBuffer] = useState('');
  const [pasteError, setPasteError] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);

  const trackedRecords = useMemo(
    () =>
      bdRecords.filter(
        (rec) =>
          rec.status === 'B1' ||
          getNonEmptyPartLines(rec).length > 0 ||
          Boolean(rec.partNote?.trim())
      ),
    [bdRecords]
  );

  const summary = useMemo(() => {
    const totalUnits = trackedRecords.length;
    const totalLineCount = trackedRecords.reduce(
      (sum, rec) => sum + getNonEmptyPartLines(rec).filter((l) => l.mr.trim()).length,
      0
    );
    const b1MissingMr = trackedRecords.filter(
      (rec) =>
        rec.status === 'B1' &&
        getNonEmptyPartLines(rec).every((l) => l.mr.trim() === '')
    ).length;
    const readyCount = trackedRecords.filter((rec) =>
      getNonEmptyPartLines(rec).some((l) => {
        const s = l.status.toLowerCase();
        return s.includes('ready') || s.includes('stock') || s.includes('terpasang');
      })
    ).length;

    return { totalUnits, totalLineCount, b1MissingMr, readyCount };
  }, [trackedRecords]);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return trackedRecords.filter((rec) => {
      const lines = getNonEmptyPartLines(rec);
      const hasMr = lines.some((l) => l.mr.trim() !== '');

      if (lineFilter === 'B1_NO_MR') {
        if (!(rec.status === 'B1' && !hasMr)) return false;
      } else if (lineFilter === 'WAIT_PO_PR') {
        const hasWait = lines.some((l) => {
          const s = l.status.toLowerCase();
          return s.includes('wait') || s.includes('menunggu') || s.includes('tunggu');
        });
        if (!hasWait) return false;
      } else if (lineFilter === 'READY_STOCK') {
        const hasReady = lines.some((l) => {
          const s = l.status.toLowerCase();
          return s.includes('ready') || s.includes('stock') || s.includes('terpasang');
        });
        if (!hasReady) return false;
      }

      if (!q) return true;
      const lineBlob = lines
        .map((l) => `${l.item ?? ''} ${l.mr} ${l.prPo} ${l.status}`)
        .join(' ')
        .toLowerCase();
      return (
        rec.unitCode.toLowerCase().includes(q) ||
        lineBlob.includes(q) ||
        rec.keterangan.toLowerCase().includes(q) ||
        (rec.partNote ?? '').toLowerCase().includes(q) ||
        (rec.picMekanik ?? '').toLowerCase().includes(q)
      );
    });
  }, [trackedRecords, search, lineFilter]);

  const getRowsForRender = (rec: BreakdownRecord): PartProcurementLine[] => {
    const existing = getEffectivePartLines(rec);
    return existing.length > 0 ? existing : [makeStarterRow(rec)];
  };

  const handleUpdateLineCell = (
    rec: BreakdownRecord,
    rowIdx: number,
    field: keyof Omit<PartProcurementLine, 'id'>,
    value: string
  ) => {
    const current = getRowsForRender(rec).map((r) => ({ ...r }));
    const target = current[rowIdx];
    if (!target) return;
    current[rowIdx] = {
      ...target,
      [field]: field === 'mr' ? value.toUpperCase() : value,
    };
    onUpdateBd(rec.id, { partLines: current });
  };

  const handleAddRow = (rec: BreakdownRecord) => {
    const current = getRowsForRender(rec).map((r) => ({ ...r }));
    current.push({
      id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      item: '',
      mr: '',
      prPo: '',
      status: '',
    });
    onUpdateBd(rec.id, { partLines: current });
  };

  const handleDeleteRow = (rec: BreakdownRecord, rowIdx: number) => {
    const current = getRowsForRender(rec).filter((_, idx) => idx !== rowIdx);
    onUpdateBd(rec.id, { partLines: current });
  };

  const handleApplyPaste = (rec: BreakdownRecord, mode: 'append' | 'replace') => {
    const parsed = parseBulkExcelPartRows(pasteBuffer);
    if (parsed.length === 0) {
      setPasteError('Baris kosong / format tidak terbaca. Tempel baris Item | MR | PR / PO | Status dari Excel.');
      return;
    }
    const existingNonEmpty = getNonEmptyPartLines(rec);
    const nextLines =
      mode === 'replace' || existingNonEmpty.length === 0
        ? parsed
        : [...existingNonEmpty, ...parsed];
    onUpdateBd(rec.id, { partLines: nextLines });
    setPasteOpenForId(null);
    setPasteBuffer('');
    setPasteError('');
  };

  const handleCopyPartWa = async () => {
    const text = buildSparepartWhatsappReport(bdRecords);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedPartWa(true);
      setTimeout(() => setCopiedPartWa(false), 2200);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <section
      aria-label="Tracking Sparepart dan Item MR PR PO Status"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden"
    >
      <datalist id="tracking-part-line-status-suggestions">
        {PART_LINE_STATUS_SUGGESTIONS.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>

      {/* Header */}
      <div className="px-3.5 sm:px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div>
          <div className="flex items-center gap-2">
            <PackageCheck className="w-4 h-4 text-red-700 dark:text-red-400 shrink-0" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Tracking Sparepart &amp; Waiting Part · MR · PR / PO · Status
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {readOnly ? (
              <>Daftar multi-baris per unit BD sesuai urutan <strong>MR → PR / PO → Status</strong> (mode hanya lihat).</>
            ) : (
              <>Daftar multi-baris per unit BD sesuai urutan <strong>MR → PR / PO → Status</strong> (bisa tambah baris atau tempel langsung dari Excel).</>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenWaitingPartPdf && (
            <button
              type="button"
              onClick={onOpenWaitingPartPdf}
              className="min-h-[38px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 dark:bg-red-600 dark:hover:bg-red-700 rounded-md cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Export PDF / PNG Waiting Part</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleCopyPartWa()}
            disabled={trackedRecords.length === 0}
            className="min-h-[38px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer whitespace-nowrap shrink-0"
          >
            {copiedPartWa ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span className="text-emerald-700 dark:text-emerald-300">Ringkasan Part Tersalin</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                <span>Salin WA Part / MR</span>
              </>
            )}
          </button>

          {onBackToBoard && (
            <button
              type="button"
              onClick={onBackToBoard}
              className="min-h-[38px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
              <span>Board</span>
            </button>
          )}
        </div>
      </div>

      {/* 4-Metric Mini KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-slate-200 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-800">
        <div className="bg-white dark:bg-slate-900 px-3.5 py-2.5">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Unit Terkait Part/MR</p>
          <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
            {summary.totalUnits}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 px-3.5 py-2.5">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Total Baris MR Aktif</p>
          <p className="text-lg font-bold font-mono tabular-nums text-blue-700 dark:text-blue-400 mt-0.5">
            {summary.totalLineCount}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 px-3.5 py-2.5">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">B1 Belum Ada MR</p>
          <p
            className={`text-lg font-bold font-mono tabular-nums mt-0.5 ${
              summary.b1MissingMr > 0 ? 'text-red-700 dark:text-red-400' : 'text-slate-900 dark:text-slate-100'
            }`}
          >
            {summary.b1MissingMr}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 px-3.5 py-2.5">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Unit Ada Part Ready / Stock</p>
          <p className="text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
            {summary.readyCount}
          </p>
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="px-3.5 sm:px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="relative flex-1 sm:max-w-xs">
          <Search
            className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari unit, MR, PR/PO, status..."
            aria-label="Filter tracking part"
            className="w-full pl-8 pr-3 py-2 md:py-1 text-sm md:text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>

        <div className="flex items-center gap-2 text-xs">
          <label htmlFor="part-status-filter" className="text-slate-500 dark:text-slate-400 shrink-0">
            Filter Baris:
          </label>
          <select
            id="part-status-filter"
            value={lineFilter}
            onChange={(e) => setLineFilter(e.target.value as LineFilter)}
            className="flex-1 sm:flex-initial px-2.5 py-2 md:px-2 md:py-1 text-sm md:text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="ALL" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Semua ({trackedRecords.length})</option>
            <option value="B1_NO_MR" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">B1 Belum Ada MR ({summary.b1MissingMr})</option>
            <option value="WAIT_PO_PR" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Status Wait PO / PR</option>
            <option value="READY_STOCK" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Status Ready / Stock</option>
          </select>
        </div>
      </div>

      {/* Empty State */}
      {filteredRecords.length === 0 ? (
        <div className="py-10 px-4 text-center">
          <div className="max-w-sm mx-auto space-y-1.5">
            <div className="w-9 h-9 mx-auto rounded-md bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-400">
              <Wrench className="w-4 h-4" aria-hidden="true" />
            </div>
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              {trackedRecords.length === 0
                ? 'Belum ada unit BD waiting part atau nomor MR aktif'
                : 'Tidak ada data part/MR yang cocok dengan filter'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {trackedRecords.length === 0
                ? 'Unit dengan status B1 atau yang diisi Nomor MR/PR/PO akan otomatis muncul di sini.'
                : 'Ubah kata kunci pencarian atau pilih filter Semua.'}
            </p>
          </div>
        </div>
      ) : (
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {filteredRecords.map((rec, unitIdx) => {
            const rows = getRowsForRender(rec);
            const hasAnyMr = rows.some((r) => r.mr.trim() !== '');
            const missingMrAlert = rec.status === 'B1' && !hasAnyMr;
            const split = computeBdTimeSplit(rec, nowMs);
            const severity = getAgingSeverity(split.totalMinutes);
            const isPasteOpen = pasteOpenForId === rec.id;

            return (
              <div key={rec.id} className="bg-white dark:bg-slate-900">
                {/* Unit Header Strip (matches "3. PMVV166" style) */}
                <div className="px-3.5 sm:px-4 py-2.5 bg-slate-50/90 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
                    <span className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100">
                      {unitIdx + 1}. {rec.unitCode}
                    </span>
                    <span className="text-xs font-mono font-semibold text-red-700 dark:text-red-400">
                      {rec.status}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {BD_STATUS_LABELS[rec.status]}
                    </span>
                    {missingMrAlert && (
                      <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900 rounded">
                        Belum ada MR
                      </span>
                    )}
                    <span
                      className={`px-1.5 py-0.5 text-[11px] font-mono tabular-nums rounded border ${
                        severity === 'critical'
                          ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border-red-200 dark:border-red-900 font-semibold'
                          : severity === 'warning'
                          ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-900 font-medium'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      Total {formatDurationId(split.totalMinutes)}
                    </span>
                    {(split.waitingPartMinutes > 0 || split.isWaitingNow) && (
                      <span className="text-[11px] font-mono tabular-nums text-amber-800 dark:text-amber-300">
                        Part: <strong>{formatDurationId(split.waitingPartMinutes)}</strong> · Kerja:{' '}
                        <strong className="text-slate-800 dark:text-slate-200">
                          {formatDurationId(split.activeRepairMinutes)}
                        </strong>
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {readOnly ? (
                      rec.partNote?.trim() ? (
                        <span className="px-2.5 py-1 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200">
                          {rec.partNote.trim()}
                        </span>
                      ) : null
                    ) : (
                      <>
                        <input
                          type="text"
                          value={rec.partNote ?? ''}
                          aria-label={`Catatan part ${rec.unitCode}`}
                          placeholder="Catatan / ETA unit..."
                          onChange={(e) => onUpdateBd(rec.id, { partNote: e.target.value })}
                          className="w-full sm:w-48 px-2.5 py-1 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                        />
                        <button
                          type="button"
                          onClick={() => handleAddRow(rec)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-md cursor-pointer whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Tambah Baris</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPasteOpenForId((prev) => (prev === rec.id ? null : rec.id));
                            setPasteBuffer('');
                            setPasteError('');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 border border-blue-200 dark:border-blue-800 rounded-md cursor-pointer whitespace-nowrap"
                        >
                          <ClipboardPaste className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Tempel Excel</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Optional Bulk Paste Panel for this Unit */}
                {!readOnly && isPasteOpen && (
                  <div className="px-3.5 sm:px-4 py-3 bg-blue-50/40 dark:bg-blue-950/30 border-b border-blue-200 dark:border-blue-900 space-y-2">
                    <p className="text-[11px] text-slate-700 dark:text-slate-300">
                      Tempel baris langsung dari Excel untuk <strong>{rec.unitCode}</strong> (urutan kolom: <strong>MR | PR / PO | Status</strong>):
                    </p>
                    <textarea
                      rows={4}
                      value={pasteBuffer}
                      onChange={(e) => setPasteBuffer(e.target.value)}
                      placeholder={`MR13260002012\tPR1326001077\tWAIT PO\nMR13260002012\tPR1326001078 > PO1326110116 (EDJS)\tPart Ready EDJS Site`}
                      className="w-full px-2.5 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                    {pasteError && (
                      <p className="text-xs text-red-600 dark:text-red-400 font-medium">{pasteError}</p>
                    )}
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setPasteOpenForId(null)}
                        className="px-2.5 py-1 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                      >
                        Tutup
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyPaste(rec, 'append')}
                        className="px-3 py-1 text-xs font-semibold text-blue-800 dark:text-blue-200 bg-white dark:bg-slate-900 hover:bg-blue-50 dark:hover:bg-blue-950/50 border border-blue-300 dark:border-blue-800 rounded-md cursor-pointer"
                      >
                        Tambahkan Baris
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyPaste(rec, 'replace')}
                        className="px-3 py-1 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer"
                      >
                        Ganti Semua Baris {rec.unitCode}
                      </button>
                    </div>
                  </div>
                )}

                {/* Mobile Rows (< md) */}
                <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                  {rows.map((row, rowIdx) => {
                    const tone = getPartLineStatusTone(row.status);
                    return (
                      <div key={row.id} className="px-3.5 py-2.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500">
                            Baris #{rowIdx + 1}
                          </span>
                          {!readOnly && (
                            <button
                              type="button"
                              onClick={() => handleDeleteRow(rec, rowIdx)}
                              aria-label={`Hapus baris ${rowIdx + 1} ${rec.unitCode}`}
                              className="p-1 text-slate-400 hover:text-red-700 dark:hover:text-red-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                            MR
                          </label>
                          <input
                            type="text"
                            value={row.mr}
                            disabled={readOnly}
                            placeholder={readOnly ? '—' : 'MR...'}
                            onChange={(e) =>
                              handleUpdateLineCell(rec, rowIdx, 'mr', e.target.value)
                            }
                            className="w-full px-2.5 py-1.5 text-xs font-mono uppercase bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:border-blue-600 disabled:opacity-90 disabled:cursor-default"
                          />
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                              PR / PO
                            </label>
                            <input
                              type="text"
                              value={row.prPo}
                              disabled={readOnly}
                              placeholder={readOnly ? '—' : 'PR... > PO... / -'}
                              onChange={(e) =>
                                handleUpdateLineCell(rec, rowIdx, 'prPo', e.target.value)
                              }
                              className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:border-blue-600 disabled:opacity-90 disabled:cursor-default"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                              Status
                            </label>
                            <input
                              type="text"
                              list="tracking-part-line-status-suggestions"
                              value={row.status}
                              disabled={readOnly}
                              placeholder={readOnly ? '—' : 'WAIT PO / Ready...'}
                              onChange={(e) =>
                                handleUpdateLineCell(rec, rowIdx, 'status', e.target.value)
                              }
                              className={`w-full px-2.5 py-1.5 text-xs font-medium rounded border focus:outline-none focus:border-blue-600 disabled:opacity-95 disabled:cursor-default ${tone.bg} ${tone.text} ${tone.border}`}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Spreadsheet Table: MR | PR / PO | Status */}
                <div className="hidden md:block overflow-x-auto ops-scroll">
                  <table className="w-full text-left border-collapse min-w-[640px]">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        <th className="py-1.5 pl-4 pr-2.5 w-[24%] border-r border-slate-100 dark:border-slate-800">
                          MR
                        </th>
                        <th className="py-1.5 px-2.5 w-[42%] border-r border-slate-100 dark:border-slate-800">
                          PR / PO
                        </th>
                        <th className="py-1.5 px-2.5 w-[31%]">Status</th>
                        {!readOnly && <th className="py-1.5 pl-1 pr-3 w-8 text-right"></th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                      {rows.map((row, rowIdx) => {
                        const tone = getPartLineStatusTone(row.status);
                        return (
                          <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                            <td className="py-1 pl-4 pr-2 border-r border-slate-100 dark:border-slate-800">
                              <input
                                type="text"
                                value={row.mr}
                                disabled={readOnly}
                                aria-label={`MR ${rec.unitCode} baris ${rowIdx + 1}`}
                                placeholder={readOnly ? '—' : 'MR...'}
                                onChange={(e) =>
                                  handleUpdateLineCell(rec, rowIdx, 'mr', e.target.value)
                                }
                                className="w-full px-2 py-1 text-xs font-mono uppercase bg-transparent hover:bg-white dark:hover:bg-slate-950 focus:bg-white dark:focus:bg-slate-950 border border-transparent hover:border-slate-200 dark:hover:border-slate-700 focus:border-blue-600 rounded focus:outline-none text-slate-900 dark:text-slate-100 placeholder:normal-case placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-500 disabled:hover:bg-transparent disabled:hover:border-transparent disabled:cursor-default"
                              />
                            </td>
                            <td className="py-1 px-2 border-r border-slate-100 dark:border-slate-800">
                              <input
                                type="text"
                                value={row.prPo}
                                disabled={readOnly}
                                aria-label={`PR / PO ${rec.unitCode} baris ${rowIdx + 1}`}
                                placeholder={readOnly ? '—' : 'PR... > PO... / -'}
                                onChange={(e) =>
                                  handleUpdateLineCell(rec, rowIdx, 'prPo', e.target.value)
                                }
                                className="w-full px-2 py-1 text-xs font-mono bg-transparent hover:bg-white dark:hover:bg-slate-950 focus:bg-white dark:focus:bg-slate-950 border border-transparent hover:border-slate-200 dark:hover:border-slate-700 focus:border-blue-600 rounded focus:outline-none text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-500 disabled:hover:bg-transparent disabled:hover:border-transparent disabled:cursor-default"
                              />
                            </td>
                            <td className="py-1 px-2">
                              <input
                                type="text"
                                list="tracking-part-line-status-suggestions"
                                value={row.status}
                                disabled={readOnly}
                                aria-label={`Status ${rec.unitCode} baris ${rowIdx + 1}`}
                                placeholder={readOnly ? '—' : 'WAIT PO / Ready...'}
                                onChange={(e) =>
                                  handleUpdateLineCell(rec, rowIdx, 'status', e.target.value)
                                }
                                className={`w-full px-2 py-1 text-xs font-medium rounded border focus:outline-none focus:ring-1 focus:ring-blue-600 disabled:cursor-default ${tone.bg} ${tone.text} ${tone.border}`}
                              />
                            </td>
                            {!readOnly && (
                              <td className="py-1 pl-1 pr-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteRow(rec, rowIdx)}
                                  title="Hapus baris ini"
                                  aria-label={`Hapus baris ${rowIdx + 1} ${rec.unitCode}`}
                                  className="p-1 text-slate-400 hover:text-red-700 dark:hover:text-red-400 rounded cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
