import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileText,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  Wrench,
} from 'lucide-react';
import {
  BD_LOCATION_SUGGESTIONS,
  BD_STATUS_CATALOG,
  BD_STATUS_LABELS,
  BD_STATUS_STYLES,
  ETR_NOTE_SUGGESTIONS,
  PART_STATUS_CATALOG,
  PART_STATUS_LABELS,
  PART_STATUS_STYLES,
} from '../data/initialUnits';
import {
  BdStatus,
  BreakdownRecord,
  FleetGroup,
  FleetUnit,
  PartStatus,
} from '../types/fleet';
import {
  calculateDurationMinutes,
  computeBdTimeSplit,
  computeEtrStatus,
  formatDurationId,
  getAgingSeverity,
  getCurrentTimeHHMM,
  getNonEmptyPartLines,
  normalizeMrList,
} from '../utils/fleetUtils';
import { ActiveBdDetailModal } from './ActiveBdDetailModal';
import { ComponentCascadeFields } from './ComponentCascadeFields';
import { CompactMrInput, InlineTableMrCell } from './MrListInput';
import { PartLinesEditorModal } from './PartLinesEditorModal';
import { Time24Input } from './Time24Input';

const PANEL_DRAFT_KEY = 'fleetbd_draft_input_bd_panel_v1';

interface InputBdPanelDraft {
  unitInput: string;
  jamBd: string;
  hm: string;
  km: string;
  lokasi: string;
  mrNumbers: string[];
  prNumber: string;
  poNumber: string;
  partName: string;
  partStatus: PartStatus;
  keterangan: string;
  komponen: string;
  subKomponen: string;
  detailSubKomponen: string;
  activityPerbaikan: string;
  status: BdStatus;
  picMekanik: string;
  etr: string;
  etrNote: string;
}

