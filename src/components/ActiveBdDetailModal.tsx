import { useEffect, useState } from 'react';
import { Wrench, X } from 'lucide-react';
import { BD_LOCATION_SUGGESTIONS, BD_STATUS_CATALOG, ETR_NOTE_SUGGESTIONS } from '../data/initialUnits';
import { BdStatus, BreakdownRecord } from '../types/fleet';
import { ComponentCascadeFields } from './ComponentCascadeFields';
import { Time24Input } from './Time24Input';

interface ActiveBdDetailModalProps {
  isOpen: boolean;
  record: BreakdownRecord | null;
  onClose: () => void;
  onSave: (
    id: string,
    patch: Partial<
      Pick<
        BreakdownRecord,
        | 'hm'
        | 'km'
        | 'lokasi'
        | 'status'
        | 'picMekanik'
        | 'etr'
        | 'etrNote'
        | 'keterangan'
        | 'komponen'
        | 'subKomponen'
        | 'detailSubKomponen'
        | 'activityPerbaikan'
      >
    >
  ) => void;
}

export function ActiveBdDetailModal({
  isOpen,
  record,
  onClose,
  onSave,
}: ActiveBdDetailModalProps) {
  const [hm, setHm] = useState('');
  const [km, setKm] = useState('');
  const [lokasi, setLokasi] = useState('');
  const [status, setStatus] = useState<BdStatus>('B0');
  const [picMekanik, setPicMekanik] = useState('');
  const [etr, setEtr] = useState('');
  const [etrNote, setEtrNote] = useState('');
  const [keterangan, setKeterangan] = useState('');
  const [komponen, setKomponen] = useState('');
  const [subKomponen, setSubKomponen] = useState('');
  const [detailSubKomponen, setDetailSubKomponen] = useState('');
  const [activityPerbaikan, setActivityPerbaikan] = useState('');

  useEffect(() => {
    if (!isOpen || !record) return;
    setHm(record.hm ?? '');
    setKm(record.km ?? '');
    setLokasi(record.lokasi ?? '');
    setStatus(record.status);
    setPicMekanik(record.picMekanik ?? '');
    setEtr(record.etr ?? '');
    setEtrNote(record.etrNote ?? '');
    setKeterangan(record.keterangan ?? '');
    setKomponen(record.komponen ?? '');
    setSubKomponen(record.subKomponen ?? '');
    setDetailSubKomponen(record.detailSubKomponen ?? '');
    setActivityPerbaikan(record.activityPerbaikan ?? '');
  }, [isOpen, record]);

  if (!isOpen || !record) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(record.id, {
      hm: hm.trim(),
      km: km.trim(),
      lokasi: lokasi.trim(),
      status,
      picMekanik: picMekanik.trim(),
      etr: etr.trim(),
      etrNote: etrNote.trim(),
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
      aria-labelledby="modal-bd-detail-title"
    >
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-2xl sm:rounded-lg shadow-xl overflow-hidden flex flex-col max-h-[92vh] sm:max-h-[90vh]">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-md bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
              <Wrench className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="modal-bd-detail-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate"
              >
                Detail BD, HM/KM &amp; Komponen — {record.unitCode}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Lengkapi HM, KM, Komponen, dan Activity Perbaikan selama unit masih BD aktif (otomatis terbawa saat RFU).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal detail BD"
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 rounded cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto ops-scroll p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label
                htmlFor="bd-detail-hm"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                HM
              </label>
              <input
                id="bd-detail-hm"
                type="text"
                inputMode="decimal"
                value={hm}
                onChange={(e) => setHm(e.target.value)}
                placeholder="Misal: 12450"
                className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label
                htmlFor="bd-detail-km"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                KM
              </label>
              <input
                id="bd-detail-km"
                type="text"
                inputMode="decimal"
                value={km}
                onChange={(e) => setKm(e.target.value)}
                placeholder="Misal: 84210"
                className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label
                htmlFor="bd-detail-status"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                STATUS CODE
              </label>
              <select
                id="bd-detail-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as BdStatus)}
                className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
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
                htmlFor="bd-detail-etr"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                EST RFU / ETR (24:00)
              </label>
              <Time24Input
                id="bd-detail-etr"
                value={etr}
                allowEmpty
                onChange={setEtr}
                placeholder="HH:mm"
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="bd-detail-lokasi"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                POSITION / LOKASI
              </label>
              <input
                id="bd-detail-lokasi"
                type="text"
                list="bd-detail-location-suggestions"
                value={lokasi}
                onChange={(e) => setLokasi(e.target.value)}
                placeholder="KM 12 / Pit / Workshop..."
                className="w-full px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <datalist id="bd-detail-location-suggestions">
                {BD_LOCATION_SUGGESTIONS.map((loc) => (
                  <option key={loc} value={loc} />
                ))}
              </datalist>
            </div>

            <div>
              <label
                htmlFor="bd-detail-pic"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                PIC MEKANIK
              </label>
              <input
                id="bd-detail-pic"
                type="text"
                value={picMekanik}
                onChange={(e) => setPicMekanik(e.target.value)}
                placeholder="Nama mekanik..."
                className="w-full px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label
                htmlFor="bd-detail-etr-note"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                KET. ESTIMASI READY
              </label>
              <input
                id="bd-detail-etr-note"
                type="text"
                list="bd-detail-etr-note-suggestions"
                value={etrNote}
                onChange={(e) => setEtrNote(e.target.value)}
                placeholder="Troubleshooting / Rec. Part..."
                className="w-full px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <datalist id="bd-detail-etr-note-suggestions">
                {ETR_NOTE_SUGGESTIONS.map((note) => (
                  <option key={note} value={note} />
                ))}
              </datalist>
            </div>
          </div>

          <div>
            <label
              htmlFor="bd-detail-problem"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
            >
              PROBLEM / KETERANGAN
            </label>
            <textarea
              id="bd-detail-problem"
              rows={2}
              value={keterangan}
              onChange={(e) => setKeterangan(e.target.value)}
              placeholder="Detail keluhan / problem mekanikal..."
              className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <ComponentCascadeFields
              key={record.id}
              idPrefix="bd-detail"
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
                htmlFor="bd-detail-activity"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                ACTIVITY PERBAIKAN
              </label>
              <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                {activityPerbaikan.length}/4000
              </span>
            </div>
            <textarea
              id="bd-detail-activity"
              rows={5}
              maxLength={4000}
              value={activityPerbaikan}
              onChange={(e) => setActivityPerbaikan(e.target.value)}
              placeholder="Contoh: Bongkar hose bocor, ganti seal baru, bleeding & test..."
              className="w-full min-h-[108px] resize-y px-3 py-2 text-xs leading-relaxed bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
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
              className="flex-1 sm:flex-initial min-h-[42px] sm:min-h-0 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer"
            >
              Simpan Detail BD
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
