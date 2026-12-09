import { useMemo, useState } from 'react';
import { Download, FileText, History, Pencil, Plus, RotateCcw, Search, Trash2, Upload, X } from 'lucide-react';
import {
  BD_LOCATION_SUGGESTIONS,
  BD_STATUS_CATALOG,
  BD_STATUS_LABELS,
  PART_STATUS_CATALOG,
  PART_STATUS_LABELS,
  formatBdStatus,
} from '../data/initialUnits';
import { BdStatus, FleetGroup, FleetUnit, PartStatus, RfuHistoryRecord } from '../types/fleet';
import {
  computeRfuTimeSplit,
  formatDurationId,
  formatMrNumbers,
  formatReadableDateId,
  getCurrentDateYYYYMMDD,
  getCurrentTimeHHMM,
} from '../utils/fleetUtils';
import { ComponentCascadeFields } from './ComponentCascadeFields';
import { CompactMrInput, StackedMrEditor } from './MrListInput';
import { Time24Input } from './Time24Input';

interface RfuHistoryViewProps {
  history: RfuHistoryRecord[];
  masterUnits: FleetUnit[];
  isOwnerOrAdmin: boolean;
  onUpdateItem: (
    id: string,
    patch: Partial<Omit<RfuHistoryRecord, 'id' | 'fleetGroup'>>
  ) => void;
  onAddItem: (payload: {
    unitCode: string;
    hm?: string;
    km?: string;
    tanggalBd: string;
    jamBd: string;
    tanggalRfu: string;
    jamRfu: string;
    lokasi: string;
    mrNumbers: string[];
    keterangan: string;
    komponen: string;
    subKomponen: string;
    detailSubKomponen: string;
    activityPerbaikan: string;
    lastStatus: BdStatus;
    picMekanik?: string;
    etr?: string;
  }) => { ok: boolean; message?: string };
  onDeleteItem: (id: string) => void;
  onExportCsv: (records: RfuHistoryRecord[], isFiltered: boolean) => void;
  onOpenPdfReport: (scope: {
    records: RfuHistoryRecord[];
    totalCount: number;
    isFiltered: boolean;
    filterSummary: string;
  }) => void;
  onClearHistory: () => void;
  onOpenImportExcel?: () => void;
  onBackToBoard: () => void;
  readOnly?: boolean;
  sheetConfigured?: boolean;
  autoPushSheets?: boolean;
  hasSheetToken?: boolean;
  sheetAutoSyncState?: 'IDLE' | 'SYNCING' | 'SYNCED' | 'NEEDS_AUTH' | 'ERROR';
  onAuthorizeAutoSync?: () => void;
  onRetryAutoSync?: () => void;
  onOpenSpreadsheetModal?: () => void;
}

interface EditDraft {
  id: string;
  unitCode: string;
  hm: string;
  km: string;
  tanggalBd: string;
  jamBd: string;
  tanggalRfu: string;
  originalTanggalRfu: string;
  jamRfu: string;
  lokasi: string;
  mrNumbers: string[];
  prNumber: string;
  poNumber: string;
  partName: string;
  partStatus: PartStatus;
  waitingPartMinutes: number;
  keterangan: string;
  komponen: string;
  subKomponen: string;
  detailSubKomponen: string;
  activityPerbaikan: string;
  lastStatus: BdStatus;
  picMekanik: string;
  etr: string;
}