function loadPanelDraft(): InputBdPanelDraft | null {
  try {
    const raw = localStorage.getItem(PANEL_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<InputBdPanelDraft>;
    if (!parsed || typeof parsed !== 'object') return null;
    const draft: InputBdPanelDraft = {
      unitInput: String(parsed.unitInput ?? ''),
      jamBd: String(parsed.jamBd ?? ''),
      hm: String(parsed.hm ?? ''),
      km: String(parsed.km ?? ''),
      lokasi: String(parsed.lokasi ?? ''),
      mrNumbers: Array.isArray(parsed.mrNumbers)
        ? parsed.mrNumbers.filter((x): x is string => typeof x === 'string')
        : [],
      prNumber: String(parsed.prNumber ?? ''),
      poNumber: String(parsed.poNumber ?? ''),
      partName: String(parsed.partName ?? ''),
      partStatus: (parsed.partStatus as PartStatus) || '',
      keterangan: String(parsed.keterangan ?? ''),
      komponen: String(parsed.komponen ?? ''),
      subKomponen: String(parsed.subKomponen ?? ''),
      detailSubKomponen: String(parsed.detailSubKomponen ?? ''),
      activityPerbaikan: String(parsed.activityPerbaikan ?? ''),
      status: (parsed.status as BdStatus) || 'B0',
      picMekanik: String(parsed.picMekanik ?? ''),
      etr: String(parsed.etr ?? ''),
      etrNote: String(parsed.etrNote ?? ''),
    };
    const hasContent = Boolean(
      draft.unitInput.trim() ||
        draft.hm.trim() ||
        draft.km.trim() ||
        draft.lokasi.trim() ||
        draft.mrNumbers.length > 0 ||
        draft.prNumber.trim() ||
        draft.poNumber.trim() ||
        draft.partName.trim() ||
        draft.partStatus ||
        draft.keterangan.trim() ||
        draft.komponen.trim() ||
        draft.subKomponen.trim() ||
        draft.detailSubKomponen.trim() ||
        draft.activityPerbaikan.trim() ||
        draft.picMekanik.trim() ||
        draft.etr.trim() ||
        draft.etrNote.trim() ||
        draft.status !== 'B0'
    );
    return hasContent ? draft : null;
  } catch {
    return null;
  }
}

function savePanelDraft(draft: InputBdPanelDraft): void {
  try {
    localStorage.setItem(PANEL_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Ignore storage quota error
  }
}

function clearPanelDraft(): void {
  try {
    localStorage.removeItem(PANEL_DRAFT_KEY);
  } catch {
    // Ignore storage error
  }
}

interface InputBdPanelProps {
  runningUnits: FleetUnit[];
  bdRecords: BreakdownRecord[];
  onAddBd: (payload: {
    unitCode: string;
    jamBd: string;
    hm?: string;
    km?: string;
    lokasi: string;
    mrNumbers: string[];
    prNumber?: string;
    poNumber?: string;
    partName?: string;
    partStatus?: PartStatus;
    keterangan: string;
    komponen?: string;
    subKomponen?: string;
    detailSubKomponen?: string;
    activityPerbaikan?: string;
    status: BdStatus;
    picMekanik?: string;
    etr?: string;
    etrNote?: string;
  }) => { ok: boolean; message?: string };
  onUpdateBd: (
    id: string,
    patch: Partial<
      Pick<
        BreakdownRecord,
        | 'jamBd'
        | 'hm'
        | 'km'
        | 'lokasi'
        | 'mrNumbers'
        | 'prNumber'
        | 'poNumber'
        | 'partName'
        | 'partLines'
        | 'keterangan'
        | 'komponen'
        | 'subKomponen'
        | 'detailSubKomponen'
        | 'activityPerbaikan'
        | 'status'
        | 'picMekanik'
        | 'etr'
        | 'etrNote'
        | 'partStatus'
        | 'partNote'
      >
    >
  ) => void;
  onMarkRfu: (id: string) => void;
  onCancelBd: (id: string) => void;
  onCopyWaReport: () => void;
  onExportCsv: () => void;
  onOpenUploadBd: () => void;
  onOpenPdfReport: () => void;
  copiedWa: boolean;
  readOnly?: boolean;
}

export function InputBdPanel({
  runningUnits,
  bdRecords,
  onAddBd,
  onUpdateBd,
  onMarkRfu,
  onCancelBd,
  onCopyWaReport,
  onExportCsv,
  onOpenUploadBd,
  onOpenPdfReport,
  copiedWa,
  readOnly = false,
}: InputBdPanelProps) {
  const [initialDraft] = useState<InputBdPanelDraft | null>(() => loadPanelDraft());
  const [unitInput, setUnitInput] = useState(() => initialDraft?.unitInput ?? '');
  const [jamBd, setJamBd] = useState(() => initialDraft?.jamBd || getCurrentTimeHHMM());
  const [hm, setHm] = useState(() => initialDraft?.hm ?? '');
  const [km, setKm] = useState(() => initialDraft?.km ?? '');
  const [lokasi, setLokasi] = useState(() => initialDraft?.lokasi ?? '');
  const [mrNumbers, setMrNumbers] = useState<string[]>(() => initialDraft?.mrNumbers ?? []);
  const [prNumber, setPrNumber] = useState(() => initialDraft?.prNumber ?? '');
  const [poNumber, setPoNumber] = useState(() => initialDraft?.poNumber ?? '');
  const [partName, setPartName] = useState(() => initialDraft?.partName ?? '');
  const [partStatus, setPartStatus] = useState<PartStatus>(() => initialDraft?.partStatus ?? '');
  const [keterangan, setKeterangan] = useState(() => initialDraft?.keterangan ?? '');
  const [komponen, setKomponen] = useState(() => initialDraft?.komponen ?? '');
  const [subKomponen, setSubKomponen] = useState(() => initialDraft?.subKomponen ?? '');
  const [detailSubKomponen, setDetailSubKomponen] = useState(
    () => initialDraft?.detailSubKomponen ?? ''
  );
  const [activityPerbaikan, setActivityPerbaikan] = useState(
    () => initialDraft?.activityPerbaikan ?? ''
  );
  const [showQuickComponentFields, setShowQuickComponentFields] = useState(() =>
    Boolean(initialDraft?.komponen.trim() || initialDraft?.activityPerbaikan.trim())
  );
  const [status, setStatus] = useState<BdStatus>(() => initialDraft?.status ?? 'B0');
  const [picMekanik, setPicMekanik] = useState(() => initialDraft?.picMekanik ?? '');
  const [etr, setEtr] = useState(() => initialDraft?.etr ?? '');
  const [etrNote, setEtrNote] = useState(() => initialDraft?.etrNote ?? '');
  const [restoredDraft, setRestoredDraft] = useState(() => Boolean(initialDraft));
  const [formError, setFormError] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [mobileFormOpen, setMobileFormOpen] = useState(() => Boolean(initialDraft));
  const [editingPartRecordId, setEditingPartRecordId] = useState<string | null>(null);
  const [editingDetailRecordId, setEditingDetailRecordId] = useState<string | null>(null);

  useEffect(() => {
    const hasContent = Boolean(
      unitInput.trim() ||
        hm.trim() ||
        km.trim() ||
        lokasi.trim() ||
        mrNumbers.length > 0 ||
        prNumber.trim() ||
        poNumber.trim() ||
        partName.trim() ||
        partStatus ||
        keterangan.trim() ||
        komponen.trim() ||
        subKomponen.trim() ||
        detailSubKomponen.trim() ||
        activityPerbaikan.trim() ||
        picMekanik.trim() ||
        etr.trim() ||
        etrNote.trim() ||
        status !== 'B0'
    );
    if (hasContent) {
      savePanelDraft({
        unitInput,
        jamBd,
        hm,
        km,
        lokasi,
        mrNumbers,
        prNumber,
        poNumber,
        partName,
        partStatus,
        keterangan,
        komponen,
        subKomponen,
        detailSubKomponen,
        activityPerbaikan,
        status,
        picMekanik,
        etr,
        etrNote,
      });
    } else {
      clearPanelDraft();
    }
  }, [
    unitInput,
    jamBd,
    hm,
    km,
    lokasi,
    mrNumbers,
    prNumber,
    poNumber,
    partName,
    partStatus,
    keterangan,
    komponen,
    subKomponen,
    detailSubKomponen,
    activityPerbaikan,
    status,
    picMekanik,
    etr,
    etrNote,
  ]);

  type EtrFilterMode = 'ALL' | 'HAS_ETR' | 'NO_ETR' | 'OVERDUE' | 'ON_TRACK';
  type PartFilterMode = 'ALL' | 'B1_NO_MR' | 'WAIT_PR_PO' | 'IN_TRANSIT' | 'READY_STOCK';
  type BdSortMode = 'DEFAULT' | 'ETR_SOONEST' | 'AGING_DESC';

  const [bdSearch, setBdSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | BdStatus>('ALL');
  const [groupFilter, setGroupFilter] = useState<'ALL' | FleetGroup>('ALL');
  const [onlyWithMr, setOnlyWithMr] = useState(false);
  const [onlyAgingOver6h, setOnlyAgingOver6h] = useState(false);
  const [etrFilter, setEtrFilter] = useState<EtrFilterMode>('ALL');
  const [etrNoteFilter, setEtrNoteFilter] = useState<'ALL' | string>('ALL');
  const [lokasiFilter, setLokasiFilter] = useState<'ALL' | '__EMPTY__' | string>('ALL');
  const [partFilter, setPartFilter] = useState<PartFilterMode>('ALL');
  const [picFilter, setPicFilter] = useState<'ALL' | '__EMPTY__' | string>('ALL');
  const [sortBy, setSortBy] = useState<BdSortMode>('DEFAULT');

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [recentNewIds, setRecentNewIds] = useState<string[]>([]);
  const knownBdIdsRef = useRef<Set<string>>(new Set());
  const hasHydratedRef = useRef(false);
  const justSubmittedRef = useRef(false);
  const listTopRef = useRef<HTMLDivElement>(null);
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const badgeTimersRef = useRef<number[]>([]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60000);
    return () => {
      clearInterval(timer);
      badgeTimersRef.current.forEach((t) => window.clearTimeout(t));
      badgeTimersRef.current = [];
    };
  }, []);

  useEffect(() => {
    const currentIds = new Set(bdRecords.map((rec) => rec.id));

    if (!hasHydratedRef.current) {
      if (bdRecords.length > 0 || justSubmittedRef.current) {
        hasHydratedRef.current = true;
        if (!justSubmittedRef.current) {
          knownBdIdsRef.current = currentIds;
          return;
        }
      } else {
        return;
      }
    }

    const addedIds = bdRecords
      .filter((rec) => !knownBdIdsRef.current.has(rec.id))
      .map((rec) => rec.id);

    knownBdIdsRef.current = currentIds;

    if (addedIds.length > 0) {
      setRecentNewIds((prev) => {
        const merged = [
          ...addedIds,
          ...prev.filter((id) => currentIds.has(id) && !addedIds.includes(id)),
        ];
        return merged.slice(0, 10);
      });

      if (tableScrollRef.current) {
        tableScrollRef.current.scrollTop = 0;
      }
      if (justSubmittedRef.current) {
        justSubmittedRef.current = false;
        requestAnimationFrame(() => {
          listTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
      }

      const timeoutId = window.setTimeout(() => {
        setRecentNewIds((prev) => prev.filter((id) => !addedIds.includes(id)));
        badgeTimersRef.current = badgeTimersRef.current.filter((t) => t !== timeoutId);
      }, 15000);
      badgeTimersRef.current.push(timeoutId);
      return;
    }

    justSubmittedRef.current = false;
  }, [bdRecords]);

  const recentNewIdSet = useMemo(() => new Set(recentNewIds), [recentNewIds]);

  const unitSuggestions = useMemo(() => {
    const q = unitInput.trim().toLowerCase();
    if (!q) return runningUnits;
    return runningUnits.filter((u) => u.code.toLowerCase().includes(q));
  }, [unitInput, runningUnits]);

  const matchesPartFilter = (rec: BreakdownRecord, mode: PartFilterMode): boolean => {
    if (mode === 'ALL') return true;
    const partLines = getNonEmptyPartLines(rec);
    if (mode === 'B1_NO_MR') {
      return (
        rec.status === 'B1' &&
        normalizeMrList(rec.mrNumbers).length === 0 &&
        partLines.every((pl) => !pl.mr.trim())
      );
    }
    if (mode === 'WAIT_PR_PO') {
      return (
        rec.partStatus === 'WAITING_PR_PO' ||
        rec.partStatus === 'PR_CREATED' ||
        rec.partStatus === 'ORDERED' ||
        partLines.some((pl) => /wait|menunggu|tunggu|\bpr\b|\bpo\b/i.test(pl.status))
      );
    }
    if (mode === 'IN_TRANSIT') {
      return (
        rec.partStatus === 'IN_TRANSIT' ||
        partLines.some((pl) => /kirim|transit/i.test(pl.status))
      );
    }
    return (
      rec.partStatus === 'READY_WAREHOUSE' ||
      rec.partStatus === 'INSTALLED' ||
      partLines.some((pl) => /ready|stock|terpasang|installed|tersedia/i.test(pl.status))
    );
  };

  const filteredBdRecords = useMemo(() => {
    const q = bdSearch.trim().toLowerCase();
    const matched = bdRecords.filter((rec) => {
      if (statusFilter !== 'ALL' && rec.status !== statusFilter) return false;
      if (groupFilter !== 'ALL' && rec.fleetGroup !== groupFilter) return false;
      if (onlyWithMr && normalizeMrList(rec.mrNumbers).length === 0) return false;
      if (onlyAgingOver6h) {
        const mins = calculateDurationMinutes(rec.tanggalBd, rec.jamBd, undefined, undefined, nowMs);
        if (mins === null || mins < 360) return false;
      }

      if (etrFilter !== 'ALL') {
        const cleanEtr = (rec.etr ?? '').trim();
        const cleanEtrNote = (rec.etrNote ?? '').trim();
        const etrEval = computeEtrStatus(rec.tanggalBd, rec.jamBd, rec.etr, nowMs);
        if (etrFilter === 'HAS_ETR' && !cleanEtr && !cleanEtrNote) return false;
        if (etrFilter === 'NO_ETR' && (Boolean(cleanEtr) || Boolean(cleanEtrNote))) return false;
        if (etrFilter === 'OVERDUE' && !etrEval?.isOverdue) return false;
        if (etrFilter === 'ON_TRACK' && (!etrEval || etrEval.isOverdue)) return false;
      }

      if (etrNoteFilter !== 'ALL') {
        if ((rec.etrNote ?? '').trim() !== etrNoteFilter) return false;
      }

      if (lokasiFilter !== 'ALL') {
        const loc = (rec.lokasi ?? '').trim();
        if (lokasiFilter === '__EMPTY__' && loc !== '') return false;
        if (lokasiFilter !== '__EMPTY__' && loc !== lokasiFilter) return false;
      }

      if (picFilter !== 'ALL') {
        const pic = (rec.picMekanik ?? '').trim();
        if (picFilter === '__EMPTY__' && pic !== '') return false;
        if (picFilter !== '__EMPTY__' && pic !== picFilter) return false;
      }

      if (!matchesPartFilter(rec, partFilter)) return false;

      if (!q) return true;
      const statusLabel = (BD_STATUS_LABELS[rec.status] ?? '').toLowerCase();
      const partStatusLabel = (PART_STATUS_LABELS[rec.partStatus ?? ''] ?? '').toLowerCase();
      const mrJoined = (rec.mrNumbers ?? []).join(' ').toLowerCase();
      const partLinesBlob = getNonEmptyPartLines(rec)
        .map((pl) => `${pl.item ?? ''} ${pl.mr} ${pl.prPo} ${pl.status}`)
        .join(' ')
        .toLowerCase();
      return (
        rec.unitCode.toLowerCase().includes(q) ||
        (rec.hm ?? '').toLowerCase().includes(q) ||
        (rec.km ?? '').toLowerCase().includes(q) ||
        (rec.lokasi ?? '').toLowerCase().includes(q) ||
        mrJoined.includes(q) ||
        partLinesBlob.includes(q) ||
        (rec.prNumber ?? '').toLowerCase().includes(q) ||
        (rec.poNumber ?? '').toLowerCase().includes(q) ||
        (rec.partName ?? '').toLowerCase().includes(q) ||
        partStatusLabel.includes(q) ||
        rec.keterangan.toLowerCase().includes(q) ||
        (rec.komponen ?? '').toLowerCase().includes(q) ||
        (rec.subKomponen ?? '').toLowerCase().includes(q) ||
        (rec.detailSubKomponen ?? '').toLowerCase().includes(q) ||
        (rec.activityPerbaikan ?? '').toLowerCase().includes(q) ||
        (rec.picMekanik ?? '').toLowerCase().includes(q) ||
        (rec.etr ?? '').toLowerCase().includes(q) ||
        (rec.etrNote ?? '').toLowerCase().includes(q) ||
        (rec.partNote ?? '').toLowerCase().includes(q) ||
        rec.status.toLowerCase().includes(q) ||
        statusLabel.includes(q)
      );
    });

    if (sortBy === 'ETR_SOONEST') {
      return [...matched].sort((a, b) => {
        const aEtr = computeEtrStatus(a.tanggalBd, a.jamBd, a.etr, nowMs);
        const bEtr = computeEtrStatus(b.tanggalBd, b.jamBd, b.etr, nowMs);
        if (aEtr && bEtr) {
          if (aEtr.expectedEtrMs !== bEtr.expectedEtrMs) {
            return aEtr.expectedEtrMs - bEtr.expectedEtrMs;
          }
          return a.unitCode.localeCompare(b.unitCode);
        }
        if (aEtr) return -1;
        if (bEtr) return 1;
        const aNote = Boolean((a.etrNote ?? '').trim());
        const bNote = Boolean((b.etrNote ?? '').trim());
        if (aNote !== bNote) return aNote ? -1 : 1;
        return a.unitCode.localeCompare(b.unitCode);
      });
    }

    if (sortBy === 'AGING_DESC') {
      return [...matched].sort((a, b) => {
        const aMins =
          calculateDurationMinutes(a.tanggalBd, a.jamBd, undefined, undefined, nowMs) ?? -1;
        const bMins =
          calculateDurationMinutes(b.tanggalBd, b.jamBd, undefined, undefined, nowMs) ?? -1;
        if (aMins !== bMins) return bMins - aMins;
        return a.unitCode.localeCompare(b.unitCode);
      });
    }

    if (recentNewIds.length === 0) return matched;

    const orderMap = new Map(recentNewIds.map((id, idx) => [id, idx]));
    return [...matched].sort((a, b) => {
      const aRank = orderMap.get(a.id);
      const bRank = orderMap.get(b.id);
      if (aRank !== undefined && bRank !== undefined) return aRank - bRank;
      if (aRank !== undefined) return -1;
      if (bRank !== undefined) return 1;
      return 0;
    });
  }, [
    bdRecords,
    bdSearch,
    statusFilter,
    groupFilter,
    onlyWithMr,
    onlyAgingOver6h,
    etrFilter,
    etrNoteFilter,
    lokasiFilter,
    partFilter,
    picFilter,
    sortBy,
    nowMs,
    recentNewIds,
  ]);

  const agingOver6hCount = useMemo(
    () =>
      bdRecords.filter((rec) => {
        const mins = calculateDurationMinutes(rec.tanggalBd, rec.jamBd, undefined, undefined, nowMs);
        return mins !== null && mins >= 360;
      }).length,
    [bdRecords, nowMs]
  );

  const withMrCount = useMemo(
    () => bdRecords.filter((rec) => normalizeMrList(rec.mrNumbers).length > 0).length,
    [bdRecords]
  );

  const etrStats = useMemo(() => {
    let hasEtr = 0;
    let noEtr = 0;
    let overdue = 0;
    let onTrack = 0;
    for (const rec of bdRecords) {
      const cleanEtr = (rec.etr ?? '').trim();
      const cleanNote = (rec.etrNote ?? '').trim();
      if (cleanEtr || cleanNote) {
        hasEtr++;
      } else {
        noEtr++;
      }
      const etrEval = computeEtrStatus(rec.tanggalBd, rec.jamBd, rec.etr, nowMs);
      if (etrEval) {
        if (etrEval.isOverdue) overdue++;
        else onTrack++;
      }
    }
    return { hasEtr, noEtr, overdue, onTrack };
  }, [bdRecords, nowMs]);

  const partStats = useMemo(() => {
    let b1NoMr = 0;
    let waitPrPo = 0;
    let inTransit = 0;
    let readyStock = 0;
    for (const rec of bdRecords) {
      if (matchesPartFilter(rec, 'B1_NO_MR')) b1NoMr++;
      if (matchesPartFilter(rec, 'WAIT_PR_PO')) waitPrPo++;
      if (matchesPartFilter(rec, 'IN_TRANSIT')) inTransit++;
      if (matchesPartFilter(rec, 'READY_STOCK')) readyStock++;
    }
    return { b1NoMr, waitPrPo, inTransit, readyStock };
  }, [bdRecords]);

  const lokasiStats = useMemo(() => {
    const map = new Map<string, number>();
    let emptyCount = 0;
    for (const rec of bdRecords) {
      const loc = (rec.lokasi ?? '').trim();
      if (!loc) {
        emptyCount++;
      } else {
        map.set(loc, (map.get(loc) ?? 0) + 1);
      }
    }
    const entries = Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    return { entries, emptyCount };
  }, [bdRecords]);

  const picStats = useMemo(() => {
    const map = new Map<string, number>();
    let emptyCount = 0;
    for (const rec of bdRecords) {
      const pic = (rec.picMekanik ?? '').trim();
      if (!pic) {
        emptyCount++;
      } else {
        map.set(pic, (map.get(pic) ?? 0) + 1);
      }
    }
    const entries = Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    return { entries, emptyCount };
  }, [bdRecords]);

  const etrNoteStats = useMemo(() => {
    const map = new Map<string, number>();
    for (const rec of bdRecords) {
      const note = (rec.etrNote ?? '').trim();
      if (note) {
        map.set(note, (map.get(note) ?? 0) + 1);
      }
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [bdRecords]);

  const hasActiveFilters =
    bdSearch.trim() !== '' ||
    statusFilter !== 'ALL' ||
    groupFilter !== 'ALL' ||
    onlyWithMr ||
    onlyAgingOver6h ||
    etrFilter !== 'ALL' ||
    etrNoteFilter !== 'ALL' ||
    lokasiFilter !== 'ALL' ||
    partFilter !== 'ALL' ||
    picFilter !== 'ALL' ||
    sortBy !== 'DEFAULT';

  const handleResetFilters = () => {
    setBdSearch('');
    setStatusFilter('ALL');
    setGroupFilter('ALL');
    setOnlyWithMr(false);
    setOnlyAgingOver6h(false);
    setEtrFilter('ALL');
    setEtrNoteFilter('ALL');
    setLokasiFilter('ALL');
    setPartFilter('ALL');
    setPicFilter('ALL');
    setSortBy('DEFAULT');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = onAddBd({
      unitCode: unitInput,
      jamBd: jamBd || getCurrentTimeHHMM(),
      hm,
      km,
      lokasi,
      mrNumbers,
      prNumber,
      poNumber,
      partName,
      partStatus,
      keterangan,
      komponen,
      subKomponen,
      detailSubKomponen,
      activityPerbaikan,
      status,
      picMekanik,
      etr,
      etrNote,
    });
    if (!res.ok) {
      setFormError(res.message ?? 'Gagal menginput unit BD.');
      return;
    }
    justSubmittedRef.current = true;
    clearPanelDraft();
    setRestoredDraft(false);
    setUnitInput('');
    setHm('');
    setKm('');
    setLokasi('');
    setMrNumbers([]);
    setPrNumber('');
    setPoNumber('');
    setPartName('');
    setPartStatus('');
    setKeterangan('');
    setKomponen('');
    setSubKomponen('');
    setDetailSubKomponen('');
    setActivityPerbaikan('');
    setShowQuickComponentFields(false);
    setPicMekanik('');
    setEtr('');
    setEtrNote('');
    setJamBd(getCurrentTimeHHMM());
    setStatus('B0');
    setFormError('');
    setShowSuggestions(false);
    setMobileFormOpen(false);
    handleResetFilters();
  };

  const handleClearDraft = () => {
    clearPanelDraft();
    setRestoredDraft(false);
    setUnitInput('');
    setHm('');
    setKm('');
    setLokasi('');
    setMrNumbers([]);
    setPrNumber('');
    setPoNumber('');
    setPartName('');
    setPartStatus('');
    setKeterangan('');
    setKomponen('');
    setSubKomponen('');
    setDetailSubKomponen('');
    setActivityPerbaikan('');
    setShowQuickComponentFields(false);
    setPicMekanik('');
    setEtr('');
    setEtrNote('');
    setJamBd(getCurrentTimeHHMM());
    setStatus('B0');
    setFormError('');
  };

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg flex flex-col min-h-[420px] xl:min-h-[calc(100vh-245px)]">
      {/* Header & Export Actions */}
      <div className="px-3.5 sm:px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {readOnly ? 'Daftar Unit BD Aktif' : 'Input BD Unit'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {readOnly
              ? 'Daftar unit Breakdown (BD) aktif beserta durasi real-time, part, PIC & ETR (mode hanya lihat).'
              : 'Unit yang terinput otomatis masuk di baris teratas tabel BD (dilengkapi Durasi BD real-time, PIC & ETR).'}
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
          {!readOnly && (
            <button
              type="button"
              onClick={onOpenUploadBd}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 border border-blue-200 dark:border-blue-800 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Upload Excel BD</span>
              <span className="sm:hidden">Upload XL</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenPdfReport}
            className="inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 text-xs font-semibold text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileText className="w-3.5 h-3.5 text-red-600 dark:text-red-400" aria-hidden="true" />
            <span className="hidden sm:inline">Laporan PDF</span>
            <span className="sm:hidden">PDF</span>
          </button>

          <button
            type="button"
            onClick={onCopyWaReport}
            className="inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {copiedWa ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span className="text-emerald-700 dark:text-emerald-300">Tersalin</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                <span className="hidden sm:inline">Salin Laporan WA</span>
                <span className="sm:hidden">Salin WA</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onExportCsv}
            className="inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
            <span className="hidden sm:inline">Export CSV</span>
            <span className="sm:hidden">CSV</span>
          </button>
        </div>
      </div>

      {!readOnly && (
        <>
          {/* Mobile Collapsible Quick Form Toggle */}
          <div className="md:hidden px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setMobileFormOpen((prev) => !prev)}
          className="w-full inline-flex items-center justify-between px-3 py-2 min-h-[42px] text-xs font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            <Plus className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <span>Tambah Unit BD Cepat</span>
          </span>
          {mobileFormOpen ? (
            <ChevronUp className="w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Fast Spreadsheet-Style Input Bar */}
      <form
        onSubmit={handleSubmit}
        className={`${
          mobileFormOpen ? 'block' : 'hidden'
        } md:block px-3.5 sm:px-4 py-2.5 bg-slate-50 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800 space-y-1.5`}
      >
        <datalist id="bd-location-suggestions">
          {BD_LOCATION_SUGGESTIONS.map((loc) => (
            <option key={loc} value={loc} />
          ))}
        </datalist>
        <datalist id="etr-note-suggestions">
          {ETR_NOTE_SUGGESTIONS.map((note) => (
            <option key={note} value={note} />
          ))}
        </datalist>

        {/* Row 1: Unit Identity, Time, Location, Main Part, Status */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1.05fr_0.75fr_1.1fr_1.2fr_1.35fr] gap-2 items-end">
          {/* UNIT BD Combobox */}
          <div className="relative">
            <label
              htmlFor="quick-unit-bd"
              className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
            >
              UNIT BD
            </label>
            <div className="relative">
              <input
                id="quick-unit-bd"
                type="text"
                value={unitInput}
                onFocus={() => setShowSuggestions(true)}
                onBlur={() => setTimeout(() => setShowSuggestions(false), 160)}
                onChange={(e) => {
                  setUnitInput(e.target.value.toUpperCase());
                  setFormError('');
                  setShowSuggestions(true);
                }}
                placeholder={`Pilih (${runningUnits.length})...`}
                autoComplete="off"
                className="w-full pl-2.5 pr-8 py-2 md:py-1.5 text-sm md:text-xs font-mono font-semibold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:font-normal placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-transparent"
              />
              <button
                type="button"
                tabIndex={-1}
                aria-label="Tampilkan semua populasi unit running"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setShowSuggestions((prev) => !prev);
                }}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <ChevronDown className="w-4 h-4 md:w-3.5 md:h-3.5" aria-hidden="true" />
              </button>
            </div>
            {showSuggestions && (
              <div className="absolute left-0 right-0 top-full mt-1 z-20 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md shadow-md overflow-hidden min-w-[210px]">
                <div className="px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center justify-between tabular-nums">
                  <span>Populasi Running</span>
                  <span className="font-mono text-slate-700 dark:text-slate-200">
                    {unitSuggestions.length} / {runningUnits.length}
                  </span>
                </div>
                <div className="max-h-64 overflow-auto ops-scroll divide-y divide-slate-100 dark:divide-slate-800">
                  {unitSuggestions.length === 0 ? (
                    <div className="px-3 py-2.5 text-xs text-slate-500 dark:text-slate-400">
                      Unit tidak ditemukan di daftar Running.
                    </div>
                  ) : (
                    unitSuggestions.map((u, idx) => (
                      <button
                        key={u.id}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setUnitInput(u.code);
                          setFormError('');
                          setShowSuggestions(false);
                        }}
                        className="w-full text-left px-3 py-2 md:py-1.5 text-xs font-mono font-medium text-slate-800 dark:text-slate-100 hover:bg-blue-50 dark:hover:bg-blue-950/50 hover:text-blue-800 dark:hover:text-blue-300 flex items-center justify-between cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <span className="text-[10px] text-slate-400 dark:text-slate-500 tabular-nums w-5">
                            {idx + 1}.
                          </span>
                          <span>{u.code}</span>
                        </span>
                        <span className="text-[11px] font-sans text-slate-400 dark:text-slate-500">Running</span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* JAM BD (24 Jam) */}
          <div>
            <label
              htmlFor="quick-jam-bd"
              className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
            >
              JAM BD
            </label>
            <Time24Input
              id="quick-jam-bd"
              value={jamBd}
              onChange={setJamBd}
              placeholder="00:00"
              className="w-full px-2.5 py-2 md:py-1.5 text-sm md:text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-transparent"
            />
          </div>

          {/* POSISI / LOKASI BD */}
          <div>
            <label
              htmlFor="quick-lokasi-bd"
              className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
            >
              POSISI / LOKASI
            </label>
            <input
              id="quick-lokasi-bd"
              type="text"
              list="bd-location-suggestions"
              value={lokasi}
              onChange={(e) => setLokasi(e.target.value)}
              placeholder="KM 12 / Pit..."
              className="w-full px-2.5 py-2 md:py-1.5 text-sm md:text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-transparent"
            />
          </div>

          {/* NAMA PART UTAMA */}
          <div>
            <label
              htmlFor="quick-part-name"
              className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
            >
              NAMA PART UTAMA
            </label>
            <input
              id="quick-part-name"
              type="text"
              value={partName}
              onChange={(e) => setPartName(e.target.value)}
              placeholder="Part yang ditunggu (opsional)"
              aria-label="Nama Part Utama"
              className="w-full px-2.5 py-2 md:py-1.5 text-sm md:text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-transparent"
            />
          </div>

          {/* STATUS */}
          <div className="sm:col-span-2 lg:col-span-1">
            <label
              htmlFor="quick-status-bd"
              className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
            >
              STATUS
            </label>
            <select
              id="quick-status-bd"
              value={status}
              onChange={(e) => setStatus(e.target.value as BdStatus)}
              className="w-full px-2.5 py-2 md:px-2 md:py-1.5 text-sm md:text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-transparent"
            >
              {BD_STATUS_CATALOG.map((item) => (
                <option key={item.code} value={item.code} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                  {item.code} - {item.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Row 2: Wide Keterangan, PIC Mekanik, ETR, Ket. Estimasi Ready & Submit */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[minmax(0,2.1fr)_0.9fr_0.65fr_1fr_auto] gap-2 items-end">
          {/* KETERANGAN (Luas & Nyaman dibaca) */}
          <div className="sm:col-span-2 lg:col-span-1">
            <label
              htmlFor="quick-ket-bd"
              className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
            >
              KETERANGAN PROBLEM / KELUHAN
            </label>
            <input
              id="quick-ket-bd"
              type="text"
              value={keterangan}
              onChange={(e) => setKeterangan(e.target.value)}
              placeholder="Tulis detail keluhan / problem mekanikal secara lengkap..."
              className="w-full px-3 py-2 md:py-1.5 text-sm md:text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-transparent"
            />
          </div>

          <div>
            <label
              htmlFor="quick-pic-mekanik"
              className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
            >
              PIC MEKANIK
            </label>
            <input
              id="quick-pic-mekanik"
              type="text"
              value={picMekanik}
              onChange={(e) => setPicMekanik(e.target.value)}
              placeholder="Nama mekanik"
              aria-label="PIC Mekanik"
              className="w-full px-2.5 py-2 md:py-1.5 text-sm md:text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label
              htmlFor="quick-etr-bd"
              className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
            >
              ETR SIAP (24:00)
            </label>
            <Time24Input
              id="quick-etr-bd"
              value={etr}
              onChange={setEtr}
              allowEmpty
              placeholder="HH:mm"
              ariaLabel="Estimasi Ready ETR"
              className="w-full px-2.5 py-2 md:py-1.5 text-sm md:text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label
              htmlFor="quick-etr-note"
              className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
            >
              KET. ESTIMASI READY
            </label>
            <input
              id="quick-etr-note"
              type="text"
              list="etr-note-suggestions"
              value={etrNote}
              onChange={(e) => setEtrNote(e.target.value)}
              placeholder="Troubleshooting / Rec. Part..."
              aria-label="Keterangan Estimasi Ready"
              className="w-full px-2.5 py-2 md:py-1.5 text-sm md:text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-1">
            <button
              type="submit"
              className="w-full px-4 py-2.5 md:py-1.5 min-h-[42px] md:min-h-[30px] text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Pindah ke BD
            </button>
          </div>
        </div>

        {/* Row 3: HM, KM, MR -> PR -> PO -> Status Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-[0.65fr_0.65fr_1.05fr_0.85fr_0.85fr_1.05fr] gap-2 items-end pt-1 border-t border-slate-200/70 dark:border-slate-700/70">
          <div>
            <label
              htmlFor="quick-hm-bd"
              className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
            >
              HM
            </label>
            <input
              id="quick-hm-bd"
              type="text"
              inputMode="decimal"
              value={hm}
              onChange={(e) => setHm(e.target.value)}
              placeholder="HM..."
              aria-label="HM Unit BD"
              className="w-full px-2.5 py-2 md:py-1.5 text-sm md:text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label
              htmlFor="quick-km-bd"
              className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
            >
              KM
            </label>
            <input
              id="quick-km-bd"
              type="text"
              inputMode="decimal"
              value={km}
              onChange={(e) => setKm(e.target.value)}
              placeholder="KM..."
              aria-label="KM Unit BD"
              className="w-full px-2.5 py-2 md:py-1.5 text-sm md:text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="col-span-2 sm:col-span-1">
            <label
              htmlFor="quick-mr-bd"
              className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
            >
              NOMOR MR
            </label>
            <CompactMrInput
              id="quick-mr-bd"
              value={mrNumbers}
              onChange={setMrNumbers}
              placeholder="MR-001..."
              ariaLabel="Nomor MR Unit BD"
            />
          </div>

          <div>
            <label
              htmlFor="quick-pr-number"
              className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
            >
              NOMOR PR
            </label>
            <input
              id="quick-pr-number"
              type="text"
              value={prNumber}
              onChange={(e) => setPrNumber(e.target.value.toUpperCase())}
              placeholder="PR-..."
              aria-label="Nomor PR Unit BD"
              className="w-full px-2.5 py-2 md:py-1.5 text-sm md:text-xs font-mono uppercase bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:normal-case placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label
              htmlFor="quick-po-number"
              className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
            >
              NOMOR PO
            </label>
            <input
              id="quick-po-number"
              type="text"
              value={poNumber}
              onChange={(e) => setPoNumber(e.target.value.toUpperCase())}
              placeholder="PO-..."
              aria-label="Nomor PO Unit BD"
              className="w-full px-2.5 py-2 md:py-1.5 text-sm md:text-xs font-mono uppercase bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:normal-case placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="col-span-2 sm:col-span-1">
            <label
              htmlFor="quick-part-status"
              className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
            >
              STATUS (MR - PR - PO)
            </label>
            <select
              id="quick-part-status"
              value={partStatus}
              onChange={(e) => setPartStatus(e.target.value as PartStatus)}
              aria-label="Status part MR PR PO"
              className="w-full px-2 py-2 md:py-1.5 text-sm md:text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="" className="bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300">-- Status Part --</option>
              {PART_STATUS_CATALOG.map((item) => (
                <option key={item.code} value={item.code} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                  {item.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Optional Collapsible Component & Activity Strip */}
        <div className="pt-1 border-t border-slate-200/70 dark:border-slate-700/70">
          <button
            type="button"
            onClick={() => setShowQuickComponentFields((prev) => !prev)}
            className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
          >
            {showQuickComponentFields ? (
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>
              Komponen, Sub Komponen &amp; Activity Perbaikan (Opsional)
              {komponen.trim() || activityPerbaikan.trim() ? ' — Sudah Diisi' : ''}
            </span>
          </button>

          {showQuickComponentFields && (
            <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 items-end">
              <ComponentCascadeFields
                key="quick-bd-component"
                idPrefix="quick-bd"
                komponen={komponen}
                subKomponen={subKomponen}
                detailSubKomponen={detailSubKomponen}
                onChange={(next) => {
                  setKomponen(next.komponen);
                  setSubKomponen(next.subKomponen);
                  setDetailSubKomponen(next.detailSubKomponen);
                }}
                labelClassName="block text-[11px] font-semibold text-slate-600 dark:text-slate-300"
              />
              <div className="sm:col-span-2 lg:col-span-3">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label
                    htmlFor="quick-activity-bd"
                    className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300"
                  >
                    ACTIVITY PERBAIKAN
                  </label>
                  <span className="text-[10px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                    {activityPerbaikan.length}/4000
                  </span>
                </div>
                <textarea
                  id="quick-activity-bd"
                  rows={3}
                  maxLength={4000}
                  value={activityPerbaikan}
                  onChange={(e) => setActivityPerbaikan(e.target.value)}
                  placeholder="Rencana / progres perbaikan detail (bisa tulis beberapa baris)..."
                  className="w-full min-h-[68px] resize-y px-2.5 py-2 md:py-1.5 text-sm md:text-xs leading-relaxed bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>
          )}
        </div>

        {formError && (
          <p className="text-xs text-red-600 dark:text-red-400 font-medium">{formError}</p>
        )}

        {restoredDraft && (
          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded text-[11px] text-amber-900 dark:text-amber-200">
            <span>Draf input BD terakhir dipulihkan otomatis.</span>
            <button
              type="button"
              onClick={handleClearDraft}
              className="inline-flex items-center gap-1 font-semibold text-amber-950 dark:text-amber-100 hover:underline cursor-pointer shrink-0"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Bersihkan Draf</span>
            </button>
          </div>
        )}
      </form>
        </>
      )}

      {/* Filter Toolbar for BD Table */}
      <div ref={listTopRef} className="px-3.5 sm:px-4 py-2 border-b border-slate-200 dark:border-slate-800 space-y-1.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="relative flex-1 sm:max-w-xs">
            <Search
              className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={bdSearch}
              onChange={(e) => setBdSearch(e.target.value)}
              placeholder="Cari unit, lokasi, MR, PIC, keterangan..."
              aria-label="Filter unit BD"
              className="w-full pl-8 pr-3 py-2 md:py-1 text-sm md:text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md">
              {(['ALL', 'PMSC', 'PMVV'] as const).map((grp) => (
                <button
                  key={grp}
                  type="button"
                  onClick={() => setGroupFilter(grp)}
                  className={`min-h-[32px] md:min-h-0 px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    groupFilter === grp
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {grp === 'ALL' ? 'Semua' : grp}
                </button>
              ))}
            </div>

            <select
              id="bd-status-filter"
              aria-label="Filter status unit BD"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | BdStatus)}
              className="flex-1 sm:flex-initial px-2.5 py-1.5 md:px-2 md:py-1 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600 sm:max-w-[210px]"
            >
              <option value="ALL" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Status: Semua ({bdRecords.length})</option>
              {BD_STATUS_CATALOG.map((item) => (
                <option key={item.code} value={item.code} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                  {item.code} - {item.label} ({bdRecords.filter((r) => r.status === item.code).length})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Row 2: Filter Estimasi, Ket. Estimasi, Lokasi, Status Part, PIC, Urutan */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5 text-xs">
          <select
            id="bd-etr-filter"
            aria-label="Filter estimasi ready unit BD"
            value={etrFilter}
            onChange={(e) => setEtrFilter(e.target.value as EtrFilterMode)}
            className={`px-2 py-1.5 md:py-1 text-xs rounded-md border focus:outline-none focus:ring-2 focus:ring-blue-600 ${
              etrFilter !== 'ALL'
                ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-300 dark:border-blue-800 text-blue-900 dark:text-blue-200 font-medium'
                : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
            }`}
          >
            <option value="ALL" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
              Estimasi: Semua ({bdRecords.length})
            </option>
            <option value="HAS_ETR" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
              Ada Estimasi Ready ({etrStats.hasEtr})
            </option>
            <option value="NO_ETR" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
              Belum Ada Estimasi ({etrStats.noEtr})
            </option>
            <option value="OVERDUE" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
              ETR Lewat / Overdue ({etrStats.overdue})
            </option>
            <option value="ON_TRACK" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
              ETR On-Track ({etrStats.onTrack})
            </option>
          </select>

          <select
            id="bd-etr-note-filter"
            aria-label="Filter keterangan estimasi ready"
            value={etrNoteFilter}
            onChange={(e) => setEtrNoteFilter(e.target.value)}
            className={`px-2 py-1.5 md:py-1 text-xs rounded-md border focus:outline-none focus:ring-2 focus:ring-blue-600 ${
              etrNoteFilter !== 'ALL'
                ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-300 dark:border-blue-800 text-blue-900 dark:text-blue-200 font-medium'
                : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
            }`}
          >
            <option value="ALL" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
              Ket. Estimasi: Semua
            </option>
            {etrNoteStats.map(([note, count]) => (
              <option key={note} value={note} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                {note} ({count})
              </option>
            ))}
            {etrNoteFilter !== 'ALL' && !etrNoteStats.some(([n]) => n === etrNoteFilter) && (
              <option value={etrNoteFilter} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                {etrNoteFilter} (0)
              </option>
            )}
          </select>

          <select
            id="bd-lokasi-filter"
            aria-label="Filter lokasi unit BD"
            value={lokasiFilter}
            onChange={(e) => setLokasiFilter(e.target.value)}
            className={`px-2 py-1.5 md:py-1 text-xs rounded-md border focus:outline-none focus:ring-2 focus:ring-blue-600 ${
              lokasiFilter !== 'ALL'
                ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-300 dark:border-blue-800 text-blue-900 dark:text-blue-200 font-medium'
                : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
            }`}
          >
            <option value="ALL" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
              Lokasi: Semua
            </option>
            {lokasiStats.emptyCount > 0 && (
              <option value="__EMPTY__" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                Lokasi Belum Diisi ({lokasiStats.emptyCount})
              </option>
            )}
            {lokasiStats.entries.map(([loc, count]) => (
              <option key={loc} value={loc} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                {loc} ({count})
              </option>
            ))}
            {lokasiFilter !== 'ALL' &&
              lokasiFilter !== '__EMPTY__' &&
              !lokasiStats.entries.some(([l]) => l === lokasiFilter) && (
                <option value={lokasiFilter} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                  {lokasiFilter} (0)
                </option>
              )}
          </select>

          <select
            id="bd-part-filter"
            aria-label="Filter status part unit BD"
            value={partFilter}
            onChange={(e) => setPartFilter(e.target.value as PartFilterMode)}
            className={`px-2 py-1.5 md:py-1 text-xs rounded-md border focus:outline-none focus:ring-2 focus:ring-blue-600 ${
              partFilter !== 'ALL'
                ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-300 dark:border-blue-800 text-blue-900 dark:text-blue-200 font-medium'
                : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
            }`}
          >
            <option value="ALL" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
              Status Part: Semua
            </option>
            <option value="B1_NO_MR" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
              B1 Belum Ada MR ({partStats.b1NoMr})
            </option>
            <option value="WAIT_PR_PO" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
              Wait PR / PO ({partStats.waitPrPo})
            </option>
            <option value="IN_TRANSIT" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
              Dalam Pengiriman ({partStats.inTransit})
            </option>
            <option value="READY_STOCK" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
              Part Ready / Stock ({partStats.readyStock})
            </option>
          </select>

          <select
            id="bd-pic-filter"
            aria-label="Filter PIC mekanik unit BD"
            value={picFilter}
            onChange={(e) => setPicFilter(e.target.value)}
            className={`px-2 py-1.5 md:py-1 text-xs rounded-md border focus:outline-none focus:ring-2 focus:ring-blue-600 ${
              picFilter !== 'ALL'
                ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-300 dark:border-blue-800 text-blue-900 dark:text-blue-200 font-medium'
                : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
            }`}
          >
            <option value="ALL" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
              PIC: Semua
            </option>
            {picStats.emptyCount > 0 && (
              <option value="__EMPTY__" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                Tanpa PIC Mekanik ({picStats.emptyCount})
              </option>
            )}
            {picStats.entries.map(([pic, count]) => (
              <option key={pic} value={pic} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                {pic} ({count})
              </option>
            ))}
            {picFilter !== 'ALL' &&
              picFilter !== '__EMPTY__' &&
              !picStats.entries.some(([p]) => p === picFilter) && (
                <option value={picFilter} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                  {picFilter} (0)
                </option>
              )}
          </select>

          <select
            id="bd-sort-select"
            aria-label="Urutkan daftar unit BD"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as BdSortMode)}
            className={`px-2 py-1.5 md:py-1 text-xs rounded-md border focus:outline-none focus:ring-2 focus:ring-blue-600 ${
              sortBy !== 'DEFAULT'
                ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-300 dark:border-indigo-800 text-indigo-900 dark:text-indigo-200 font-medium'
                : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
            }`}
          >
            <option value="DEFAULT" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
              Urut: Terbaru
            </option>
            <option value="ETR_SOONEST" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
              Urut: Estimasi Terdekat
            </option>
            <option value="AGING_DESC" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
              Urut: Aging Terlama
            </option>
          </select>
        </div>

        {/* Row 3: Quick Toggle Chips, Reset & Counter */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                setEtrFilter((prev) => (prev === 'HAS_ETR' ? 'ALL' : 'HAS_ETR'))
              }
              className={`min-h-[30px] md:min-h-0 px-2.5 py-1 font-medium rounded border transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                etrFilter === 'HAS_ETR'
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 border-emerald-300 dark:border-emerald-800 font-semibold'
                  : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
            >
              Ada Estimasi Ready ({etrStats.hasEtr})
            </button>

            <button
              type="button"
              onClick={() =>
                setEtrFilter((prev) => (prev === 'OVERDUE' ? 'ALL' : 'OVERDUE'))
              }
              className={`min-h-[30px] md:min-h-0 px-2.5 py-1 font-medium rounded border transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                etrFilter === 'OVERDUE'
                  ? 'bg-red-50 dark:bg-red-950/60 text-red-800 dark:text-red-200 border-red-300 dark:border-red-800 font-semibold'
                  : etrStats.overdue > 0
                  ? 'bg-white dark:bg-slate-800 text-red-700 dark:text-red-300 border-red-200 dark:border-red-900/70 hover:bg-red-50/70 dark:hover:bg-red-950/40'
                  : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
            >
              ETR Lewat ({etrStats.overdue})
            </button>

            <button
              type="button"
              onClick={() => setOnlyWithMr((prev) => !prev)}
              className={`min-h-[30px] md:min-h-0 px-2.5 py-1 font-medium rounded border transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                onlyWithMr
                  ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-200 border-blue-300 dark:border-blue-800 font-semibold'
                  : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
            >
              Ada Nomor MR ({withMrCount})
            </button>

            <button
              type="button"
              onClick={() => setOnlyAgingOver6h((prev) => !prev)}
              className={`min-h-[30px] md:min-h-0 px-2.5 py-1 font-medium rounded border transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                onlyAgingOver6h
                  ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border-amber-300 dark:border-amber-800 font-semibold'
                  : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
            >
              Aging ≥ 6 Jam ({agingOver6hCount})
            </button>
          </div>

          <div className="flex items-center gap-2 ml-auto">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>Reset Filter</span>
              </button>
            )}
            <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
              Menampilkan {filteredBdRecords.length} dari {bdRecords.length} unit BD
            </span>
          </div>
        </div>
      </div>

      {/* MOBILE CARD LIST VIEW (< md) */}
      <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
        {filteredBdRecords.length === 0 ? (
          <div className="py-12 px-4 text-center">
            <div className="max-w-xs mx-auto space-y-2">
              <div className="w-10 h-10 mx-auto rounded-md bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-400">
                <Wrench className="w-5 h-5" aria-hidden="true" />
              </div>
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                {bdRecords.length === 0
                  ? 'Belum ada unit BD saat ini'
                  : 'Tidak ada data BD yang sesuai filter'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {bdRecords.length === 0
                  ? readOnly
                    ? 'Belum ada unit BD yang tercatat saat ini.'
                    : 'Ketuk Tambah Unit BD Cepat di atas atau tombol Input BD di bawah layar.'
                  : 'Ubah kata kunci pencarian atau reset filter di atas.'}
              </p>
              {bdRecords.length > 0 && hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 rounded-md cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Reset Semua Filter</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          filteredBdRecords.map((rec, idx) => {
            const stStyle = BD_STATUS_STYLES[rec.status];
            const split = computeBdTimeSplit(rec, nowMs);
            const severity = getAgingSeverity(split.totalMinutes);
            const etrStatus = computeEtrStatus(rec.tanggalBd, rec.jamBd, rec.etr, nowMs);
            const isRecentNew = recentNewIdSet.has(rec.id);

            return (
              <div
                key={rec.id}
                className={`p-3.5 space-y-3 transition-colors ${
                  isRecentNew ? 'bg-blue-50/70 dark:bg-blue-950/35' : 'bg-white dark:bg-slate-900'
                }`}
              >
                {/* Card Top Row: No, Unit, Durasi, & RFU / Delete Actions */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center flex-wrap gap-1.5 min-w-0">
                    <span className="text-xs font-mono tabular-nums text-slate-400 dark:text-slate-500">
                      #{idx + 1}
                    </span>
                    <span className="text-sm font-mono font-bold text-slate-900 dark:text-slate-100 truncate">
                      {rec.unitCode}
                    </span>
                    {isRecentNew && (
                      <span className="px-1.5 py-0.5 text-[10px] font-bold tracking-wide bg-blue-600 text-white rounded shrink-0">
                        BARU
                      </span>
                    )}
                    <span
                      className={`px-1.5 py-0.5 text-[11px] font-mono tabular-nums rounded border shrink-0 ${
                        severity === 'critical'
                          ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border-red-200 dark:border-red-900 font-semibold'
                          : severity === 'warning'
                          ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-900 font-medium'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {formatDurationId(split.totalMinutes)}
                    </span>
                    {etrStatus?.isOverdue && (
                      <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900 rounded shrink-0">
                        Lewat ETR +{formatDurationId(etrStatus.deltaMinutes)}
                      </span>
                    )}
                  </div>

                  {!readOnly && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onMarkRfu(rec.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[38px] text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 active:bg-emerald-100 dark:active:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-900 rounded-md cursor-pointer whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>RFU</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onCancelBd(rec.id)}
                        aria-label={`Batalkan BD ${rec.unitCode}`}
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Jam BD & Status Row */}
                <div className="grid grid-cols-[100px_1fr] gap-2 items-center">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                      JAM BD
                    </label>
                    <Time24Input
                      value={rec.jamBd}
                      disabled={readOnly}
                      ariaLabel={`Jam BD ${rec.unitCode}`}
                      onChange={(val) => onUpdateBd(rec.id, { jamBd: val })}
                      className="w-full px-2.5 py-2 text-sm font-mono tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none disabled:cursor-default"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                      STATUS
                    </label>
                    <select
                      value={rec.status}
                      disabled={readOnly}
                      aria-label={`Status BD ${rec.unitCode}`}
                      onChange={(e) =>
                        onUpdateBd(rec.id, { status: e.target.value as BdStatus })
                      }
                      className={`w-full px-2.5 py-2 text-sm font-medium rounded-md border focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:opacity-95 disabled:cursor-default ${stStyle.bg} ${stStyle.text} ${stStyle.border}`}
                    >
                      {BD_STATUS_CATALOG.map((item) => (
                        <option key={item.code} value={item.code} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                          {item.code} - {item.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* HM & KM */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                      HM
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={rec.hm ?? ''}
                      disabled={readOnly}
                      aria-label={`HM ${rec.unitCode}`}
                      placeholder={readOnly ? '—' : 'HM...'}
                      onChange={(e) => onUpdateBd(rec.id, { hm: e.target.value })}
                      className="w-full px-2.5 py-2 text-sm font-mono tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-500 disabled:cursor-default"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                      KM
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={rec.km ?? ''}
                      disabled={readOnly}
                      aria-label={`KM ${rec.unitCode}`}
                      placeholder={readOnly ? '—' : 'KM...'}
                      onChange={(e) => onUpdateBd(rec.id, { km: e.target.value })}
                      className="w-full px-2.5 py-2 text-sm font-mono tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-500 disabled:cursor-default"
                    />
                  </div>
                </div>

                {/* PIC Mekanik, ETR & Ket. Estimasi Ready */}
                <div className="space-y-2">
                  <div className="grid grid-cols-[1fr_100px] gap-2 items-center">
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                        PIC MEKANIK
                      </label>
                      <input
                        type="text"
                        value={rec.picMekanik ?? ''}
                        disabled={readOnly}
                        aria-label={`PIC mekanik ${rec.unitCode}`}
                        placeholder={readOnly ? '—' : 'Nama mekanik...'}
                        onChange={(e) => onUpdateBd(rec.id, { picMekanik: e.target.value })}
                        className="w-full px-2.5 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 disabled:cursor-default"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                        ETR (24:00)
                      </label>
                      <Time24Input
                        value={rec.etr ?? ''}
                        allowEmpty
                        disabled={readOnly}
                        ariaLabel={`ETR ${rec.unitCode}`}
                        placeholder={readOnly ? '—' : 'HH:mm'}
                        onChange={(val) => onUpdateBd(rec.id, { etr: val })}
                        className="w-full px-2.5 py-2 text-sm font-mono tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none disabled:cursor-default"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                      KET. ESTIMASI READY
                    </label>
                    <input
                      type="text"
                      list="etr-note-suggestions"
                      value={rec.etrNote ?? ''}
                      disabled={readOnly}
                      aria-label={`Keterangan Estimasi Ready ${rec.unitCode}`}
                      placeholder={readOnly ? '—' : 'Troubleshooting / Recommended Part...'}
                      onChange={(e) => onUpdateBd(rec.id, { etrNote: e.target.value })}
                      className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 disabled:cursor-default"
                    />
                  </div>
                </div>

                {/* Lokasi & Nomor MR */}
                <div className="grid grid-cols-1 gap-2">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                      POSISI / LOKASI
                    </label>
                    <input
                      type="text"
                      list="bd-location-suggestions"
                      value={rec.lokasi ?? ''}
                      disabled={readOnly}
                      aria-label={`Posisi atau lokasi BD ${rec.unitCode}`}
                      placeholder={readOnly ? '—' : 'Isi posisi / lokasi...'}
                      onChange={(e) => onUpdateBd(rec.id, { lokasi: e.target.value })}
                      className="w-full px-2.5 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 disabled:cursor-default"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                        ITEM · MR · PR / PO · STATUS ({getNonEmptyPartLines(rec).length} baris)
                      </span>
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() => setEditingPartRecordId(rec.id)}
                          className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          Kelola Multi Baris
                        </button>
                      )}
                    </div>

                    {getNonEmptyPartLines(rec).length > 1 ? (
                      <div className="border border-slate-200 dark:border-slate-700 rounded-md divide-y divide-slate-100 dark:divide-slate-800 bg-slate-50/70 dark:bg-slate-800/60">
                        {getNonEmptyPartLines(rec).map((pl, plIdx) => (
                          <div key={pl.id || plIdx} className="px-2.5 py-1.5 text-[11px] space-y-0.5">
                            {pl.item?.trim() && (
                              <div className="font-semibold text-slate-800 dark:text-slate-200">{pl.item.trim()}</div>
                            )}
                            <div className="font-mono text-slate-700 dark:text-slate-300">
                              {pl.mr || '-'} · {pl.prPo || '-'}
                            </div>
                            {pl.status && (
                              <div className="text-slate-600 dark:text-slate-400 font-medium">{pl.status}</div>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <>
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                            NOMOR MR
                          </label>
                          {readOnly ? (
                            <div className="w-full px-2.5 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-800 dark:text-slate-200">
                              {(rec.mrNumbers ?? []).join(', ') || '—'}
                            </div>
                          ) : (
                            <InlineTableMrCell
                              unitCode={rec.unitCode}
                              value={rec.mrNumbers ?? []}
                              onChange={(nextMr) => onUpdateBd(rec.id, { mrNumbers: nextMr })}
                            />
                          )}
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                              NOMOR PR
                            </label>
                            <input
                              type="text"
                              value={rec.prNumber ?? ''}
                              disabled={readOnly}
                              aria-label={`Nomor PR ${rec.unitCode}`}
                              placeholder={readOnly ? '—' : 'PR-...'}
                              onChange={(e) =>
                                onUpdateBd(rec.id, { prNumber: e.target.value.toUpperCase() })
                              }
                              className="w-full px-2.5 py-2 text-sm font-mono uppercase bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none text-slate-900 dark:text-slate-100 placeholder:normal-case placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-500 disabled:cursor-default"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                              NOMOR PO
                            </label>
                            <input
                              type="text"
                              value={rec.poNumber ?? ''}
                              disabled={readOnly}
                              aria-label={`Nomor PO ${rec.unitCode}`}
                              placeholder={readOnly ? '—' : 'PO-...'}
                              onChange={(e) =>
                                onUpdateBd(rec.id, { poNumber: e.target.value.toUpperCase() })
                              }
                              className="w-full px-2.5 py-2 text-sm font-mono uppercase bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none text-slate-900 dark:text-slate-100 placeholder:normal-case placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-500 disabled:cursor-default"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                            STATUS PART (MR - PR - PO)
                          </label>
                          <select
                            value={rec.partStatus ?? ''}
                            disabled={readOnly}
                            aria-label={`Status part ${rec.unitCode}`}
                            onChange={(e) =>
                              onUpdateBd(rec.id, { partStatus: e.target.value as PartStatus })
                            }
                            className={`w-full px-2.5 py-2 text-sm font-medium rounded-md border focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:opacity-95 disabled:cursor-default ${
                              PART_STATUS_STYLES[rec.partStatus ?? ''].bg
                            } ${PART_STATUS_STYLES[rec.partStatus ?? ''].text} ${
                              PART_STATUS_STYLES[rec.partStatus ?? ''].border
                            }`}
                          >
                            <option value="" className="bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300">
                              {readOnly ? '—' : '-- Pilih Status Part --'}
                            </option>
                            {PART_STATUS_CATALOG.map((item) => (
                              <option key={item.code} value={item.code} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                                {item.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                            NAMA PART UTAMA
                          </label>
                          <input
                            type="text"
                            value={rec.partName ?? ''}
                            disabled={readOnly}
                            aria-label={`Nama part utama ${rec.unitCode}`}
                            placeholder={readOnly ? '—' : 'Nama part yang dibutuhkan...'}
                            onChange={(e) => onUpdateBd(rec.id, { partName: e.target.value })}
                            className="w-full px-2.5 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 disabled:cursor-default"
                          />
                        </div>
                      </>
                    )}
                  </div>

                  {(split.waitingPartMinutes > 0 || split.isWaitingNow) && (
                    <div className="px-2.5 py-1.5 bg-amber-50/70 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 rounded text-[11px] font-mono tabular-nums text-amber-900 dark:text-amber-200">
                      Tunggu Part: <strong>{formatDurationId(split.waitingPartMinutes)}</strong>
                      {split.isWaitingNow ? ' (aktif)' : ''} · Kerja Mekanik:{' '}
                      <strong>{formatDurationId(split.activeRepairMinutes)}</strong>
                    </div>
                  )}

                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                      KETERANGAN
                    </label>
                    <input
                      type="text"
                      value={rec.keterangan}
                      disabled={readOnly}
                      aria-label={`Keterangan BD ${rec.unitCode}`}
                      placeholder={readOnly ? '—' : 'Isi keterangan...'}
                      onChange={(e) => onUpdateBd(rec.id, { keterangan: e.target.value })}
                      className="w-full px-2.5 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 focus:outline-none text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 disabled:cursor-default"
                    />
                  </div>

                  {/* Komponen & Activity Perbaikan saat BD aktif */}
                  <div className="p-2.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 rounded-md space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                        KOMPONEN &amp; ACTIVITY PERBAIKAN
                      </span>
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() => setEditingDetailRecordId(rec.id)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" aria-hidden="true" />
                          <span>{rec.komponen?.trim() || rec.activityPerbaikan?.trim() ? 'Ubah' : 'Isi Komponen'}</span>
                        </button>
                      )}
                    </div>
                    {(rec.komponen?.trim() || rec.subKomponen?.trim() || rec.detailSubKomponen?.trim()) ? (
                      <p className="text-xs text-slate-800 dark:text-slate-200 font-medium">
                        {[rec.komponen?.trim(), rec.subKomponen?.trim(), rec.detailSubKomponen?.trim()]
                          .filter(Boolean)
                          .join(' → ')}
                      </p>
                    ) : (
                      <p className="text-[11px] text-slate-400 dark:text-slate-500">
                        Komponen belum diisi
                      </p>
                    )}
                    {rec.activityPerbaikan?.trim() && (
                      <p className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-line break-words">
                        Activity: {rec.activityPerbaikan}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* DESKTOP INLINE EDITABLE SPREADSHEET TABLE (md+) */}
      <div ref={tableScrollRef} className="hidden md:block overflow-x-auto ops-scroll">
        <table className="w-full text-left border-collapse">
          <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800/90 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            <tr>
              <th className="py-2 pl-3.5 pr-1.5 w-9 font-mono">NO</th>
              <th className="py-2 px-1.5 w-[96px]">UNIT BD</th>
              <th className="py-2 px-1.5 w-[86px]">JAM &amp; DURASI</th>
              <th className="py-2 px-1.5 w-[112px] xl:w-[126px]">POSISI / LOKASI</th>
              <th className="py-2 px-1.5 w-[195px] xl:w-[230px]">ITEM · MR · PR/PO · STATUS</th>
              <th className="py-2 px-1.5 w-[116px] xl:w-[130px]">PIC &amp; ETR</th>
              <th className="py-2 px-1.5 min-w-[200px]">KETERANGAN</th>
              <th className="py-2 px-1.5 w-[146px] xl:w-[172px]">STATUS</th>
              {!readOnly && <th className="py-2 pl-1.5 pr-3.5 text-right w-[78px]">AKSI</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
            {filteredBdRecords.length === 0 ? (
              <tr>
                <td colSpan={readOnly ? 8 : 9} className="py-16 px-4 text-center">
                  <div className="max-w-sm mx-auto space-y-2">
                    <div className="w-9 h-9 mx-auto rounded-md bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-400">
                      <Wrench className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                      {bdRecords.length === 0
                        ? 'Belum ada unit BD saat ini'
                        : 'Tidak ada data BD yang sesuai filter'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {bdRecords.length === 0
                        ? readOnly
                          ? 'Belum ada unit BD yang tercatat saat ini.'
                          : 'Pilih unit dari panel Unit Running atau ketik kode unit pada form di atas untuk memindahkannya ke daftar BD.'
                        : 'Ubah kata kunci pencarian atau reset filter di atas.'}
                    </p>
                    {bdRecords.length > 0 && hasActiveFilters && (
                      <button
                        type="button"
                        onClick={handleResetFilters}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 border border-blue-200 dark:border-blue-800 rounded-md cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Reset Semua Filter</span>
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ) : (
              filteredBdRecords.map((rec, idx) => {
                const stStyle = BD_STATUS_STYLES[rec.status];
                const split = computeBdTimeSplit(rec, nowMs);
                const severity = getAgingSeverity(split.totalMinutes);
                const etrStatus = computeEtrStatus(rec.tanggalBd, rec.jamBd, rec.etr, nowMs);
                const isRecentNew = recentNewIdSet.has(rec.id);

                return (
                  <tr
                    key={rec.id}
                    className={`transition-colors align-top ${
                      isRecentNew
                        ? 'bg-blue-50/70 dark:bg-blue-950/35 hover:bg-blue-50 dark:hover:bg-blue-950/50'
                        : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="py-2.5 pl-3.5 pr-1.5 font-mono tabular-nums text-slate-400 dark:text-slate-500">
                      {idx + 1}
                    </td>

                    <td className="py-2.5 px-1.5 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {rec.unitCode}
                        </span>
                        {isRecentNew && (
                          <span className="px-1 py-0.5 text-[9px] font-bold tracking-wide bg-blue-600 text-white rounded">
                            BARU
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] font-medium text-slate-400 dark:text-slate-500">
                        {rec.fleetGroup}
                      </div>
                      <div className="mt-1 space-y-0.5 w-[96px]">
                        <div className="flex items-center gap-1">
                          <span className="text-[9px] font-semibold text-slate-400 dark:text-slate-500 w-5 shrink-0">
                            HM
                          </span>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={rec.hm ?? ''}
                            disabled={readOnly}
                            aria-label={`HM ${rec.unitCode}`}
                            placeholder={readOnly ? '—' : 'HM'}
                            onChange={(e) => onUpdateBd(rec.id, { hm: e.target.value })}
                            className="w-full px-1 py-0.5 text-[10px] font-mono tabular-nums bg-slate-50/70 dark:bg-slate-950/70 hover:bg-white dark:hover:bg-slate-950 focus:bg-white dark:focus:bg-slate-950 border border-slate-200/80 dark:border-slate-700 focus:border-blue-600 rounded focus:outline-none text-slate-800 dark:text-slate-200 placeholder:text-slate-400 dark:placeholder:text-slate-500 disabled:cursor-default"
                          />
                        </div>
                        <div className="flex items-center gap-1">
                          <span className="text-[9px] font-semibold text-slate-400 dark:text-slate-500 w-5 shrink-0">
                            KM
                          </span>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={rec.km ?? ''}
                            disabled={readOnly}
                            aria-label={`KM ${rec.unitCode}`}
                            placeholder={readOnly ? '—' : 'KM'}
                            onChange={(e) => onUpdateBd(rec.id, { km: e.target.value })}
                            className="w-full px-1 py-0.5 text-[10px] font-mono tabular-nums bg-slate-50/70 dark:bg-slate-950/70 hover:bg-white dark:hover:bg-slate-950 focus:bg-white dark:focus:bg-slate-950 border border-slate-200/80 dark:border-slate-700 focus:border-blue-600 rounded focus:outline-none text-slate-800 dark:text-slate-200 placeholder:text-slate-400 dark:placeholder:text-slate-500 disabled:cursor-default"
                          />
                        </div>
                      </div>
                    </td>

                    <td className="py-2 px-1.5">
                      <div className="space-y-1">
                        <Time24Input
                          value={rec.jamBd}
                          disabled={readOnly}
                          ariaLabel={`Jam BD ${rec.unitCode}`}
                          onChange={(val) => onUpdateBd(rec.id, { jamBd: val })}
                          className="w-full px-1.5 py-0.5 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100 bg-transparent hover:bg-white dark:hover:bg-slate-950 focus:bg-white dark:focus:bg-slate-950 border border-transparent hover:border-slate-200 dark:hover:border-slate-700 focus:border-blue-600 rounded focus:outline-none disabled:hover:bg-transparent disabled:hover:border-transparent disabled:cursor-default"
                        />
                        <span
                          title={`BD sejak ${rec.tanggalBd} ${rec.jamBd}`}
                          className={`inline-block px-1.5 py-0.5 text-[10px] font-mono tabular-nums rounded border whitespace-nowrap ${
                            severity === 'critical'
                              ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border-red-200 dark:border-red-900 font-semibold'
                              : severity === 'warning'
                              ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-900 font-medium'
                              : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {formatDurationId(split.totalMinutes)}
                        </span>
                        {(split.waitingPartMinutes > 0 || split.isWaitingNow) && (
                          <div className="text-[10px] font-mono tabular-nums leading-tight space-y-0.5">
                            <div className="text-amber-700 dark:text-amber-400 font-medium">
                              Part: {formatDurationId(split.waitingPartMinutes)}
                              {split.isWaitingNow ? '●' : ''}
                            </div>
                            <div className="text-slate-500 dark:text-slate-400">
                              Kerja: {formatDurationId(split.activeRepairMinutes)}
                            </div>
                          </div>
                        )}
                      </div>
                    </td>

                    <td className="py-2 px-1.5">
                      <input
                        type="text"
                        list="bd-location-suggestions"
                        value={rec.lokasi ?? ''}
                        disabled={readOnly}
                        aria-label={`Posisi atau lokasi BD ${rec.unitCode}`}
                        placeholder={readOnly ? '—' : 'Lokasi...'}
                        onChange={(e) => onUpdateBd(rec.id, { lokasi: e.target.value })}
                        className="w-full px-1.5 py-1 text-xs bg-transparent hover:bg-white dark:hover:bg-slate-950 focus:bg-white dark:focus:bg-slate-950 border border-transparent hover:border-slate-200 dark:hover:border-slate-700 focus:border-blue-600 rounded focus:outline-none text-slate-800 dark:text-slate-200 placeholder:text-slate-400 dark:placeholder:text-slate-500 disabled:hover:bg-transparent disabled:hover:border-transparent disabled:cursor-default"
                      />
                    </td>

                    <td className="py-2 px-1.5 space-y-1">
                      {getNonEmptyPartLines(rec).length > 1 ? (
                        <div className="space-y-1">
                          <div className="border border-slate-200 dark:border-slate-700 rounded divide-y divide-slate-100 dark:divide-slate-800 bg-slate-50/60 dark:bg-slate-800/50 max-h-32 overflow-y-auto ops-scroll">
                            {getNonEmptyPartLines(rec).map((pl, plIdx) => (
                              <div key={pl.id || plIdx} className="px-1.5 py-1 text-[10px] leading-snug">
                                {pl.item?.trim() && (
                                  <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                                    {pl.item.trim()}
                                  </div>
                                )}
                                <div className="font-mono text-slate-700 dark:text-slate-300 truncate">
                                  {pl.mr || '-'} | {pl.prPo || '-'}
                                </div>
                                {pl.status && (
                                  <div className="text-slate-600 dark:text-slate-400 truncate">{pl.status}</div>
                                )}
                              </div>
                            ))}
                          </div>
                          {!readOnly && (
                            <button
                              type="button"
                              onClick={() => setEditingPartRecordId(rec.id)}
                              className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                            >
                              <Plus className="w-3 h-3" aria-hidden="true" />
                              <span>Kelola {getNonEmptyPartLines(rec).length} Baris Part / Excel</span>
                            </button>
                          )}
                        </div>
                      ) : (
                        <>
                          {readOnly ? (
                            <div className="px-1.5 py-0.5 text-[11px] font-mono text-slate-800 dark:text-slate-200 truncate">
                              {(rec.mrNumbers ?? []).join(', ') || '—'}
                            </div>
                          ) : (
                            <InlineTableMrCell
                              unitCode={rec.unitCode}
                              value={rec.mrNumbers ?? []}
                              onChange={(nextMr) => onUpdateBd(rec.id, { mrNumbers: nextMr })}
                            />
                          )}
                          <div className="grid grid-cols-2 gap-1">
                            <input
                              type="text"
                              value={rec.prNumber ?? ''}
                              disabled={readOnly}
                              aria-label={`Nomor PR ${rec.unitCode}`}
                              placeholder={readOnly ? 'PR: —' : 'PR...'}
                              onChange={(e) =>
                                onUpdateBd(rec.id, { prNumber: e.target.value.toUpperCase() })
                              }
                              className="w-full px-1.5 py-0.5 text-[11px] font-mono uppercase bg-slate-50/70 dark:bg-slate-950/70 hover:bg-white dark:hover:bg-slate-950 focus:bg-white dark:focus:bg-slate-950 border border-slate-200/80 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 focus:border-blue-600 rounded focus:outline-none text-slate-800 dark:text-slate-200 placeholder:normal-case placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-500 disabled:hover:bg-slate-50/70 dark:disabled:hover:bg-slate-950/70 disabled:hover:border-slate-200/80 dark:disabled:hover:border-slate-700 disabled:cursor-default"
                            />
                            <input
                              type="text"
                              value={rec.poNumber ?? ''}
                              disabled={readOnly}
                              aria-label={`Nomor PO ${rec.unitCode}`}
                              placeholder={readOnly ? 'PO: —' : 'PO...'}
                              onChange={(e) =>
                                onUpdateBd(rec.id, { poNumber: e.target.value.toUpperCase() })
                              }
                              className="w-full px-1.5 py-0.5 text-[11px] font-mono uppercase bg-slate-50/70 dark:bg-slate-950/70 hover:bg-white dark:hover:bg-slate-950 focus:bg-white dark:focus:bg-slate-950 border border-slate-200/80 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 focus:border-blue-600 rounded focus:outline-none text-slate-800 dark:text-slate-200 placeholder:normal-case placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-500 disabled:hover:bg-slate-50/70 dark:disabled:hover:bg-slate-950/70 disabled:hover:border-slate-200/80 dark:disabled:hover:border-slate-700 disabled:cursor-default"
                            />
                          </div>
                          <select
                            value={rec.partStatus ?? ''}
                            disabled={readOnly}
                            aria-label={`Status part ${rec.unitCode}`}
                            onChange={(e) =>
                              onUpdateBd(rec.id, { partStatus: e.target.value as PartStatus })
                            }
                            className={`w-full px-1.5 py-0.5 text-[11px] font-medium rounded border focus:outline-none focus:ring-1 focus:ring-blue-600 disabled:opacity-95 ${
                              readOnly ? 'cursor-default' : 'cursor-pointer'
                            } ${PART_STATUS_STYLES[rec.partStatus ?? ''].bg} ${
                              PART_STATUS_STYLES[rec.partStatus ?? ''].text
                            } ${PART_STATUS_STYLES[rec.partStatus ?? ''].border}`}
                          >
                            <option value="" className="bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400">
                              {readOnly ? '—' : '-- Status Part --'}
                            </option>
                            {PART_STATUS_CATALOG.map((item) => (
                              <option
                                key={item.code}
                                value={item.code}
                                className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                              >
                                {item.label}
                              </option>
                            ))}
                          </select>
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              value={rec.partName ?? ''}
                              disabled={readOnly}
                              aria-label={`Nama part utama ${rec.unitCode}`}
                              placeholder={readOnly ? '—' : 'Item / Nama part...'}
                              onChange={(e) => onUpdateBd(rec.id, { partName: e.target.value })}
                              className="w-full px-1.5 py-0.5 text-[11px] bg-transparent hover:bg-white dark:hover:bg-slate-950 focus:bg-white dark:focus:bg-slate-950 border border-transparent hover:border-slate-200 dark:hover:border-slate-700 focus:border-blue-600 rounded focus:outline-none text-slate-700 dark:text-slate-300 placeholder:text-slate-400 dark:placeholder:text-slate-500 disabled:hover:bg-transparent disabled:hover:border-transparent disabled:cursor-default"
                            />
                            {!readOnly && (
                              <button
                                type="button"
                                onClick={() => setEditingPartRecordId(rec.id)}
                                title="Tambah multi baris Item / MR / PR-PO / Status atau tempel dari Excel"
                                className="px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 border border-blue-200 dark:border-blue-800 rounded cursor-pointer whitespace-nowrap shrink-0"
                              >
                                + Baris
                              </button>
                            )}
                          </div>
                        </>
                      )}
                    </td>

                    <td className="py-2 px-1.5">
                      <div className="space-y-1">
                        <input
                          type="text"
                          value={rec.picMekanik ?? ''}
                          disabled={readOnly}
                          aria-label={`PIC Mekanik ${rec.unitCode}`}
                          placeholder={readOnly ? '—' : 'PIC mekanik...'}
                          onChange={(e) => onUpdateBd(rec.id, { picMekanik: e.target.value })}
                          className="w-full px-1.5 py-0.5 text-xs bg-transparent hover:bg-white dark:hover:bg-slate-950 focus:bg-white dark:focus:bg-slate-950 border border-transparent hover:border-slate-200 dark:hover:border-slate-700 focus:border-blue-600 rounded focus:outline-none text-slate-800 dark:text-slate-200 placeholder:text-slate-400 dark:placeholder:text-slate-500 disabled:hover:bg-transparent disabled:hover:border-transparent disabled:cursor-default"
                        />
                        <div className="flex items-center gap-1 px-1.5">
                          <span className="text-[10px] font-medium text-slate-400 dark:text-slate-500 shrink-0">
                            ETR
                          </span>
                          <Time24Input
                            value={rec.etr ?? ''}
                            allowEmpty
                            disabled={readOnly}
                            ariaLabel={`ETR ${rec.unitCode}`}
                            placeholder="--:--"
                            onChange={(val) => onUpdateBd(rec.id, { etr: val })}
                            className={`w-full px-1 py-0.5 text-[11px] font-mono tabular-nums bg-transparent hover:bg-white dark:hover:bg-slate-950 focus:bg-white dark:focus:bg-slate-950 border border-transparent hover:border-slate-200 dark:hover:border-slate-700 focus:border-blue-600 rounded focus:outline-none disabled:hover:bg-transparent disabled:hover:border-transparent disabled:cursor-default ${
                              etrStatus?.isOverdue ? 'text-red-700 dark:text-red-400 font-semibold' : 'text-slate-700 dark:text-slate-300'
                            }`}
                          />
                        </div>
                        {etrStatus?.isOverdue && (
                          <div className="px-1.5 text-[10px] font-mono font-semibold text-red-700 dark:text-red-400">
                            +{formatDurationId(etrStatus.deltaMinutes)} lewat ETR
                          </div>
                        )}
                        <input
                          type="text"
                          list="etr-note-suggestions"
                          value={rec.etrNote ?? ''}
                          disabled={readOnly}
                          aria-label={`Keterangan Estimasi Ready ${rec.unitCode}`}
                          placeholder={readOnly ? '—' : 'Ket. ETR (Troubleshoot / Rec. Part)...'}
                          onChange={(e) => onUpdateBd(rec.id, { etrNote: e.target.value })}
                          className="w-full px-1.5 py-0.5 text-[11px] bg-transparent hover:bg-white dark:hover:bg-slate-950 focus:bg-white dark:focus:bg-slate-950 border border-transparent hover:border-slate-200 dark:hover:border-slate-700 focus:border-blue-600 rounded focus:outline-none text-slate-700 dark:text-slate-300 placeholder:text-slate-400 dark:placeholder:text-slate-500 disabled:hover:bg-transparent disabled:hover:border-transparent disabled:cursor-default"
                        />
                      </div>
                    </td>

                    <td className="py-2 px-1.5 space-y-1">
                      <textarea
                        rows={2}
                        value={rec.keterangan}
                        disabled={readOnly}
                        aria-label={`Keterangan BD ${rec.unitCode}`}
                        placeholder={readOnly ? '—' : 'Isi keterangan problem / keluhan...'}
                        onChange={(e) => onUpdateBd(rec.id, { keterangan: e.target.value })}
                        className="w-full px-2 py-1 text-xs leading-snug bg-slate-50/70 dark:bg-slate-950/70 hover:bg-white dark:hover:bg-slate-950 focus:bg-white dark:focus:bg-slate-950 border border-slate-200/80 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 focus:border-blue-600 rounded focus:outline-none text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 resize-y min-h-[44px] disabled:hover:bg-slate-50/70 dark:disabled:hover:bg-slate-950/70 disabled:hover:border-slate-200/80 dark:disabled:hover:border-slate-700 disabled:resize-none disabled:cursor-default"
                      />
                      {(rec.komponen?.trim() || rec.subKomponen?.trim() || rec.detailSubKomponen?.trim() || rec.activityPerbaikan?.trim()) && (
                        <div className="text-[10px] leading-snug text-slate-600 dark:text-slate-300 px-1 space-y-0.5">
                          {(rec.komponen?.trim() || rec.subKomponen?.trim() || rec.detailSubKomponen?.trim()) && (
                            <span className="font-semibold text-slate-700 dark:text-slate-200 block">
                              {[rec.komponen?.trim(), rec.subKomponen?.trim(), rec.detailSubKomponen?.trim()]
                                .filter(Boolean)
                                .join(' → ')}
                            </span>
                          )}
                          {rec.activityPerbaikan?.trim() && (
                            <div className="text-slate-500 dark:text-slate-400 whitespace-pre-line break-words">
                              Act: {rec.activityPerbaikan}
                            </div>
                          )}
                        </div>
                      )}
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() => setEditingDetailRecordId(rec.id)}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 border border-blue-200 dark:border-blue-800 rounded cursor-pointer whitespace-nowrap"
                        >
                          <Pencil className="w-2.5 h-2.5" aria-hidden="true" />
                          <span>
                            {rec.komponen?.trim() || rec.activityPerbaikan?.trim()
                              ? 'Edit Komponen & Activity'
                              : '+ Komponen & Activity'}
                          </span>
                        </button>
                      )}
                    </td>

                    <td className="py-2 px-1.5">
                      <select
                        value={rec.status}
                        disabled={readOnly}
                        aria-label={`Status BD ${rec.unitCode}`}
                        onChange={(e) =>
                          onUpdateBd(rec.id, { status: e.target.value as BdStatus })
                        }
                        className={`w-full px-2 py-1 text-xs font-medium rounded border focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:opacity-95 ${
                          readOnly ? 'cursor-default' : 'cursor-pointer'
                        } ${stStyle.bg} ${stStyle.text} ${stStyle.border}`}
                      >
                        {BD_STATUS_CATALOG.map((item) => (
                          <option key={item.code} value={item.code} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                            {item.code} - {item.label}
                          </option>
                        ))}
                      </select>
                    </td>

                    {!readOnly && (
                      <td className="py-2 pl-1.5 pr-3.5 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => onMarkRfu(rec.id)}
                            title="Unit selesai perbaikan (RFU) & kembali ke Unit Running"
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-900 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <RotateCcw className="w-3 h-3" aria-hidden="true" />
                            <span>RFU</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onCancelBd(rec.id)}
                            title="Batalkan input BD & kembalikan ke Unit Running"
                            aria-label={`Batalkan BD ${rec.unitCode}`}
                            className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 rounded transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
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

      <PartLinesEditorModal
        isOpen={!readOnly && Boolean(editingPartRecordId)}
        record={bdRecords.find((r) => r.id === editingPartRecordId) ?? null}
        onClose={() => setEditingPartRecordId(null)}
        onSave={(bdId, nextLines, nextNote) =>
          onUpdateBd(bdId, { partLines: nextLines, partNote: nextNote })
        }
      />

      <ActiveBdDetailModal
        isOpen={!readOnly && Boolean(editingDetailRecordId)}
        record={bdRecords.find((r) => r.id === editingDetailRecordId) ?? null}
        onClose={() => setEditingDetailRecordId(null)}
        onSave={(bdId, patch) => onUpdateBd(bdId, patch)}
      />
    </section>
  );
}
