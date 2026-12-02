import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ClipboardPaste,
  Copy,
  Download,
  PackageSearch,
  Plus,
  Search,
  Trash2,
  Truck,
} from 'lucide-react';
import {
  getPartLineStatusTone,
  PART_LINE_STATUS_SUGGESTIONS,
} from '../data/initialUnits';
import {
  BreakdownRecord,
  PartProcurementLine,
  ScmPartTrackingRecord,
} from '../types/fleet';
import {
  buildScmWhatsappReport,
  computeBdTimeSplit,
  exportScmTrackingCsv,
  formatDurationId,
  formatReadableDateId,
  getAgingSeverity,
  getEffectiveScmLines,
  getNonEmptyPartLines,
  parseBulkScmExcelRows,
} from '../utils/fleetUtils';

interface ScmTrackingViewProps {
  bdRecords: BreakdownRecord[];
  scmTrackingMap: Record<string, ScmPartTrackingRecord>;
  isScmOnly: boolean;
  onSaveScmUnit: (
    bd: BreakdownRecord,
    lines: PartProcurementLine[],
    scmNote: string
  ) => void;
  onBackToBoard?: () => void;
  readOnly?: boolean;
}

type ScmFilter = 'ALL' | 'NO_MR' | 'WAIT_PR_PO' | 'WITH_VENDOR_ETA' | 'PART_READY';

const SCM_STATUS_SUGGESTIONS: string[] = Array.from(
  new Set([
    ...PART_LINE_STATUS_SUGGESTIONS,
    'On Process Vendor',
    'In Transit / Pengiriman',
    'Part Ready Site',
    'Partial Ready',
  ])
);

function makeEmptyScmRow(bdId: string, idx: number): PartProcurementLine {
  return {
    id: `scm-${bdId}-${Date.now()}-${idx}`,
    item: '',
    mr: '',
    prPo: '',
    status: '',
    vendor: '',
    eta: '',
  };
}

function getRowDisplayLines(
  rec: BreakdownRecord,
  scmRec?: ScmPartTrackingRecord
): PartProcurementLine[] {
  if (scmRec && Array.isArray(scmRec.lines)) {
    return scmRec.lines;
  }
  return getNonEmptyPartLines(rec);
}

function hasAnyRowContent(line: PartProcurementLine): boolean {
  return Boolean(
    line.item?.trim() ||
      line.mr.trim() ||
      line.prPo.trim() ||
      line.status.trim() ||
      line.vendor?.trim() ||
      line.eta?.trim()
  );
}