export function RfuHistoryView({
  history,
  masterUnits,
  isOwnerOrAdmin,
  onUpdateItem,
  onAddItem,
  onDeleteItem,
  onExportCsv,
  onOpenPdfReport,
  onClearHistory,
  onOpenImportExcel,
  onBackToBoard,
  readOnly = false,
  sheetConfigured = false,
  autoPushSheets = true,
  hasSheetToken = false,
  sheetAutoSyncState = 'IDLE',
  onAuthorizeAutoSync,
  onRetryAutoSync,
  onOpenSpreadsheetModal,
}: RfuHistoryViewProps) {
  const [search, setSearch] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [groupFilter, setGroupFilter] = useState<'ALL' | FleetGroup>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | BdStatus>('ALL');
  const [componentFilter, setComponentFilter] = useState<string>('ALL');
  const [editDraft, setEditDraft] = useState<EditDraft | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  // Manual add RFU log form state
  const [showAddForm, setShowAddForm] = useState(false);
  const [newUnitCode, setNewUnitCode] = useState('');
  const [newHm, setNewHm] = useState('');
  const [newKm, setNewKm] = useState('');
  const [newTanggalBd, setNewTanggalBd] = useState(getCurrentDateYYYYMMDD());
  const [newJamBd, setNewJamBd] = useState(getCurrentTimeHHMM());
  const [newTanggalRfu, setNewTanggalRfu] = useState(getCurrentDateYYYYMMDD());
  const [newJamRfu, setNewJamRfu] = useState(getCurrentTimeHHMM());
  const [newLokasi, setNewLokasi] = useState('');
  const [newMrNumbers, setNewMrNumbers] = useState<string[]>([]);
  const [newKeterangan, setNewKeterangan] = useState('');
  const [newKomponen, setNewKomponen] = useState('');
  const [newSubKomponen, setNewSubKomponen] = useState('');
  const [newDetailSubKomponen, setNewDetailSubKomponen] = useState('');
  const [newActivityPerbaikan, setNewActivityPerbaikan] = useState('');
  const [newStatus, setNewStatus] = useState<BdStatus>('B0');
  const [newPicMekanik, setNewPicMekanik] = useState('');
  const [newEtr, setNewEtr] = useState('');
  const [addError, setAddError] = useState('');

  const availableComponents = useMemo(() => {
    const set = new Set<string>();
    for (const item of history) {
      const comp = (item.komponen ?? '').trim();
      if (comp) set.add(comp);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [history]);

  const hasActiveFilter = Boolean(
    search.trim() ||
      startDate ||
      endDate ||
      groupFilter !== 'ALL' ||
      statusFilter !== 'ALL' ||
      componentFilter !== 'ALL'
  );

  const filterSummary = useMemo(() => {
    const parts: string[] = [];
    if (startDate && endDate) {
      parts.push(`Tgl RFU: ${formatReadableDateId(startDate)} s/d ${formatReadableDateId(endDate)}`);
    } else if (startDate) {
      parts.push(`Tgl RFU ≥ ${formatReadableDateId(startDate)}`);
    } else if (endDate) {
      parts.push(`Tgl RFU ≤ ${formatReadableDateId(endDate)}`);
    }
    if (groupFilter !== 'ALL') {
      parts.push(`Grup: ${groupFilter}`);
    }
    if (statusFilter !== 'ALL') {
      parts.push(`Status: ${formatBdStatus(statusFilter)}`);
    }
    if (componentFilter !== 'ALL') {
      parts.push(`Komponen: ${componentFilter}`);
    }
    if (search.trim()) {
      parts.push(`Cari: "${search.trim()}"`);
    }
    return parts.length > 0 ? parts.join(' · ') : 'Semua Data (Tanpa Filter)';
  }, [startDate, endDate, groupFilter, statusFilter, componentFilter, search]);

  const handleResetFilters = () => {
    setSearch('');
    setStartDate('');
    setEndDate('');
    setGroupFilter('ALL');
    setStatusFilter('ALL');
    setComponentFilter('ALL');
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return history.filter((h) => {
      if (startDate && h.tanggalRfu < startDate) return false;
      if (endDate && h.tanggalRfu > endDate) return false;
      if (groupFilter !== 'ALL' && h.fleetGroup !== groupFilter) return false;
      if (statusFilter !== 'ALL' && h.lastStatus !== statusFilter) return false;
      if (componentFilter !== 'ALL' && (h.komponen ?? '').trim() !== componentFilter) return false;

      if (!q) return true;
      return (
        h.unitCode.toLowerCase().includes(q) ||
        (h.hm ?? '').toLowerCase().includes(q) ||
        (h.km ?? '').toLowerCase().includes(q) ||
        (h.lokasi ?? '').toLowerCase().includes(q) ||
        (h.mrNumbers ?? []).join(' ').toLowerCase().includes(q) ||
        (h.prNumber ?? '').toLowerCase().includes(q) ||
        (h.poNumber ?? '').toLowerCase().includes(q) ||
        (h.partName ?? '').toLowerCase().includes(q) ||
        (h.picMekanik ?? '').toLowerCase().includes(q) ||
        h.keterangan.toLowerCase().includes(q) ||
        (h.komponen ?? '').toLowerCase().includes(q) ||
        (h.subKomponen ?? '').toLowerCase().includes(q) ||
        (h.detailSubKomponen ?? '').toLowerCase().includes(q) ||
        (h.activityPerbaikan ?? '').toLowerCase().includes(q) ||
        h.lastStatus.toLowerCase().includes(q) ||
        (BD_STATUS_LABELS[h.lastStatus] ?? '').toLowerCase().includes(q)
      );
    });
  }, [history, search, startDate, endDate, groupFilter, statusFilter, componentFilter]);

  const openEditModal = (item: RfuHistoryRecord) => {
    setEditDraft({
      id: item.id,
      unitCode: item.unitCode,
      hm: item.hm ?? '',
      km: item.km ?? '',
      tanggalBd: item.tanggalBd,
      jamBd: item.jamBd,
      tanggalRfu: item.tanggalRfu,
      originalTanggalRfu: item.tanggalRfu,
      jamRfu: item.jamRfu,
      lokasi: item.lokasi ?? '',
      mrNumbers: item.mrNumbers ?? [],
      prNumber: item.prNumber ?? '',
      poNumber: item.poNumber ?? '',
      partName: item.partName ?? '',
      partStatus: item.partStatus ?? '',
      waitingPartMinutes: item.waitingPartMinutes ?? 0,
      keterangan: item.keterangan ?? '',
      komponen: item.komponen ?? '',
      subKomponen: item.subKomponen ?? '',
      detailSubKomponen: item.detailSubKomponen ?? '',
      activityPerbaikan: item.activityPerbaikan ?? '',
      lastStatus: item.lastStatus,
      picMekanik: item.picMekanik ?? '',
      etr: item.etr ?? '',
    });
  };

  const handleSaveEditModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editDraft || !editDraft.unitCode.trim()) return;
    onUpdateItem(editDraft.id, {
      unitCode: editDraft.unitCode,
      hm: editDraft.hm.trim(),
      km: editDraft.km.trim(),
      tanggalBd: editDraft.tanggalBd,
      jamBd: editDraft.jamBd,
      tanggalRfu: isOwnerOrAdmin ? editDraft.tanggalRfu : editDraft.originalTanggalRfu,
      jamRfu: editDraft.jamRfu,
      lokasi: editDraft.lokasi,
      mrNumbers: editDraft.mrNumbers,
      prNumber: editDraft.prNumber.trim().toUpperCase(),
      poNumber: editDraft.poNumber.trim().toUpperCase(),
      partName: editDraft.partName,
      partStatus: editDraft.partStatus,
      waitingPartMinutes: Math.max(0, Math.round(editDraft.waitingPartMinutes || 0)),
      keterangan: editDraft.keterangan,
      komponen: editDraft.komponen,
      subKomponen: editDraft.subKomponen,
      detailSubKomponen: editDraft.detailSubKomponen,
      activityPerbaikan: editDraft.activityPerbaikan,
      lastStatus: editDraft.lastStatus,
      picMekanik: editDraft.picMekanik,
      etr: editDraft.etr.trim(),
    });
    setEditDraft(null);
  };

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = onAddItem({
      unitCode: newUnitCode,
      hm: newHm.trim(),
      km: newKm.trim(),
      tanggalBd: newTanggalBd,
      jamBd: newJamBd,
      tanggalRfu: newTanggalRfu,
      jamRfu: newJamRfu,
      lokasi: newLokasi,
      mrNumbers: newMrNumbers,
      keterangan: newKeterangan,
      komponen: newKomponen,
      subKomponen: newSubKomponen,
      detailSubKomponen: newDetailSubKomponen,
      activityPerbaikan: newActivityPerbaikan,
      lastStatus: newStatus,
      picMekanik: newPicMekanik,
      etr: newEtr.trim(),
    });
    if (!res.ok) {
      setAddError(res.message ?? 'Gagal menambah catatan RFU.');
      return;
    }
    setNewUnitCode('');
    setNewHm('');
    setNewKm('');
    setNewTanggalBd(getCurrentDateYYYYMMDD());
    setNewJamBd(getCurrentTimeHHMM());
    setNewTanggalRfu(getCurrentDateYYYYMMDD());
    setNewJamRfu(getCurrentTimeHHMM());
    setNewLokasi('');
    setNewMrNumbers([]);
    setNewKeterangan('');
    setNewKomponen('');
    setNewSubKomponen('');
    setNewDetailSubKomponen('');
    setNewActivityPerbaikan('');
    setNewStatus('B0');
    setNewPicMekanik('');
    setNewEtr('');
    setSearch('');
    setAddError('');
    setShowAddForm(false);
  };

  return (
    <div className="space-y-4">
      <datalist id="rfu-unit-suggestions">
        {masterUnits.map((u) => (
          <option key={u.id} value={u.code} />
        ))}
      </datalist>

      <datalist id="rfu-location-suggestions">
        {BD_LOCATION_SUGGESTIONS.map((loc) => (
          <option key={loc} value={loc} />
        ))}
      </datalist>

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100">Riwayat Unit RFU</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Catatan detail problem, komponen, sub komponen, hingga activity perbaikan unit BD yang telah selesai (RFU).
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onBackToBoard}
            className="min-h-[40px] sm:min-h-0 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer whitespace-nowrap shrink-0 text-center"
          >
            Kembali ke Board
          </button>
          {!readOnly && (
            <button
              type="button"
              onClick={() => {
                setShowAddForm((prev) => {
                  const next = !prev;
                  if (next) {
                    setNewTanggalBd(getCurrentDateYYYYMMDD());
                    setNewJamBd(getCurrentTimeHHMM());
                    setNewTanggalRfu(getCurrentDateYYYYMMDD());
                    setNewJamRfu(getCurrentTimeHHMM());
                  }
                  return next;
                });
                setAddError('');
              }}
              className="min-h-[40px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-800 rounded-md cursor-pointer whitespace-nowrap shrink-0"
            >
              {showAddForm ? (
                <>
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Tutup Form</span>
                </>
              ) : (
                <>
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Tambah RFU</span>
                </>
              )}
            </button>
          )}
          {!readOnly && onOpenImportExcel && (
            <button
              type="button"
              onClick={onOpenImportExcel}
              className="min-h-[40px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-950/80 border border-blue-200 dark:border-blue-800 rounded-md cursor-pointer whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Import Excel</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onExportCsv(filtered, hasActiveFilter)}
            disabled={filtered.length === 0}
            title={
              hasActiveFilter
                ? `Export ${filtered.length} catatan RFU hasil filter ke CSV`
                : `Export seluruh ${filtered.length} catatan RFU ke CSV`
            }
            className="min-h-[40px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
            <span>
              {hasActiveFilter ? `Export CSV (${filtered.length})` : 'Export CSV'}
            </span>
          </button>
          <button
            type="button"
            onClick={() =>
              onOpenPdfReport({
                records: filtered,
                totalCount: history.length,
                isFiltered: hasActiveFilter,
                filterSummary,
              })
            }
            disabled={filtered.length === 0}
            title={
              hasActiveFilter
                ? `Unduh PDF / PNG untuk ${filtered.length} catatan RFU hasil filter`
                : 'Unduh Laporan PDF / PNG'
            }
            className="min-h-[40px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileText className="w-3.5 h-3.5 text-red-600 dark:text-red-400" aria-hidden="true" />
            <span>
              {hasActiveFilter ? `Unduh PDF (${filtered.length})` : 'Unduh PDF'}
            </span>
          </button>
          {!readOnly && isOwnerOrAdmin && history.length > 0 && !confirmClearAll && (
            <button
              type="button"
              onClick={() => setConfirmClearAll(true)}
              className="min-h-[40px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 dark:text-red-400 bg-white dark:bg-slate-900 hover:bg-red-50 dark:hover:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-md cursor-pointer whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Bersihkan Log</span>
            </button>
          )}
          {!readOnly && isOwnerOrAdmin && confirmClearAll && (
            <div className="col-span-2 sm:col-span-1 min-h-[40px] sm:min-h-0 inline-flex items-center justify-between sm:justify-start gap-1.5 px-2.5 py-1.5 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-md text-xs">
              <span className="text-red-800 dark:text-red-200 font-medium">Hapus semua log?</span>
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onClearHistory();
                    setConfirmClearAll(false);
                  }}
                  className="px-2.5 py-1 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded cursor-pointer"
                >
                  Ya, Hapus
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(false)}
                  className="px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                >
                  Batal
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Actionable Google Spreadsheet sync / pull notice inside Riwayat RFU */}
      {!readOnly && sheetConfigured && (
        (!hasSheetToken || sheetAutoSyncState === 'NEEDS_AUTH') && autoPushSheets ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-md text-xs text-amber-950 dark:text-amber-200">
            <p className="leading-relaxed">
              <strong>Auto-Sync Spreadsheet menunggu izin sesi Google.</strong> Inputan baru di Riwayat RFU tersimpan di Web/Cloud, klik tombol di kanan agar langsung masuk ke tab{' '}
              <span className="font-mono font-semibold">Rekap_BD_RFU</span> &amp;{' '}
              <span className="font-mono font-semibold">Riwayat_RFU</span> di Google Spreadsheet (juga untuk menarik inputan dari Spreadsheet ke Web).
            </p>
            <div className="flex items-center gap-2 shrink-0">
              {onAuthorizeAutoSync && (
                <button
                  type="button"
                  onClick={onAuthorizeAutoSync}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 dark:bg-amber-600 dark:hover:bg-amber-700 rounded cursor-pointer whitespace-nowrap"
                >
                  Aktifkan Auto-Sync Sheet
                </button>
              )}
              {onOpenSpreadsheetModal && (
                <button
                  type="button"
                  onClick={onOpenSpreadsheetModal}
                  className="px-2.5 py-1.5 text-xs font-medium text-amber-900 dark:text-amber-200 bg-white dark:bg-slate-900 hover:bg-amber-100 dark:hover:bg-amber-950 border border-amber-300 dark:border-amber-700 rounded cursor-pointer whitespace-nowrap"
                >
                  Cek / Tarik Sheet
                </button>
              )}
            </div>
          </div>
        ) : sheetAutoSyncState === 'ERROR' ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-md text-xs text-red-900 dark:text-red-200">
            <p>Sinkronisasi otomatis ke Google Spreadsheet gagal sementara. Klik ulangi untuk mengirim data Riwayat RFU terbaru.</p>
            <div className="flex items-center gap-2 shrink-0">
              {onRetryAutoSync && (
                <button
                  type="button"
                  onClick={onRetryAutoSync}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded cursor-pointer whitespace-nowrap"
                >
                  Ulangi Sync Sheet
                </button>
              )}
            </div>
          </div>
        ) : null
      )}

      {/* Inline Manual Add RFU Record Form */}
      {!readOnly && showAddForm && (
        <form
          onSubmit={handleAddSubmit}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Tambah Catatan Riwayat RFU Manual
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label
                htmlFor="add-rfu-unit"
                className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
              >
                UNIT CODE
              </label>
              <input
                id="add-rfu-unit"
                type="text"
                list="rfu-unit-suggestions"
                value={newUnitCode}
                onChange={(e) => {
                  setNewUnitCode(e.target.value.toUpperCase());
                  setAddError('');
                }}
                placeholder="Misal: PMSC 037"
                className="w-full px-2.5 py-1.5 text-xs font-mono font-semibold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="add-rfu-hm"
                  className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
                >
                  HM
                </label>
                <input
                  id="add-rfu-hm"
                  type="text"
                  inputMode="decimal"
                  value={newHm}
                  onChange={(e) => setNewHm(e.target.value)}
                  placeholder="12450"
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label
                  htmlFor="add-rfu-km"
                  className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
                >
                  KM
                </label>
                <input
                  id="add-rfu-km"
                  type="text"
                  inputMode="decimal"
                  value={newKm}
                  onChange={(e) => setNewKm(e.target.value)}
                  placeholder="84210"
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="add-rfu-tgl-bd"
                  className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
                >
                  TGL BD
                </label>
                <input
                  id="add-rfu-tgl-bd"
                  type="date"
                  value={newTanggalBd}
                  onChange={(e) => setNewTanggalBd(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label
                  htmlFor="add-rfu-jam-bd"
                  className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
                >
                  BD TIME (24:00)
                </label>
                <Time24Input
                  id="add-rfu-jam-bd"
                  value={newJamBd}
                  onChange={setNewJamBd}
                  className="w-full px-2 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="add-rfu-tgl-rfu"
                  className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
                >
                  TGL RFU
                </label>
                <input
                  id="add-rfu-tgl-rfu"
                  type="date"
                  value={newTanggalRfu}
                  onChange={(e) => setNewTanggalRfu(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label
                  htmlFor="add-rfu-jam-rfu"
                  className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
                >
                  JAM READY (24:00)
                </label>
                <Time24Input
                  id="add-rfu-jam-rfu"
                  value={newJamRfu}
                  onChange={setNewJamRfu}
                  className="w-full px-2 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="add-rfu-status"
                className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
              >
                STATUS CODE
              </label>
              <select
                id="add-rfu-status"
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value as BdStatus)}
                className="w-full px-2 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {BD_STATUS_CATALOG.map((item) => (
                  <option key={item.code} value={item.code} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                    {item.code} - {item.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="add-rfu-etr"
                className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
              >
                EST RFU (ETR)
              </label>
              <Time24Input
                id="add-rfu-etr"
                value={newEtr}
                allowEmpty
                onChange={setNewEtr}
                placeholder="HH:mm"
                className="w-full px-2 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label
                htmlFor="add-rfu-lokasi"
                className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
              >
                POSITION / LOKASI BD
              </label>
              <input
                id="add-rfu-lokasi"
                type="text"
                list="rfu-location-suggestions"
                value={newLokasi}
                onChange={(e) => setNewLokasi(e.target.value)}
                placeholder="KM 12 / Pit / Workshop..."
                className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label
                htmlFor="add-rfu-mr"
                className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
              >
                NOMOR MR
              </label>
              <CompactMrInput
                id="add-rfu-mr"
                value={newMrNumbers}
                onChange={setNewMrNumbers}
                placeholder="MR-001, MR-002..."
                ariaLabel="Nomor MR Catatan RFU"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <div>
              <label
                htmlFor="add-rfu-ket"
                className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
              >
                KETERANGAN PROBLEM
              </label>
              <input
                id="add-rfu-ket"
                type="text"
                value={newKeterangan}
                onChange={(e) => setNewKeterangan(e.target.value)}
                placeholder="Contoh: Oli bocor / Low power..."
                className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <ComponentCascadeFields
              key={showAddForm ? 'add-rfu-open' : 'add-rfu-closed'}
              idPrefix="add-rfu"
              komponen={newKomponen}
              subKomponen={newSubKomponen}
              detailSubKomponen={newDetailSubKomponen}
              onChange={(next) => {
                setNewKomponen(next.komponen);
                setNewSubKomponen(next.subKomponen);
                setNewDetailSubKomponen(next.detailSubKomponen);
              }}
              labelClassName="block text-[11px] font-semibold text-slate-600 dark:text-slate-400"
            />

            <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label
                    htmlFor="add-rfu-activity"
                    className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400"
                  >
                    ACTIVITY PERBAIKAN
                  </label>
                  <span className="text-[10px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                    {newActivityPerbaikan.length}/4000
                  </span>
                </div>
                <textarea
                  id="add-rfu-activity"
                  rows={3}
                  maxLength={4000}
                  value={newActivityPerbaikan}
                  onChange={(e) => setNewActivityPerbaikan(e.target.value)}
                  placeholder="Misal: Bongkar hose bocor, replace seal & hose baru, top up oli hydraulic, bleeding dan test operasi normal..."
                  className="w-full min-h-[68px] px-2.5 py-1.5 text-xs leading-relaxed bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600 resize-y"
                />
              </div>
              <div className="sm:w-32">
                <label
                  htmlFor="add-rfu-pic"
                  className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
                >
                  PIC MEKANIK
                </label>
                <input
                  id="add-rfu-pic"
                  type="text"
                  value={newPicMekanik}
                  onChange={(e) => setNewPicMekanik(e.target.value)}
                  placeholder="Opsional..."
                  className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <button
                type="submit"
                className="w-full sm:w-auto min-h-[42px] sm:min-h-0 px-3.5 py-2 sm:py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer whitespace-nowrap shrink-0"
              >
                Simpan
              </button>
            </div>
          </div>

          {addError && <p className="text-xs font-medium text-red-600 dark:text-red-400">{addError}</p>}
        </form>
      )}

      {/* Table & Mobile Cards Card */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-3.5 sm:px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search
                className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari unit, HM, KM, nomor MR, problem, komponen, activity..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="flex items-center gap-2 ml-auto">
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  <span>Reset Filter</span>
                </button>
              )}
              <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap shrink-0">
                {hasActiveFilter
                  ? `${filtered.length} dari ${history.length} catatan (terfilter)`
                  : `${history.length} catatan`}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 text-xs">
            <div>
              <label
                htmlFor="rfu-filter-start"
                className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-0.5"
              >
                Tgl RFU Dari
              </label>
              <input
                id="rfu-filter-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-2 py-1 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600 dark:[color-scheme:dark]"
              />
            </div>

            <div>
              <label
                htmlFor="rfu-filter-end"
                className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-0.5"
              >
                Tgl RFU Sampai
              </label>
              <input
                id="rfu-filter-end"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full px-2 py-1 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600 dark:[color-scheme:dark]"
              />
            </div>

            <div>
              <label
                htmlFor="rfu-filter-group"
                className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-0.5"
              >
                Grup Armada
              </label>
              <select
                id="rfu-filter-group"
                value={groupFilter}
                onChange={(e) => setGroupFilter(e.target.value as 'ALL' | FleetGroup)}
                className="w-full px-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="ALL">Semua Grup</option>
                <option value="PMSC">PMSC</option>
                <option value="PMVV">PMVV</option>
                <option value="LAINNYA">LAINNYA</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="rfu-filter-status"
                className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-0.5"
              >
                Status Akhir BD
              </label>
              <select
                id="rfu-filter-status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'ALL' | BdStatus)}
                className="w-full px-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="ALL">Semua Status</option>
                {BD_STATUS_CATALOG.map((st) => (
                  <option key={st.code} value={st.code}>
                    {st.code} - {st.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="col-span-2 sm:col-span-1">
              <label
                htmlFor="rfu-filter-component"
                className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-0.5"
              >
                Komponen
              </label>
              <select
                id="rfu-filter-component"
                value={componentFilter}
                onChange={(e) => setComponentFilter(e.target.value)}
                className="w-full px-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="ALL">Semua Komponen</option>
                {availableComponents.map((comp) => (
                  <option key={comp} value={comp}>
                    {comp}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Mobile Card View (< md) */}
        <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
          {filtered.length === 0 ? (
            <div className="py-14 px-4 text-center">
              <div className="max-w-xs mx-auto space-y-2">
                <div className="w-9 h-9 mx-auto rounded-md bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-400">
                  <History className="w-4 h-4" aria-hidden="true" />
                </div>
                <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  Belum ada riwayat unit RFU
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {readOnly
                    ? 'Setiap unit BD yang selesai (RFU) akan tercatat di sini beserta komponen dan activity perbaikannya.'
                    : 'Setiap unit BD yang diklik tombol RFU akan otomatis tercatat di sini dan dapat dilengkapi detail komponen serta activity perbaikannya.'}
                </p>
              </div>
            </div>
          ) : (
            filtered.map((item, idx) => {
              const componentSummary = [
                item.komponen?.trim(),
                item.subKomponen?.trim(),
                item.detailSubKomponen?.trim(),
              ]
                .filter(Boolean)
                .join(' → ');
              const durText = formatDurationId(computeRfuTimeSplit(item).totalMinutes);

              return (
                <article key={item.id} className="p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                          #{idx + 1}
                        </span>
                        <span className="text-sm font-mono font-bold text-slate-900 dark:text-slate-100">
                          {item.unitCode}
                        </span>
                        <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded tabular-nums">
                          Durasi {durText}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                        Status akhir: {formatBdStatus(item.lastStatus)}
                      </p>
                    </div>

                    {!readOnly && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          aria-label={`Edit catatan RFU ${item.unitCode}`}
                          className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 rounded-md cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" aria-hidden="true" />
                        </button>
                        {isOwnerOrAdmin && (
                          <button
                            type="button"
                            onClick={() => onDeleteItem(item.id)}
                            aria-label={`Hapus catatan RFU ${item.unitCode}`}
                            className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2 p-2.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 rounded-md text-xs">
                    <div>
                      <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        Mulai BD
                      </span>
                      <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200 font-medium">
                        {formatReadableDateId(item.tanggalBd)} · {item.jamBd}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        Selesai RFU
                      </span>
                      <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-semibold">
                        {formatReadableDateId(item.tanggalRfu)} · {item.jamRfu}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1.5 text-xs">
                    <div className="flex flex-wrap gap-x-4 gap-y-1">
                      {(item.hm?.trim() || item.km?.trim()) && (
                        <p className="text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                          {item.hm?.trim() && (
                            <>
                              <span className="font-sans text-slate-400 dark:text-slate-500">HM:</span>{' '}
                              <span className="text-slate-800 dark:text-slate-200 font-medium">{item.hm}</span>
                            </>
                          )}
                          {item.hm?.trim() && item.km?.trim() ? ' · ' : ''}
                          {item.km?.trim() && (
                            <>
                              <span className="font-sans text-slate-400 dark:text-slate-500">KM:</span>{' '}
                              <span className="text-slate-800 dark:text-slate-200 font-medium">{item.km}</span>
                            </>
                          )}
                        </p>
                      )}
                      {item.etr?.trim() && (
                        <p className="text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                          <span className="font-sans text-slate-400 dark:text-slate-500">EST RFU:</span>{' '}
                          <span className="text-slate-800 dark:text-slate-200 font-medium">{item.etr}</span>
                        </p>
                      )}
                      <p className="text-slate-600 dark:text-slate-400">
                        <span className="text-slate-400 dark:text-slate-500">Position:</span>{' '}
                        <span className="text-slate-800 dark:text-slate-200 font-medium">
                          {item.lokasi?.trim() || '—'}
                        </span>
                      </p>
                      <p className="text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                        <span className="font-sans text-slate-400 dark:text-slate-500">MR:</span>{' '}
                        <span className="text-slate-800 dark:text-slate-200 font-medium">
                          {formatMrNumbers(item.mrNumbers, '—')}
                        </span>
                      </p>
                      {(item.prNumber?.trim() || item.poNumber?.trim()) && (
                        <p className="text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                          {item.prNumber?.trim() && (
                            <>
                              <span className="font-sans text-slate-400 dark:text-slate-500">PR:</span>{' '}
                              <span className="text-slate-800 dark:text-slate-200 font-medium">{item.prNumber}</span>
                            </>
                          )}
                          {item.prNumber?.trim() && item.poNumber?.trim() ? ' · ' : ''}
                          {item.poNumber?.trim() && (
                            <>
                              <span className="font-sans text-slate-400 dark:text-slate-500">PO:</span>{' '}
                              <span className="text-slate-800 dark:text-slate-200 font-medium">{item.poNumber}</span>
                            </>
                          )}
                        </p>
                      )}
                      {item.partStatus && (
                        <p className="text-slate-600 dark:text-slate-400">
                          <span className="text-slate-400 dark:text-slate-500">Status Part:</span>{' '}
                          <span className="text-slate-800 dark:text-slate-200 font-medium">
                            {PART_STATUS_LABELS[item.partStatus]}
                          </span>
                        </p>
                      )}
                      {item.partName?.trim() && (
                        <p className="text-slate-600 dark:text-slate-400">
                          <span className="text-slate-400 dark:text-slate-500">Part:</span>{' '}
                          <span className="text-slate-800 dark:text-slate-200 font-medium">{item.partName}</span>
                        </p>
                      )}
                      {item.picMekanik?.trim() && (
                        <p className="text-slate-600 dark:text-slate-400">
                          <span className="text-slate-400 dark:text-slate-500">PIC:</span>{' '}
                          <span className="text-slate-800 dark:text-slate-200 font-medium">{item.picMekanik}</span>
                        </p>
                      )}
                    </div>

                    {(item.waitingPartMinutes ?? 0) > 0 && (
                      <p className="text-[11px] font-mono tabular-nums text-amber-800 dark:text-amber-300">
                        Tunggu Part: <strong>{formatDurationId(item.waitingPartMinutes ?? 0)}</strong> · Kerja Mekanik:{' '}
                        <strong>{formatDurationId(computeRfuTimeSplit(item).activeRepairMinutes)}</strong>
                      </p>
                    )}

                    {item.keterangan?.trim() && (
                      <p className="text-slate-800 dark:text-slate-200 leading-relaxed">
                        <span className="text-slate-400 dark:text-slate-500">Problem:</span> {item.keterangan}
                      </p>
                    )}

                    {componentSummary && (
                      <p className="text-slate-700 dark:text-slate-300">
                        <span className="text-slate-400 dark:text-slate-500">Komponen:</span>{' '}
                        <span className="font-medium">{componentSummary}</span>
                      </p>
                    )}

                    {item.activityPerbaikan?.trim() ? (
                      <p className="text-slate-700 dark:text-slate-300 whitespace-pre-line break-words leading-relaxed">
                        <span className="text-slate-400 dark:text-slate-500">Activity:</span> {item.activityPerbaikan}
                      </p>
                    ) : !readOnly ? (
                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer py-1"
                      >
                        <Pencil className="w-3 h-3" aria-hidden="true" />
                        <span>Lengkapi Komponen &amp; Activity Perbaikan</span>
                      </button>
                    ) : null}
                  </div>
                </article>
              );
            })
          )}
        </div>

        {/* Desktop Table (>= md) — full width, zero horizontal scroll */}
        <div className="hidden md:block w-full">
          <table className="w-full table-fixed text-left border-collapse text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              <tr>
                <th className="py-2.5 pl-3 pr-1.5 w-[38px] font-mono text-center">NO</th>
                <th className="py-2.5 px-2 w-[13%]">UNIT &amp; METER</th>
                <th className="py-2.5 px-2 w-[14%]">WAKTU BD → RFU</th>
                <th className="py-2.5 px-2 w-[12%]">STATUS &amp; DURASI</th>
                <th className="py-2.5 px-2 w-[21%]">PROBLEM &amp; KOMPONEN</th>
                <th className="py-2.5 px-2 w-[22%]">ACTIVITY PERBAIKAN</th>
                <th className="py-2.5 px-2 w-[13%]">MR &amp; SPAREPART</th>
                {!readOnly && <th className="py-2.5 pl-1.5 pr-3 text-right w-[64px]">AKSI</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={readOnly ? 7 : 8} className="py-16 px-4 text-center">
                    <div className="max-w-xs mx-auto space-y-2">
                      <div className="w-9 h-9 mx-auto rounded-md bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-400">
                        <History className="w-4 h-4" aria-hidden="true" />
                      </div>
                      <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                        Belum ada riwayat unit RFU
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {readOnly
                          ? 'Setiap unit BD yang selesai (RFU) akan tercatat di sini beserta komponen dan activity perbaikannya.'
                          : 'Setiap unit BD yang diklik tombol RFU akan otomatis tercatat di sini dan dapat dilengkapi detail komponen serta activity perbaikannya.'}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                filtered.map((item, idx) => {
                  const split = computeRfuTimeSplit(item);
                  const durText = formatDurationId(split.totalMinutes);
                  const componentPath = [
                    item.komponen?.trim(),
                    item.subKomponen?.trim(),
                    item.detailSubKomponen?.trim(),
                  ]
                    .filter(Boolean)
                    .join(' → ');

                  return (
                    <tr key={item.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 align-top">
                      <td className="py-2.5 pl-3 pr-1.5 font-mono tabular-nums text-center text-slate-400 dark:text-slate-500">
                        {idx + 1}
                      </td>

                      {/* UNIT, POSITION, HM/KM, PIC */}
                      <td className="py-2.5 px-2 break-words">
                        <div className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          {item.unitCode}
                        </div>
                        {item.lokasi?.trim() && (
                          <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                            {item.lokasi}
                          </div>
                        )}
                        {(item.hm?.trim() || item.km?.trim()) && (
                          <div className="text-[10.5px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                            {item.hm?.trim() ? `HM ${item.hm}` : ''}
                            {item.hm?.trim() && item.km?.trim() ? ' · ' : ''}
                            {item.km?.trim() ? `KM ${item.km}` : ''}
                          </div>
                        )}
                        {item.picMekanik?.trim() && (
                          <div className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5">
                            PIC: {item.picMekanik}
                          </div>
                        )}
                      </td>

                      {/* WAKTU BD -> RFU & EST RFU */}
                      <td className="py-2.5 px-2 font-mono tabular-nums break-words">
                        <div className="text-[11px] text-slate-700 dark:text-slate-300">
                          <span className="font-sans text-[10px] font-semibold uppercase text-slate-400 dark:text-slate-500 mr-1">
                            BD
                          </span>
                          {formatReadableDateId(item.tanggalBd)} · {item.jamBd}
                        </div>
                        <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold mt-0.5">
                          <span className="font-sans text-[10px] uppercase text-emerald-600/80 dark:text-emerald-500/80 mr-1">
                            RFU
                          </span>
                          {item.tanggalRfu !== item.tanggalBd
                            ? `${formatReadableDateId(item.tanggalRfu)} · ${item.jamRfu}`
                            : item.jamRfu}
                        </div>
                        {item.etr?.trim() && (
                          <div className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5">
                            EST RFU: {item.etr}
                          </div>
                        )}
                      </td>

                      {/* STATUS CODE & DURASI */}
                      <td className="py-2.5 px-2 break-words">
                        <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {item.lastStatus}{' '}
                          <span className="font-sans font-normal text-[10.5px] text-slate-500 dark:text-slate-400">
                            {BD_STATUS_LABELS[item.lastStatus] ?? ''}
                          </span>
                        </div>
                        <div className="font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
                          {durText}
                        </div>
                        {split.waitingPartMinutes > 0 && (
                          <div className="text-[10.5px] font-mono tabular-nums text-amber-800 dark:text-amber-300 mt-0.5">
                            Part: {formatDurationId(split.waitingPartMinutes)}
                          </div>
                        )}
                      </td>

                      {/* PROBLEM & KOMPONEN CASCADE */}
                      <td className="py-2.5 px-2 break-words space-y-1">
                        <div className="text-slate-800 dark:text-slate-200 leading-snug">
                          {item.keterangan?.trim() ? item.keterangan : '—'}
                        </div>
                        {componentPath && (
                          <div className="text-[11px] font-medium text-blue-800 dark:text-blue-300 leading-snug">
                            {componentPath}
                          </div>
                        )}
                      </td>

                      {/* ACTIVITY PERBAIKAN */}
                      <td className="py-2.5 px-2 text-slate-700 dark:text-slate-300 whitespace-pre-line break-words leading-snug">
                        {item.activityPerbaikan?.trim() ? item.activityPerbaikan : '—'}
                      </td>

                      {/* NOMOR MR, PR/PO, STATUS PART */}
                      <td className="py-2.5 px-2 font-mono tabular-nums text-slate-800 dark:text-slate-200 break-words">
                        <div>{formatMrNumbers(item.mrNumbers, '—')}</div>
                        {(item.prNumber?.trim() || item.poNumber?.trim()) && (
                          <div className="text-[10.5px] text-slate-600 dark:text-slate-400 mt-0.5">
                            {item.prNumber?.trim() ? `PR: ${item.prNumber}` : ''}
                            {item.prNumber?.trim() && item.poNumber?.trim() ? ' · ' : ''}
                            {item.poNumber?.trim() ? `PO: ${item.poNumber}` : ''}
                          </div>
                        )}
                        {item.partStatus && (
                          <div className="font-sans text-[10.5px] text-blue-700 dark:text-blue-400 mt-0.5">
                            {PART_STATUS_LABELS[item.partStatus]}
                          </div>
                        )}
                        {item.partName?.trim() && (
                          <div className="font-sans text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {item.partName}
                          </div>
                        )}
                      </td>

                      {!readOnly && (
                        <td className="py-2.5 pl-1.5 pr-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-0.5">
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              title="Edit detail riwayat RFU"
                              aria-label={`Edit catatan RFU ${item.unitCode}`}
                              className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-blue-700 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 rounded transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            {isOwnerOrAdmin && (
                              <button
                                type="button"
                                onClick={() => onDeleteItem(item.id)}
                                title="Hapus catatan ini"
                                aria-label={`Hapus catatan RFU ${item.unitCode}`}
                                className="p-1.5 text-slate-400 dark:text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 rounded transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Edit Catatan RFU Modal */}
      {!readOnly && editDraft && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/45 dark:bg-slate-950/75 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-edit-rfu-title"
        >
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-2xl sm:rounded-lg shadow-xl overflow-hidden flex flex-col max-h-[92vh] sm:max-h-[90vh]">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div>
                <h2 id="modal-edit-rfu-title" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Edit Catatan Riwayat RFU — {editDraft.unitCode}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Lengkapi keterangan problem, komponen, sub komponen, detail sub komponen, dan activity perbaikan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditDraft(null)}
                aria-label="Tutup modal edit RFU"
                className="p-1 text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSaveEditModal}
              className="flex-1 overflow-auto ops-scroll p-5 space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label
                    htmlFor="edit-rfu-unit"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    UNIT CODE
                  </label>
                  <input
                    id="edit-rfu-unit"
                    type="text"
                    list="rfu-unit-suggestions"
                    value={editDraft.unitCode}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, unitCode: e.target.value.toUpperCase() })
                    }
                    required
                    className="w-full px-3 py-1.5 text-xs font-mono font-semibold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <label
                    htmlFor="edit-rfu-hm"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    HM
                  </label>
                  <input
                    id="edit-rfu-hm"
                    type="text"
                    inputMode="decimal"
                    value={editDraft.hm}
                    onChange={(e) => setEditDraft({ ...editDraft, hm: e.target.value })}
                    placeholder="Misal: 12450"
                    className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <label
                    htmlFor="edit-rfu-km"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    KM
                  </label>
                  <input
                    id="edit-rfu-km"
                    type="text"
                    inputMode="decimal"
                    value={editDraft.km}
                    onChange={(e) => setEditDraft({ ...editDraft, km: e.target.value })}
                    placeholder="Misal: 84210"
                    className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <label
                    htmlFor="edit-rfu-status"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    STATUS CODE
                  </label>
                  <select
                    id="edit-rfu-status"
                    value={editDraft.lastStatus}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, lastStatus: e.target.value as BdStatus })
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {BD_STATUS_CATALOG.map((st) => (
                      <option key={st.code} value={st.code} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                        {st.code} - {st.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="edit-rfu-lokasi"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    POSITION / LOKASI BD
                  </label>
                  <input
                    id="edit-rfu-lokasi"
                    type="text"
                    list="rfu-location-suggestions"
                    value={editDraft.lokasi}
                    onChange={(e) => setEditDraft({ ...editDraft, lokasi: e.target.value })}
                    placeholder="KM 12 / Pit / Workshop..."
                    className="w-full px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label
                    htmlFor="edit-rfu-etr"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    EST RFU (ETR)
                  </label>
                  <Time24Input
                    id="edit-rfu-etr"
                    value={editDraft.etr}
                    allowEmpty
                    onChange={(val) => setEditDraft({ ...editDraft, etr: val })}
                    placeholder="HH:mm"
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label
                    htmlFor="edit-rfu-tgl-bd"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    TANGGAL BD
                  </label>
                  <input
                    id="edit-rfu-tgl-bd"
                    type="date"
                    value={editDraft.tanggalBd}
                    onChange={(e) => setEditDraft({ ...editDraft, tanggalBd: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label
                    htmlFor="edit-rfu-jam-bd"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    JAM BD (24:00)
                  </label>
                  <Time24Input
                    id="edit-rfu-jam-bd"
                    value={editDraft.jamBd}
                    onChange={(val) => setEditDraft({ ...editDraft, jamBd: val })}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label
                    htmlFor="edit-rfu-tgl-rfu"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    TANGGAL RFU
                  </label>
                  <input
                    id="edit-rfu-tgl-rfu"
                    type="date"
                    disabled={!isOwnerOrAdmin}
                    title={isOwnerOrAdmin ? undefined : 'Ubah tanggal RFU khusus Admin'}
                    value={editDraft.tanggalRfu}
                    onChange={(e) => setEditDraft({ ...editDraft, tanggalRfu: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 disabled:bg-slate-100 dark:disabled:bg-slate-800 disabled:text-slate-500 dark:disabled:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  {!isOwnerOrAdmin && (
                    <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5">
                      Ubah tanggal RFU khusus Admin
                    </p>
                  )}
                </div>
                <div>
                  <label
                    htmlFor="edit-rfu-jam-rfu"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    JAM RFU (24:00)
                  </label>
                  <Time24Input
                    id="edit-rfu-jam-rfu"
                    value={editDraft.jamRfu}
                    onChange={(val) => setEditDraft({ ...editDraft, jamRfu: val })}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor={`edit-rfu-mr-${editDraft.id}-input-0`}
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  NOMOR MR (Material Request)
                </label>
                <StackedMrEditor
                  key={`mr-${editDraft.id}`}
                  value={editDraft.mrNumbers}
                  onChange={(nextMr) => setEditDraft({ ...editDraft, mrNumbers: nextMr })}
                  idPrefix={`edit-rfu-mr-${editDraft.id}`}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor="edit-rfu-pr"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    NOMOR PR
                  </label>
                  <input
                    id="edit-rfu-pr"
                    type="text"
                    value={editDraft.prNumber}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, prNumber: e.target.value.toUpperCase() })
                    }
                    placeholder="PR-..."
                    className="w-full px-3 py-1.5 text-xs font-mono uppercase bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label
                    htmlFor="edit-rfu-po"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    NOMOR PO
                  </label>
                  <input
                    id="edit-rfu-po"
                    type="text"
                    value={editDraft.poNumber}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, poNumber: e.target.value.toUpperCase() })
                    }
                    placeholder="PO-..."
                    className="w-full px-3 py-1.5 text-xs font-mono uppercase bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label
                    htmlFor="edit-rfu-partstatus"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    STATUS PART
                  </label>
                  <select
                    id="edit-rfu-partstatus"
                    value={editDraft.partStatus}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, partStatus: e.target.value as PartStatus })
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">-- Belum Diatur --</option>
                    {PART_STATUS_CATALOG.map((item) => (
                      <option key={item.code} value={item.code} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                        {item.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor="edit-rfu-pic"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    PIC MEKANIK
                  </label>
                  <input
                    id="edit-rfu-pic"
                    type="text"
                    value={editDraft.picMekanik}
                    onChange={(e) => setEditDraft({ ...editDraft, picMekanik: e.target.value })}
                    placeholder="Nama mekanik..."
                    className="w-full px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label
                    htmlFor="edit-rfu-partname"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    NAMA PART UTAMA
                  </label>
                  <input
                    id="edit-rfu-partname"
                    type="text"
                    value={editDraft.partName}
                    onChange={(e) => setEditDraft({ ...editDraft, partName: e.target.value })}
                    placeholder="Nama sparepart utama (jika ada)..."
                    className="w-full px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label
                    htmlFor="edit-rfu-waitmins"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    TUNGGU PART (MENIT)
                  </label>
                  <input
                    id="edit-rfu-waitmins"
                    type="number"
                    min={0}
                    value={editDraft.waitingPartMinutes}
                    onChange={(e) =>
                      setEditDraft({
                        ...editDraft,
                        waitingPartMinutes: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="edit-rfu-problem"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  KETERANGAN PROBLEM
                </label>
                <textarea
                  id="edit-rfu-problem"
                  rows={2}
                  value={editDraft.keterangan}
                  onChange={(e) => setEditDraft({ ...editDraft, keterangan: e.target.value })}
                  placeholder="Jelaskan problem / gejala kerusakan unit..."
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <ComponentCascadeFields
                  key={editDraft.id}
                  idPrefix="edit-rfu"
                  komponen={editDraft.komponen}
                  subKomponen={editDraft.subKomponen}
                  detailSubKomponen={editDraft.detailSubKomponen}
                  onChange={(next) =>
                    setEditDraft({
                      ...editDraft,
                      komponen: next.komponen,
                      subKomponen: next.subKomponen,
                      detailSubKomponen: next.detailSubKomponen,
                    })
                  }
                  labelClassName="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label
                    htmlFor="edit-rfu-activity"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    ACTIVITY PERBAIKAN
                  </label>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                    {editDraft.activityPerbaikan.length}/4000
                  </span>
                </div>
                <textarea
                  id="edit-rfu-activity"
                  rows={5}
                  maxLength={4000}
                  value={editDraft.activityPerbaikan}
                  onChange={(e) =>
                    setEditDraft({ ...editDraft, activityPerbaikan: e.target.value })
                  }
                  placeholder="Contoh: Bongkar hose bocor, ganti seal baru, top up oli, bleeding & test fungsi normal..."
                  className="w-full min-h-[108px] px-3 py-2 text-xs leading-relaxed bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600 resize-y"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2 pb-safe">
                <button
                  type="button"
                  onClick={() => setEditDraft(null)}
                  className="flex-1 sm:flex-initial min-h-[42px] sm:min-h-0 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 sm:flex-initial min-h-[42px] sm:min-h-0 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer"
                >
                  Simpan Perubahan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
