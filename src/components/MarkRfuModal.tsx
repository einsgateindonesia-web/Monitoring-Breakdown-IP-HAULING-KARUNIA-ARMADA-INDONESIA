import { useEffect, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { BD_LOCATION_SUGGESTIONS, BD_STATUS_CATALOG } from '../data/initialUnits';
import { BdStatus, BreakdownRecord } from '../types/fleet';
import {
  computeBdTimeSplit,
  formatDurationId,
  formatReadableDateId,
  getCurrentDateYYYYMMDD,
  getCurrentTimeHHMM,
} from '../utils/fleetUtils';
import { ComponentCascadeFields } from './ComponentCascadeFields';
import { Time24Input } from './Time24Input';

export interface MarkRfuConfirmPayload {
  hm: string;
  km: string;
  tanggalRfu: string;
  jamRfu: string;
  lokasi: string;
  lastStatus: BdStatus;
  etr: string;
  picMekanik: string;
  keterangan: string;
  komponen: string;
  subKomponen: string;
  detailSubKomponen: string;
  activityPerbaikan: string;
}

interface MarkRfuModalProps {
  isOpen: boolean;
  record: BreakdownRecord | null;
  onClose: () => void;
  onConfirm: (id: string, payload: MarkRfuConfirmPayload) => void;
}

export function MarkRfuModal({
  isOpen,
  record,
  onClose,
  onConfirm,
}: MarkRfuModalProps) {
  const [hm, setHm] = useState('');
  const [km, setKm] = useState('');
  const [tanggalRfu, setTanggalRfu] = useState(getCurrentDateYYYYMMDD());
  const [jamRfu, setJamRfu] = useState(getCurrentTimeHHMM());
  const [lokasi, setLokasi] = useState('');
  const [lastStatus, setLastStatus] = useState<BdStatus>('B0');
  const [etr, setEtr] = useState('');
  const [picMekanik, setPicMekanik] = useState('');
  const [keterangan, setKeterangan] = useState('');
  const [komponen, setKomponen] = useState('');
  const [subKomponen, setSubKomponen] = useState('');
  const [detailSubKomponen, setDetailSubKomponen] = useState('');
  const [activityPerbaikan, setActivityPerbaikan] = useState('');

  useEffect(() => {
    if (!isOpen || !record) return;
    setHm(record.hm ?? '');
    setKm(record.km ?? '');
    setTanggalRfu(getCurrentDateYYYYMMDD());
    setJamRfu(getCurrentTimeHHMM());
    setLokasi(record.lokasi ?? '');
    setLastStatus(record.status);
    setEtr(record.etr ?? '');
    setPicMekanik(record.picMekanik ?? '');
    setKeterangan(record.keterangan ?? '');
    setKomponen(record.komponen ?? '');
    setSubKomponen(record.subKomponen ?? '');
    setDetailSubKomponen(record.detailSubKomponen ?? '');
    setActivityPerbaikan(record.activityPerbaikan ?? '');
  }, [isOpen, record]);

  if (!isOpen || !record) return null;

  const split = computeBdTimeSplit(record, Date.now());

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onConfirm(record.id, {
      hm: hm.trim(),
      km: km.trim(),
      tanggalRfu: tanggalRfu || getCurrentDateYYYYMMDD(),
      jamRfu: jamRfu || getCurrentTimeHHMM(),
      lokasi: lokasi.trim(),
      lastStatus,
      etr: etr.trim(),
      picMekanik: picMekanik.trim(),
      keterangan: keterangan.trim(),
      komponen: komponen.trim(),
      subKomponen: subKomponen.trim(),
      detailSubKomponen: detailSubKomponen.trim(),
      activityPerbaikan: activityPerbaikan.trim(),
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/45 dark:bg-slate-950/75 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-mark-rfu-title"
    >
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-2xl sm:rounded-lg shadow-xl overflow-hidden flex flex-col max-h-[92vh] sm:max-h-[90vh]">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-md bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="modal-mark-rfu-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate"
              >
                Konfirmasi Unit RFU (Ready For Use) — {record.unitCode}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                Mulai BD: {formatReadableDateId(record.tanggalBd)} · {record.jamBd} (Durasi berjalan{' '}
                {formatDurationId(split.totalMinutes)})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup form Mark RFU"
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 rounded cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto ops-scroll p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label
                htmlFor="mark-rfu-tgl"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                TANGGAL RFU
              </label>
              <input
                id="mark-rfu-tgl"
                type="date"
                value={tanggalRfu}
                onChange={(e) => setTanggalRfu(e.target.value)}
                required
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label
                htmlFor="mark-rfu-jam"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                JAM READY / RFU
              </label>
              <Time24Input
                id="mark-rfu-jam"
                value={jamRfu}
                onChange={setJamRfu}
                required
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label
                htmlFor="mark-rfu-hm"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                HM
              </label>
              <input
                id="mark-rfu-hm"
                type="text"
                inputMode="decimal"
                value={hm}
                onChange={(e) => setHm(e.target.value)}
                placeholder="Misal: 12450"
                className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label
                htmlFor="mark-rfu-km"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                KM
              </label>
              <input
                id="mark-rfu-km"
                type="text"
                inputMode="decimal"
                value={km}
                onChange={(e) => setKm(e.target.value)}
                placeholder="Misal: 84210"
                className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label
                htmlFor="mark-rfu-status"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                STATUS CODE
              </label>
              <select
                id="mark-rfu-status"
                value={lastStatus}
                onChange={(e) => setLastStatus(e.target.value as BdStatus)}
                className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                {BD_STATUS_CATALOG.map((st) => (
                  <option key={st.code} value={st.code} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                    {st.code} - {st.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="mark-rfu-etr"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                EST RFU (ETR)
              </label>
              <Time24Input
                id="mark-rfu-etr"
                value={etr}
                allowEmpty
                onChange={setEtr}
                placeholder="HH:mm"
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label
                htmlFor="mark-rfu-lokasi"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                POSITION / LOKASI
              </label>
              <input
                id="mark-rfu-lokasi"
                type="text"
                list="mark-rfu-location-suggestions"
                value={lokasi}
                onChange={(e) => setLokasi(e.target.value)}
                placeholder="KM 12 / Pit / Workshop..."
                className="w-full px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <datalist id="mark-rfu-location-suggestions">
                {BD_LOCATION_SUGGESTIONS.map((loc) => (
                  <option key={loc} value={loc} />
                ))}
              </datalist>
            </div>

            <div>
              <label
                htmlFor="mark-rfu-pic"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                PIC MEKANIK
              </label>
              <input
                id="mark-rfu-pic"
                type="text"
                value={picMekanik}
                onChange={(e) => setPicMekanik(e.target.value)}
                placeholder="Nama mekanik..."
                className="w-full px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="mark-rfu-problem"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
            >
              PROBLEM / KETERANGAN
            </label>
            <textarea
              id="mark-rfu-problem"
              rows={2}
              value={keterangan}
              onChange={(e) => setKeterangan(e.target.value)}
              placeholder="Detail keluhan / problem kerusakan..."
              className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <ComponentCascadeFields
              key={record.id}
              idPrefix="mark-rfu"
              komponen={komponen}
              subKomponen={subKomponen}
              detailSubKomponen={detailSubKomponen}
              onChange={(next) => {
                setKomponen(next.komponen);
                setSubKomponen(next.subKomponen);
                setDetailSubKomponen(next.detailSubKomponen);
              }}
              labelClassName="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            />
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label
                htmlFor="mark-rfu-activity"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                ACTIVITY PERBAIKAN
              </label>
              <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                {activityPerbaikan.length}/4000
              </span>
            </div>
            <textarea
              id="mark-rfu-activity"
              rows={5}
              maxLength={4000}
              value={activityPerbaikan}
              onChange={(e) => setActivityPerbaikan(e.target.value)}
              placeholder="Contoh: Bongkar hose bocor, ganti seal baru, bleeding & test fungsi normal..."
              className="w-full min-h-[108px] resize-y px-3 py-2 text-xs leading-relaxed bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2 pb-safe">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 sm:flex-initial min-h-[42px] sm:min-h-0 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="flex-1 sm:flex-initial min-h-[42px] sm:min-h-0 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-700 rounded-md cursor-pointer"
            >
              Konfirmasi &amp; Tandai RFU
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
