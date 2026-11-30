import { useEffect, useState } from 'react';
import { ClipboardPaste, Plus, Trash2, X } from 'lucide-react';
import {
  getPartLineStatusTone,
  PART_LINE_STATUS_SUGGESTIONS,
} from '../data/initialUnits';
import { BreakdownRecord, PartProcurementLine } from '../types/fleet';
import { getEffectivePartLines, parseBulkExcelPartRows } from '../utils/fleetUtils';

interface PartLinesEditorModalProps {
  isOpen: boolean;
  record: BreakdownRecord | null;
  onClose: () => void;
  onSave: (
    bdId: string,
    partLines: PartProcurementLine[],
    partNote?: string
  ) => void;
}

function makeEmptyLine(defaultItem = ''): PartProcurementLine {
  return {
    id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    item: defaultItem,
    mr: '',
    prPo: '',
    status: '',
  };
}

export function PartLinesEditorModal({
  isOpen,
  record,
  onClose,
  onSave,
}: PartLinesEditorModalProps) {
  const [rows, setRows] = useState<PartProcurementLine[]>([]);
  const [partNote, setPartNote] = useState('');
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteFeedback, setPasteFeedback] = useState('');

  useEffect(() => {
    if (!isOpen || !record) return;
    const effective = getEffectivePartLines(record);
    setRows(
      effective.length > 0
        ? effective.map((l) => ({ ...l }))
        : [makeEmptyLine(record.partName?.trim() || '')]
    );
    setPartNote(record.partNote ?? '');
    setPasteOpen(false);
    setPasteText('');
    setPasteFeedback('');
  }, [isOpen, record]);

  if (!isOpen || !record) return null;

  const handleUpdateCell = (
    idx: number,
    field: keyof Omit<PartProcurementLine, 'id'>,
    value: string
  ) => {
    setRows((prev) =>
      prev.map((row, i) =>
        i === idx
          ? {
              ...row,
              [field]: field === 'mr' ? value.toUpperCase() : value,
            }
          : row
      )
    );
  };

  const handleAddRow = () => {
    setRows((prev) => [...prev, makeEmptyLine('')]);
  };

  const handleDeleteRow = (idx: number) => {
    setRows((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      return next.length > 0 ? next : [makeEmptyLine('')];
    });
  };

  const handleApplyPaste = (mode: 'append' | 'replace') => {
    const parsed = parseBulkExcelPartRows(pasteText);
    if (parsed.length === 0) {
      setPasteFeedback('Tidak ditemukan baris valid. Tempel tabel kolom Item / MR / PR-PO / Status dari Excel.');
      return;
    }
    setRows((prev) => {
      const cleanedPrev = prev.filter(
        (r) => r.item?.trim() || r.mr.trim() || r.prPo.trim() || r.status.trim()
      );
      return mode === 'replace' || cleanedPrev.length === 0
        ? parsed
        : [...cleanedPrev, ...parsed];
    });
    setPasteText('');
    setPasteOpen(false);
    setPasteFeedback('');
  };

  const handleSaveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = rows
      .map((r) => ({
        ...r,
        item: (r.item ?? '').trim(),
        mr: r.mr.trim().toUpperCase(),
        prPo: r.prPo.trim(),
        status: r.status.trim(),
      }))
      .filter((r) => r.item || r.mr || r.prPo || r.status);

    onSave(record.id, cleaned, partNote.trim());
    onClose();
  };

  const datalistId = `part-line-status-list-${record.id}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/45 dark:bg-slate-950/75 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="part-lines-modal-title"
    >
      <div className="w-full max-w-4xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-2xl sm:rounded-lg shadow-xl overflow-hidden max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2
                id="part-lines-modal-title"
                className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100"
              >
                {record.unitCode}
              </h2>
              <span className="text-xs font-semibold text-red-700 dark:text-red-400 font-mono">
                [{record.status}]
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Kelola daftar kebutuhan part per unit sesuai urutan: <strong>Item · MR · PR / PO · Status</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal part"
            className="p-1.5 text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 rounded cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <datalist id={datalistId}>
          {PART_LINE_STATUS_SUGGESTIONS.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>

        <form onSubmit={handleSaveSubmit} className="flex flex-col min-h-0 flex-1">
          <div className="p-4 sm:p-5 overflow-y-auto ops-scroll space-y-3 flex-1">
            {/* Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleAddRow}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-800 rounded-md cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Tambah Baris</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPasteOpen((v) => !v);
                    setPasteFeedback('');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-950/80 border border-blue-200 dark:border-blue-800 rounded-md cursor-pointer"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Tempel dari Excel</span>
                </button>
              </div>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                {rows.length} baris
              </span>
            </div>

            {pasteOpen && (
              <div className="p-3 bg-blue-50/50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-md space-y-2">
                <p className="text-[11px] text-slate-700 dark:text-slate-300">
                  Copy langsung dari Excel (kolom <strong>Item | MR | PR / PO | Status</strong>) lalu tempel di bawah ini:
                </p>
                <textarea
                  rows={4}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder={`Engine Noise\tMR13260002012\tPR1326001077\tWAIT PO\n\tMR13260002012\tPR1326001078 > PO1326110116 (EDJS)\tPart Ready EDJS Site`}
                  className="w-full px-2.5 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                {pasteFeedback && (
                  <p className="text-xs text-red-600 dark:text-red-400 font-medium">{pasteFeedback}</p>
                )}
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPasteOpen(false)}
                    className="px-2.5 py-1 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyPaste('append')}
                    className="px-3 py-1.5 text-xs font-semibold text-blue-800 dark:text-blue-200 bg-white dark:bg-slate-900 hover:bg-blue-50 dark:hover:bg-blue-950/60 border border-blue-300 dark:border-blue-700 rounded-md cursor-pointer"
                  >
                    Tambahkan ke Daftar
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyPaste('replace')}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer"
                  >
                    Ganti Semua Baris
                  </button>
                </div>
              </div>
            )}

            {/* Spreadsheet Table */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-x-auto ops-scroll">
              <table className="w-full text-left border-collapse min-w-[680px]">
                <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  <tr>
                    <th className="py-2 pl-3 pr-1.5 w-8 font-mono text-slate-400 dark:text-slate-500">#</th>
                    <th className="py-2 px-1.5 w-[22%]">Item</th>
                    <th className="py-2 px-1.5 w-[21%]">MR</th>
                    <th className="py-2 px-1.5 w-[31%]">PR / PO</th>
                    <th className="py-2 px-1.5 w-[22%]">Status</th>
                    <th className="py-2 pl-1.5 pr-2.5 w-9 text-right"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {rows.map((row, idx) => {
                    const tone = getPartLineStatusTone(row.status);
                    return (
                      <tr key={row.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                        <td className="py-1.5 pl-3 pr-1.5 font-mono tabular-nums text-[11px] text-slate-400 dark:text-slate-500">
                          {idx + 1}
                        </td>
                        <td className="py-1.5 px-1.5">
                          <input
                            type="text"
                            value={row.item ?? ''}
                            onChange={(e) => handleUpdateCell(idx, 'item', e.target.value)}
                            placeholder={idx === 0 ? 'Item / Engine Noise...' : 'Lanjutan / opsional'}
                            aria-label={`Item baris ${idx + 1}`}
                            className="w-full px-2 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded focus:outline-none focus:ring-2 focus:ring-blue-600 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                          />
                        </td>
                        <td className="py-1.5 px-1.5">
                          <input
                            type="text"
                            value={row.mr}
                            onChange={(e) => handleUpdateCell(idx, 'mr', e.target.value)}
                            placeholder="MR1326000..."
                            aria-label={`MR baris ${idx + 1}`}
                            className="w-full px-2 py-1.5 text-xs font-mono uppercase bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded focus:outline-none focus:ring-2 focus:ring-blue-600 text-slate-900 dark:text-slate-100 placeholder:normal-case placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-500"
                          />
                        </td>
                        <td className="py-1.5 px-1.5">
                          <input
                            type="text"
                            value={row.prPo}
                            onChange={(e) => handleUpdateCell(idx, 'prPo', e.target.value)}
                            placeholder="PR... > PO... / -"
                            aria-label={`PR / PO baris ${idx + 1}`}
                            className="w-full px-2 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded focus:outline-none focus:ring-2 focus:ring-blue-600 text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-500"
                          />
                        </td>
                        <td className="py-1.5 px-1.5">
                          <input
                            type="text"
                            list={datalistId}
                            value={row.status}
                            onChange={(e) => handleUpdateCell(idx, 'status', e.target.value)}
                            placeholder="WAIT PO / Ready..."
                            aria-label={`Status baris ${idx + 1}`}
                            className={`w-full px-2 py-1.5 text-xs font-medium rounded border placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600 ${tone.bg} ${tone.text} ${tone.border}`}
                          />
                        </td>
                        <td className="py-1.5 pl-1.5 pr-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteRow(idx)}
                            aria-label={`Hapus baris ${idx + 1}`}
                            className="p-1 text-slate-400 dark:text-slate-500 hover:text-red-700 dark:hover:text-red-400 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div>
              <label
                htmlFor="part-lines-modal-note"
                className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
              >
                CATATAN PART / ETA PENGIRIMAN (Opsional)
              </label>
              <input
                id="part-lines-modal-note"
                type="text"
                value={partNote}
                onChange={(e) => setPartNote(e.target.value)}
                placeholder="Contoh: ETA tiba sore ini, opsi vendor lokal..."
                className="w-full px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
              />
            </div>
          </div>

          <div className="px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-end gap-2 pb-safe">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-800 rounded-md cursor-pointer"
            >
              Simpan Daftar Part
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
