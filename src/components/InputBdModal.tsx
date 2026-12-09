import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, RotateCcw, X } from 'lucide-react';
import {
  BD_LOCATION_SUGGESTIONS,
  BD_STATUS_CATALOG,
  ETR_NOTE_SUGGESTIONS,
  PART_STATUS_CATALOG,
} from '../data/initialUnits';
import { BdStatus, FleetUnit, PartStatus } from '../types/fleet';
import { getCurrentTimeHHMM } from '../utils/fleetUtils';
import { ComponentCascadeFields } from './ComponentCascadeFields';
import { StackedMrEditor } from './MrListInput';
import { Time24Input } from './Time24Input';

const MODAL_DRAFT_KEY = 'fleetbd_draft_input_bd_modal_v1';

interface InputBdDraft {
  unitCode: string;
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

function loadModalDraft(): InputBdDraft | null {
  try {
    const raw = localStorage.getItem(MODAL_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<InputBdDraft>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      unitCode: String(parsed.unitCode ?? ''),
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
  } catch {
    return null;
  }
}

function saveModalDraft(draft: InputBdDraft): void {
  try {
    localStorage.setItem(MODAL_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Ignore storage quota errors
  }
}

function clearModalDraft(): void {
  try {
    localStorage.removeItem(MODAL_DRAFT_KEY);
  } catch {
    // Ignore storage errors
  }
}

interface InputBdModalProps {
  isOpen: boolean;
  initialUnitCode: string | null;
  runningUnits: FleetUnit[];
  onClose: () => void;
  onSubmit: (payload: {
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
}

export function InputBdModal({
  isOpen,
  initialUnitCode,
  runningUnits,
  onClose,
  onSubmit,
}: InputBdModalProps) {
  const [unitCode, setUnitCode] = useState('');
  const [jamBd, setJamBd] = useState(getCurrentTimeHHMM());
  const [hm, setHm] = useState('');
  const [km, setKm] = useState('');
  const [lokasi, setLokasi] = useState('');
  const [mrNumbers, setMrNumbers] = useState<string[]>([]);
  const [prNumber, setPrNumber] = useState('');
  const [poNumber, setPoNumber] = useState('');
  const [partName, setPartName] = useState('');
  const [partStatus, setPartStatus] = useState<PartStatus>('');
  const [keterangan, setKeterangan] = useState('');
  const [komponen, setKomponen] = useState('');
  const [subKomponen, setSubKomponen] = useState('');
  const [detailSubKomponen, setDetailSubKomponen] = useState('');
  const [activityPerbaikan, setActivityPerbaikan] = useState('');
  const [showComponentFields, setShowComponentFields] = useState(false);
  const [status, setStatus] = useState<BdStatus>('B0');
  const [picMekanik, setPicMekanik] = useState('');
  const [etr, setEtr] = useState('');
  const [etrNote, setEtrNote] = useState('');
  const [error, setError] = useState('');
  const [restoredDraftNotice, setRestoredDraftNotice] = useState(false);
  const [otherUnitDraft, setOtherUnitDraft] = useState<InputBdDraft | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const saved = loadModalDraft();
    const hasMeaningfulContent = Boolean(
      saved &&
        (saved.hm.trim() ||
          saved.km.trim() ||
          saved.lokasi.trim() ||
          saved.partName.trim() ||
          saved.prNumber.trim() ||
          saved.poNumber.trim() ||
          saved.partStatus ||
          saved.keterangan.trim() ||
          saved.komponen.trim() ||
          saved.subKomponen.trim() ||
          saved.detailSubKomponen.trim() ||
          saved.activityPerbaikan.trim() ||
          saved.mrNumbers.length > 0 ||
          saved.picMekanik.trim() ||
          saved.etr.trim() ||
          saved.etrNote.trim() ||
          saved.status !== 'B0')
    );

    if (saved && hasMeaningfulContent && (!initialUnitCode || saved.unitCode === initialUnitCode)) {
      const validSavedUnit = runningUnits.some((u) => u.code === saved.unitCode);
      setUnitCode(validSavedUnit ? saved.unitCode : initialUnitCode ?? runningUnits[0]?.code ?? '');
      setJamBd(saved.jamBd || getCurrentTimeHHMM());
      setHm(saved.hm);
      setKm(saved.km);
      setLokasi(saved.lokasi);
      setMrNumbers(saved.mrNumbers);
      setPrNumber(saved.prNumber);
      setPoNumber(saved.poNumber);
      setPartName(saved.partName);
      setPartStatus(saved.partStatus);
      setKeterangan(saved.keterangan);
      setKomponen(saved.komponen);
      setSubKomponen(saved.subKomponen);
      setDetailSubKomponen(saved.detailSubKomponen);
      setActivityPerbaikan(saved.activityPerbaikan);
      setShowComponentFields(
        Boolean(saved.komponen.trim() || saved.activityPerbaikan.trim())
      );
      setStatus(saved.status);
      setPicMekanik(saved.picMekanik);
      setEtr(saved.etr);
      setEtrNote(saved.etrNote);
      setError('');
      setRestoredDraftNotice(true);
      setOtherUnitDraft(null);
      return;
    }

    setUnitCode(initialUnitCode ?? runningUnits[0]?.code ?? '');
    setJamBd(getCurrentTimeHHMM());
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
    setShowComponentFields(false);
    setStatus('B0');
    setPicMekanik('');
    setEtr('');
    setEtrNote('');
    setError('');
    setRestoredDraftNotice(false);
    setOtherUnitDraft(
      saved && hasMeaningfulContent && initialUnitCode && saved.unitCode !== initialUnitCode
        ? saved
        : null
    );
  }, [isOpen, initialUnitCode, runningUnits]);

  useEffect(() => {
    if (!isOpen) return;
    const hasMeaningfulContent = Boolean(
      hm.trim() ||
        km.trim() ||
        lokasi.trim() ||
        partName.trim() ||
        prNumber.trim() ||
        poNumber.trim() ||
        partStatus ||
        keterangan.trim() ||
        komponen.trim() ||
        subKomponen.trim() ||
        detailSubKomponen.trim() ||
        activityPerbaikan.trim() ||
        mrNumbers.length > 0 ||
        picMekanik.trim() ||
        etr.trim() ||
        etrNote.trim() ||
        status !== 'B0'
    );
    if (!hasMeaningfulContent) return;
    saveModalDraft({
      unitCode,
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
  }, [
    isOpen,
    unitCode,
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

  if (!isOpen) return null;

  const handleResetDraft = () => {
    clearModalDraft();
    setUnitCode(initialUnitCode ?? runningUnits[0]?.code ?? '');
    setJamBd(getCurrentTimeHHMM());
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
    setShowComponentFields(false);
    setStatus('B0');
    setPicMekanik('');
    setEtr('');
    setEtrNote('');
    setRestoredDraftNotice(false);
    setOtherUnitDraft(null);
  };

  const handleApplyOtherDraft = () => {
    if (!otherUnitDraft) return;
    const validSavedUnit = runningUnits.some((u) => u.code === otherUnitDraft.unitCode);
    setUnitCode(validSavedUnit ? otherUnitDraft.unitCode : runningUnits[0]?.code ?? '');
    setJamBd(otherUnitDraft.jamBd || getCurrentTimeHHMM());
    setHm(otherUnitDraft.hm);
    setKm(otherUnitDraft.km);
    setLokasi(otherUnitDraft.lokasi);
    setMrNumbers(otherUnitDraft.mrNumbers);
    setPrNumber(otherUnitDraft.prNumber);
    setPoNumber(otherUnitDraft.poNumber);
    setPartName(otherUnitDraft.partName);
    setPartStatus(otherUnitDraft.partStatus);
    setKeterangan(otherUnitDraft.keterangan);
    setKomponen(otherUnitDraft.komponen);
    setSubKomponen(otherUnitDraft.subKomponen);
    setDetailSubKomponen(otherUnitDraft.detailSubKomponen);
    setActivityPerbaikan(otherUnitDraft.activityPerbaikan);
    setShowComponentFields(
      Boolean(otherUnitDraft.komponen.trim() || otherUnitDraft.activityPerbaikan.trim())
    );
    setStatus(otherUnitDraft.status);
    setPicMekanik(otherUnitDraft.picMekanik);
    setEtr(otherUnitDraft.etr);
    setEtrNote(otherUnitDraft.etrNote);
    setRestoredDraftNotice(true);
    setOtherUnitDraft(null);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = onSubmit({
      unitCode,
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
      setError(res.message ?? 'Gagal memindahkan unit ke BD.');
      return;
    }
    clearModalDraft();
    setRestoredDraftNotice(false);
    setOtherUnitDraft(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40 dark:bg-slate-950/75 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-input-bd-title"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-2xl sm:rounded-lg shadow-lg overflow-hidden max-h-[92vh] sm:max-h-[90vh] flex flex-col">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div>
            <h2 id="modal-input-bd-title" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Input BD Unit
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Unit otomatis pindah dari Unit Running ke Unit BD.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal"
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleFormSubmit} className="p-4 sm:p-5 space-y-4 overflow-y-auto ops-scroll">
          {restoredDraftNotice && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-md text-[11px] text-amber-900 dark:text-amber-200">
              <span>Draf ketikan terakhir dipulihkan otomatis.</span>
              <button
                type="button"
                onClick={handleResetDraft}
                className="inline-flex items-center gap-1 font-semibold text-amber-950 dark:text-amber-100 hover:underline cursor-pointer shrink-0"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>Reset</span>
              </button>
            </div>
          )}

          {otherUnitDraft && !restoredDraftNotice && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 rounded-md text-[11px] text-blue-900 dark:text-blue-200">
              <span>
                Ada draf belum tersimpan untuk <strong>{otherUnitDraft.unitCode || 'unit sebelumnya'}</strong>.
              </span>
              <button
                type="button"
                onClick={handleApplyOtherDraft}
                className="font-semibold text-blue-800 dark:text-blue-300 hover:underline cursor-pointer shrink-0"
              >
                Pulihkan
              </button>
            </div>
          )}

          <datalist id="modal-bd-location-suggestions">
            {BD_LOCATION_SUGGESTIONS.map((loc) => (
              <option key={loc} value={loc} />
            ))}
          </datalist>

          <div>
            <label
              htmlFor="modal-unit-select"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
            >
              UNIT BD (Dari Unit Running)
            </label>
            {runningUnits.length === 0 ? (
              <p className="text-xs text-red-600 dark:text-red-400 py-2">
                Tidak ada unit tersisa di daftar Unit Running.
              </p>
            ) : (
              <select
                id="modal-unit-select"
                value={unitCode}
                onChange={(e) => {
                  setUnitCode(e.target.value);
                  setError('');
                }}
                className="w-full px-3 py-2 text-xs font-mono font-semibold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {runningUnits.map((u) => (
                  <option key={u.id} value={u.code} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                    {u.code}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="modal-jam-bd"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                JAM BD (Format 24:00)
              </label>
              <Time24Input
                id="modal-jam-bd"
                value={jamBd}
                onChange={setJamBd}
                required
                className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label
                htmlFor="modal-status-bd"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                STATUS
              </label>
              <select
                id="modal-status-bd"
                value={status}
                onChange={(e) => setStatus(e.target.value as BdStatus)}
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {BD_STATUS_CATALOG.map((item) => (
                  <option key={item.code} value={item.code} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                    {item.code} - {item.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="modal-hm-bd"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                HM (Hour Meter)
              </label>
              <input
                id="modal-hm-bd"
                type="text"
                inputMode="decimal"
                value={hm}
                onChange={(e) => setHm(e.target.value)}
                placeholder="Misal: 12450"
                className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label
                htmlFor="modal-km-bd"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                KM (Kilometer)
              </label>
              <input
                id="modal-km-bd"
                type="text"
                inputMode="decimal"
                value={km}
                onChange={(e) => setKm(e.target.value)}
                placeholder="Misal: 84210"
                className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="modal-lokasi-bd"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
            >
              POSISI / LOKASI UNIT SAAT BD
            </label>
            <input
              id="modal-lokasi-bd"
              type="text"
              list="modal-bd-location-suggestions"
              value={lokasi}
              onChange={(e) => setLokasi(e.target.value)}
              placeholder="Contoh: KM 12 Hauling Road, Pit / Front Loading, Workshop IP..."
              className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="modal-pic-bd"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                PIC MEKANIK (Opsional)
              </label>
              <input
                id="modal-pic-bd"
                type="text"
                value={picMekanik}
                onChange={(e) => setPicMekanik(e.target.value)}
                placeholder="Nama mekanik / leader..."
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label
                htmlFor="modal-etr-bd"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                ESTIMASI READY / ETR (24:00)
              </label>
              <Time24Input
                id="modal-etr-bd"
                value={etr}
                allowEmpty
                onChange={setEtr}
                placeholder="HH:mm (Opsional)"
                className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div>
            <datalist id="modal-etr-note-suggestions">
              {ETR_NOTE_SUGGESTIONS.map((note) => (
                <option key={note} value={note} />
              ))}
            </datalist>
            <label
              htmlFor="modal-etr-note"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
            >
              KETERANGAN ESTIMASI READY (Opsional)
            </label>
            <input
              id="modal-etr-note"
              type="text"
              list="modal-etr-note-suggestions"
              value={etrNote}
              onChange={(e) => setEtrNote(e.target.value)}
              placeholder="Contoh: Troubleshooting, Recommended Part..."
              className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label
              htmlFor="modal-mr-input-0"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
            >
              NOMOR MR (Material Request)
            </label>
            <StackedMrEditor
              value={mrNumbers}
              onChange={setMrNumbers}
              idPrefix="modal-mr"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label
                htmlFor="modal-pr-number"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                NOMOR PR
              </label>
              <input
                id="modal-pr-number"
                type="text"
                value={prNumber}
                onChange={(e) => setPrNumber(e.target.value.toUpperCase())}
                placeholder="PR-..."
                className="w-full px-3 py-2 text-xs font-mono uppercase bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:normal-case placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label
                htmlFor="modal-po-number"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                NOMOR PO
              </label>
              <input
                id="modal-po-number"
                type="text"
                value={poNumber}
                onChange={(e) => setPoNumber(e.target.value.toUpperCase())}
                placeholder="PO-..."
                className="w-full px-3 py-2 text-xs font-mono uppercase bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:normal-case placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label
                htmlFor="modal-part-status"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                STATUS PART
              </label>
              <select
                id="modal-part-status"
                value={partStatus}
                onChange={(e) => setPartStatus(e.target.value as PartStatus)}
                className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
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

          <div>
            <label
              htmlFor="modal-part-name"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
            >
              NAMA PART UTAMA (Opsional)
            </label>
            <input
              id="modal-part-name"
              type="text"
              value={partName}
              onChange={(e) => setPartName(e.target.value)}
              placeholder="Contoh: Hose Hydraulic High Press, Alternator, Fuel Filter..."
              className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label
              htmlFor="modal-ket-bd"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
            >
              KETERANGAN / PROBLEM
            </label>
            <textarea
              id="modal-ket-bd"
              rows={2}
              value={keterangan}
              onChange={(e) => setKeterangan(e.target.value)}
              placeholder="Contoh: Hose hydraulic bocor, tunggu mekanik..."
              className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="border border-slate-200 dark:border-slate-700 rounded-md overflow-hidden">
            <button
              type="button"
              onClick={() => setShowComponentFields((prev) => !prev)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <span>
                Komponen, Sub Komponen &amp; Activity Perbaikan (Opsional)
              </span>
              {showComponentFields ? (
                <ChevronUp className="w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
              )}
            </button>
            {showComponentFields && (
              <div className="p-3 space-y-3 border-t border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/50">
                <ComponentCascadeFields
                  key="modal-bd-component"
                  idPrefix="modal-bd"
                  komponen={komponen}
                  subKomponen={subKomponen}
                  detailSubKomponen={detailSubKomponen}
                  onChange={(next) => {
                    setKomponen(next.komponen);
                    setSubKomponen(next.subKomponen);
                    setDetailSubKomponen(next.detailSubKomponen);
                  }}
                  labelClassName="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  inputPaddingClassName="px-2.5 py-2"
                />
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label
                      htmlFor="modal-bd-activity"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      ACTIVITY PERBAIKAN
                    </label>
                    <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                      {activityPerbaikan.length}/4000
                    </span>
                  </div>
                  <textarea
                    id="modal-bd-activity"
                    rows={4}
                    maxLength={4000}
                    value={activityPerbaikan}
                    onChange={(e) => setActivityPerbaikan(e.target.value)}
                    placeholder="Isi rencana/progres perbaikan saat ini..."
                    className="w-full min-h-[88px] resize-y px-3 py-2 text-xs leading-relaxed bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>
            )}
          </div>

          {error && <p className="text-xs font-medium text-red-600 dark:text-red-400">{error}</p>}

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100 dark:border-slate-800 pb-safe">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 sm:flex-initial min-h-[42px] sm:min-h-0 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={runningUnits.length === 0}
              className="flex-1 sm:flex-initial min-h-[42px] sm:min-h-0 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md cursor-pointer"
            >
              Pindahkan ke Unit BD
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