export function ScmTrackingView({
  bdRecords,
  scmTrackingMap,
  isScmOnly,
  onSaveScmUnit,
  onBackToBoard,
  readOnly = false,
}: ScmTrackingViewProps) {
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<ScmFilter>('ALL');
  const [copiedWa, setCopiedWa] = useState(false);
  const [pasteOpenForId, setPasteOpenForId] = useState<string | null>(null);
  const [pasteBuffer, setPasteBuffer] = useState('');
  const [pasteError, setPasteError] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);

  // Strictly BD units with status B1 only
  const b1Records = useMemo(
    () =>
      bdRecords
        .filter((rec) => rec.status === 'B1')
        .sort((a, b) => {
          const aTime = `${a.tanggalBd} ${a.jamBd}`;
          const bTime = `${b.tanggalBd} ${b.jamBd}`;
          if (aTime !== bTime) return aTime < bTime ? -1 : 1;
          return a.unitCode.localeCompare(b.unitCode);
        }),
    [bdRecords]
  );

  const summary = useMemo(() => {
    let totalLines = 0;
    let missingMrUnits = 0;
    let readyUnits = 0;

    for (const rec of b1Records) {
      const lines = getEffectiveScmLines(rec, scmTrackingMap[rec.id]).filter(hasAnyRowContent);
      totalLines += lines.length;
      if (lines.every((l) => !l.mr.trim())) {
        missingMrUnits += 1;
      }
      if (
        lines.some((l) => {
          const s = l.status.toLowerCase();
          return s.includes('ready') || s.includes('stock') || s.includes('terpasang');
        })
      ) {
        readyUnits += 1;
      }
    }

    return {
      totalB1: b1Records.length,
      totalLines,
      missingMrUnits,
      readyUnits,
    };
  }, [b1Records, scmTrackingMap]);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return b1Records.filter((rec) => {
      const scmRec = scmTrackingMap[rec.id];
      const lines = getEffectiveScmLines(rec, scmRec).filter(hasAnyRowContent);
      const scmNote = scmRec?.scmNote ?? rec.partNote ?? '';

      if (filterMode === 'NO_MR') {
        if (!lines.every((l) => !l.mr.trim())) return false;
      } else if (filterMode === 'WAIT_PR_PO') {
        const hasWait = lines.some((l) => {
          const s = l.status.toLowerCase();
          return s.includes('wait') || s.includes('pr') || (l.mr.trim() && !l.prPo.trim());
        });
        if (!hasWait) return false;
      } else if (filterMode === 'WITH_VENDOR_ETA') {
        const hasVendorOrEta = lines.some((l) => Boolean(l.vendor?.trim() || l.eta?.trim()));
        if (!hasVendorOrEta) return false;
      } else if (filterMode === 'PART_READY') {
        const hasReady = lines.some((l) => {
          const s = l.status.toLowerCase();
          return s.includes('ready') || s.includes('stock') || s.includes('terpasang');
        });
        if (!hasReady) return false;
      }

      if (!q) return true;
      const linesText = lines
        .map((l) =>
          [l.item, l.mr, l.prPo, l.status, l.vendor, l.eta].filter(Boolean).join(' ')
        )
        .join(' ');
      const haystack = `${rec.unitCode} ${rec.fleetGroup} ${rec.lokasi} ${rec.keterangan} ${scmNote} ${linesText}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [b1Records, scmTrackingMap, filterMode, search]);

  const handleCopyScmWa = async () => {
    const text = buildScmWhatsappReport(b1Records, scmTrackingMap);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedWa(true);
      setTimeout(() => setCopiedWa(false), 2200);
    } catch {
      // Fallback ignored
    }
  };

  const commitLines = (
    rec: BreakdownRecord,
    nextLines: PartProcurementLine[],
    overrideNote?: string
  ) => {
    const currentNote =
      overrideNote !== undefined
        ? overrideNote
        : scmTrackingMap[rec.id]?.scmNote ?? rec.partNote ?? '';
    onSaveScmUnit(rec, nextLines, currentNote);
  };

  const handleFieldChange = (
    rec: BreakdownRecord,
    rowIndex: number,
    field: 'item' | 'mr' | 'prPo' | 'status' | 'vendor' | 'eta',
    rawValue: string
  ) => {
    const scmRec = scmTrackingMap[rec.id];
    const currentRows = getRowDisplayLines(rec, scmRec);
    const working =
      currentRows.length > 0 ? [...currentRows] : [makeEmptyScmRow(rec.id, 0)];
    const target = working[rowIndex] ?? makeEmptyScmRow(rec.id, rowIndex);
    const nextVal = field === 'mr' ? rawValue.toUpperCase() : rawValue;
    working[rowIndex] = { ...target, [field]: nextVal };
    commitLines(rec, working);
  };

  const handleAddRow = (rec: BreakdownRecord) => {
    const scmRec = scmTrackingMap[rec.id];
    const currentRows = getRowDisplayLines(rec, scmRec);
    const nextRows =
      currentRows.length === 0
        ? [makeEmptyScmRow(rec.id, 0), makeEmptyScmRow(rec.id, 1)]
        : [...currentRows, makeEmptyScmRow(rec.id, currentRows.length)];
    commitLines(rec, nextRows);
  };

  const handleRemoveRow = (rec: BreakdownRecord, rowIndex: number) => {
    const scmRec = scmTrackingMap[rec.id];
    const currentRows = getRowDisplayLines(rec, scmRec);
    const nextRows = currentRows.filter((_, idx) => idx !== rowIndex);
    commitLines(rec, nextRows);
  };

  const handleNoteChange = (rec: BreakdownRecord, nextNote: string) => {
    const scmRec = scmTrackingMap[rec.id];
    const currentRows = getRowDisplayLines(rec, scmRec);
    onSaveScmUnit(rec, currentRows, nextNote);
  };

  const handleApplyPaste = (rec: BreakdownRecord) => {
    const parsed = parseBulkScmExcelRows(pasteBuffer);
    if (parsed.length === 0) {
      setPasteError(
        'Tempel minimal 1 baris data (Nama Item | MR | PR/PO | Status | Vendor | ETA).'
      );
      return;
    }
    const existing = getRowDisplayLines(rec, scmTrackingMap[rec.id]).filter(hasAnyRowContent);
    commitLines(rec, [...existing, ...parsed]);
    setPasteBuffer('');
    setPasteError('');
    setPasteOpenForId(null);
  };

  return (
    <section className="space-y-4">
      <datalist id="scm-part-status-options">
        {SCM_STATUS_SUGGESTIONS.map((opt) => (
          <option key={opt} value={opt} />
        ))}
      </datalist>

      {/* Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xs px-4 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {!isScmOnly && onBackToBoard && (
              <button
                type="button"
                onClick={onBackToBoard}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Board</span>
              </button>
            )}
            <Truck className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" aria-hidden="true" />
            <h1 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
              ROLE SCM — Tracking Part Unit BD Status B1
            </h1>
            <span className="px-2 py-0.5 text-[11px] font-bold bg-red-100 dark:bg-red-950/70 text-red-800 dark:text-red-300 border border-red-200/60 dark:border-red-900 rounded tabular-nums">
              {b1Records.length} Unit B1
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {readOnly ? (
              <>Menampilkan khusus unit breakdown berstatus <strong>B1 (Waiting Part)</strong> beserta Nama Item/Part, MR, PR/PO, Status Part, Vendor, ETA, dan Catatan SCM (mode hanya lihat).</>
            ) : (
              <>Menampilkan khusus unit breakdown berstatus <strong>B1 (Waiting Part)</strong>. Tim SCM memperbarui Nama Item/Part, MR, PR/PO, Status Part, Vendor, Estimasi Tiba (ETA), dan Catatan SCM.</>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleCopyScmWa()}
            className={`inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded border transition-colors cursor-pointer whitespace-nowrap ${
              copiedWa
                ? 'bg-emerald-700 text-white border-emerald-700'
                : 'bg-blue-700 hover:bg-blue-800 text-white border-blue-700'
            }`}
          >
            {copiedWa ? (
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{copiedWa ? 'Laporan WA SCM Tersalin' : 'Salin WA SCM'}</span>
          </button>

          <button
            type="button"
            onClick={() => exportScmTrackingCsv(b1Records, scmTrackingMap)}
            className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" aria-hidden="true" />
            <span>Export CSV SCM</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md px-3.5 py-2.5">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block">
            Unit BD Status B1
          </span>
          <span className="text-xl font-bold text-red-700 dark:text-red-400 tabular-nums">
            {summary.totalB1}
          </span>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md px-3.5 py-2.5">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block">
            Total Baris Item / MR
          </span>
          <span className="text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {summary.totalLines}
          </span>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md px-3.5 py-2.5">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block">
            B1 Belum Ada MR
          </span>
          <span className="text-xl font-bold text-amber-700 dark:text-amber-400 tabular-nums">
            {summary.missingMrUnits}
          </span>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md px-3.5 py-2.5">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block">
            Unit Part Ready / Terpasang
          </span>
          <span className="text-xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
            {summary.readyUnits}
          </span>
        </div>
      </div>

      {/* Search & Filter */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xs px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['ALL', 'Semua B1'],
              ['NO_MR', 'Belum Ada MR'],
              ['WAIT_PR_PO', 'Wait PR / PO'],
              ['WITH_VENDOR_ETA', 'Ada Vendor / ETA'],
              ['PART_READY', 'Part Ready'],
            ] as [ScmFilter, string][]
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => setFilterMode(mode)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
                filterMode === mode
                  ? 'bg-slate-900 dark:bg-blue-600 text-white border-slate-900 dark:border-blue-600'
                  : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search
            className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari unit, nama item, MR, PR/PO, vendor..."
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white dark:focus:bg-slate-900"
          />
        </div>
      </div>

      {/* Unit Cards */}
      {filteredRecords.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-8 text-center space-y-2">
          <PackageSearch className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" aria-hidden="true" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            {b1Records.length === 0
              ? 'Tidak ada unit breakdown berstatus B1 saat ini.'
              : 'Tidak ada unit B1 yang cocok dengan filter pencarian.'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Unit otomatis muncul di halaman ini saat status breakdown diinput atau diubah menjadi B1 (Waiting Part).
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredRecords.map((rec, unitIdx) => {
            const scmRec = scmTrackingMap[rec.id];
            const split = computeBdTimeSplit(rec, nowMs);
            const severity = getAgingSeverity(split.totalMinutes);
            const displayRows = getRowDisplayLines(rec, scmRec);
            const editableRows =
              displayRows.length > 0 ? displayRows : [makeEmptyScmRow(rec.id, 0)];
            const noteVal = scmRec?.scmNote ?? rec.partNote ?? '';
            const isPasteOpen = pasteOpenForId === rec.id;

            return (
              <div
                key={rec.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xs overflow-hidden"
              >
                {/* Read-only Operational Info Header */}
                <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-slate-400 dark:text-slate-500 tabular-nums">
                        {unitIdx + 1}.
                      </span>
                      <span className="text-sm font-bold text-slate-900 dark:text-slate-100 font-mono">
                        {rec.unitCode}
                      </span>
                      <span className="px-1.5 py-0.5 text-[10px] font-bold bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded">
                        {rec.fleetGroup}
                      </span>
                      <span className="px-2 py-0.5 text-[11px] font-bold bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-300 rounded">
                        B1 · Waiting Part
                      </span>
                      <span
                        className={`px-2 py-0.5 text-[11px] font-semibold rounded tabular-nums ${
                          severity === 'critical'
                            ? 'bg-red-700 text-white'
                            : severity === 'warning'
                            ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300'
                            : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        Aging BD: {formatDurationId(split.totalMinutes)}
                      </span>
                      {scmRec?.updatedByName && (
                        <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
                          Update SCM: {scmRec.updatedByName}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-600 dark:text-slate-400">
                      <span>
                        BD: <strong className="text-slate-800 dark:text-slate-200">{formatReadableDateId(rec.tanggalBd)} {rec.jamBd}</strong>
                      </span>
                      <span>
                        Lokasi: <strong className="text-slate-800 dark:text-slate-200">{rec.lokasi?.trim() || '-'}</strong>
                      </span>
                      {rec.picMekanik?.trim() && (
                        <span>
                          PIC: <strong className="text-slate-800 dark:text-slate-200">{rec.picMekanik.trim()}</strong>
                        </span>
                      )}
                      <span className="text-slate-700 dark:text-slate-300">
                        Problem: <strong className="text-slate-900 dark:text-slate-100">{rec.keterangan?.trim() || '-'}</strong>
                      </span>
                    </div>
                  </div>

                  {!readOnly && (
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setPasteError('');
                          setPasteBuffer('');
                          setPasteOpenForId(isPasteOpen ? null : rec.id);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded cursor-pointer whitespace-nowrap"
                      >
                        <ClipboardPaste className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                        <span>Paste Excel</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAddRow(rec)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Tambah Baris Part</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Paste Excel Drawer */}
                {!readOnly && isPasteOpen && (
                  <div className="px-4 py-3 bg-blue-50/70 dark:bg-blue-950/30 border-b border-blue-200 dark:border-blue-900/60 space-y-2">
                    <p className="text-xs font-semibold text-blue-950 dark:text-blue-200">
                      Tempel langsung dari Excel (format 6 kolom: Nama Item/Part | MR | PR/PO | Status Part | Vendor | ETA)
                    </p>
                    <textarea
                      rows={3}
                      value={pasteBuffer}
                      onChange={(e) => {
                        setPasteBuffer(e.target.value);
                        setPasteError('');
                      }}
                      placeholder={'Contoh (Tab/Excel):\nSeal Kit Cylinder\tMR13260002012\tPR1326001077 > PO1326110116\tIn Transit\tPT United Tractors\t30 Nov 14:00'}
                      className="w-full text-xs font-mono bg-white dark:bg-slate-950 border border-blue-300 dark:border-blue-800 rounded p-2 text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                    {pasteError && (
                      <p className="text-xs text-red-700 dark:text-red-400 font-medium">{pasteError}</p>
                    )}
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setPasteOpenForId(null)}
                        className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded cursor-pointer"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyPaste(rec)}
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded cursor-pointer"
                      >
                        Terapkan Baris
                      </button>
                    </div>
                  </div>
                )}

                {/* Editable SCM Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse min-w-[920px]">
                    <thead className="bg-slate-50/80 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="px-3 py-2 font-semibold w-10 text-center">No</th>
                        <th className="px-2.5 py-2 font-semibold min-w-[170px]">
                          Nama Item / Part
                        </th>
                        <th className="px-2.5 py-2 font-semibold min-w-[140px]">MR</th>
                        <th className="px-2.5 py-2 font-semibold min-w-[175px]">PR / PO</th>
                        <th className="px-2.5 py-2 font-semibold min-w-[165px]">
                          Status Part
                        </th>
                        <th className="px-2.5 py-2 font-semibold min-w-[150px]">Vendor</th>
                        <th className="px-2.5 py-2 font-semibold min-w-[145px]">
                          Estimasi Tiba (ETA)
                        </th>
                        {!readOnly && (
                          <th className="px-2.5 py-2 font-semibold w-12 text-center">
                            Hapus
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {editableRows.map((row, rowIdx) => {
                        const statusTone = getPartLineStatusTone(row.status);
                        return (
                          <tr key={row.id || `${rec.id}-${rowIdx}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                            <td className="px-3 py-2 text-center text-slate-400 dark:text-slate-500 font-medium tabular-nums">
                              {rowIdx + 1}
                            </td>
                            <td className="px-2 py-1.5">
                              <input
                                type="text"
                                value={row.item ?? ''}
                                disabled={readOnly}
                                onChange={(e) =>
                                  handleFieldChange(rec, rowIdx, 'item', e.target.value)
                                }
                                placeholder={readOnly ? '—' : 'Nama part / komponen...'}
                                maxLength={120}
                                className="w-full px-2 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:cursor-default"
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              <input
                                type="text"
                                value={row.mr}
                                disabled={readOnly}
                                onChange={(e) =>
                                  handleFieldChange(rec, rowIdx, 'mr', e.target.value)
                                }
                                placeholder={readOnly ? '—' : 'MR1326...'}
                                maxLength={60}
                                className="w-full px-2 py-1.5 text-xs font-mono uppercase bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100 placeholder:normal-case placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:cursor-default"
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              <input
                                type="text"
                                value={row.prPo}
                                disabled={readOnly}
                                onChange={(e) =>
                                  handleFieldChange(rec, rowIdx, 'prPo', e.target.value)
                                }
                                placeholder={readOnly ? '—' : 'PR... > PO...'}
                                maxLength={160}
                                className="w-full px-2 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:cursor-default"
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              <input
                                type="text"
                                list="scm-part-status-options"
                                value={row.status}
                                disabled={readOnly}
                                onChange={(e) =>
                                  handleFieldChange(rec, rowIdx, 'status', e.target.value)
                                }
                                placeholder={readOnly ? '—' : 'WAIT PO / In Transit...'}
                                maxLength={120}
                                className={`w-full px-2 py-1.5 text-xs font-medium border rounded placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:cursor-default ${
                                  row.status.trim()
                                    ? `${statusTone.bg} ${statusTone.text} ${statusTone.border}`
                                    : 'bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                                }`}
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              <input
                                type="text"
                                value={row.vendor ?? ''}
                                disabled={readOnly}
                                onChange={(e) =>
                                  handleFieldChange(rec, rowIdx, 'vendor', e.target.value)
                                }
                                placeholder={readOnly ? '—' : 'Nama supplier / vendor'}
                                maxLength={100}
                                className="w-full px-2 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:cursor-default"
                              />
                            </td>
                            <td className="px-2 py-1.5">
                              <input
                                type="text"
                                value={row.eta ?? ''}
                                disabled={readOnly}
                                onChange={(e) =>
                                  handleFieldChange(rec, rowIdx, 'eta', e.target.value)
                                }
                                placeholder={readOnly ? '—' : 'cth: 30 Nov / Besok 14:00'}
                                maxLength={80}
                                className="w-full px-2 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:cursor-default"
                              />
                            </td>
                            {!readOnly && (
                              <td className="px-2 py-1.5 text-center">
                                <button
                                  type="button"
                                  title="Hapus baris"
                                  aria-label={`Hapus baris ${rowIdx + 1}`}
                                  onClick={() => handleRemoveRow(rec, rowIdx)}
                                  className="p-1.5 text-slate-400 dark:text-slate-500 hover:text-red-700 dark:hover:text-red-400 rounded cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* SCM Note Row */}
                {(!readOnly || noteVal.trim()) && (
                  <div className="px-4 py-2.5 bg-slate-50/70 dark:bg-slate-800/40 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center gap-2">
                    <label
                      htmlFor={`scm-note-${rec.id}`}
                      className="text-xs font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap"
                    >
                      Catatan SCM:
                    </label>
                    <input
                      id={`scm-note-${rec.id}`}
                      type="text"
                      value={noteVal}
                      disabled={readOnly}
                      onChange={(e) => handleNoteChange(rec, e.target.value)}
                      placeholder="Tambahkan catatan pengiriman, kendala vendor, atau informasi part..."
                      maxLength={400}
                      className="flex-1 px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:cursor-default"
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
