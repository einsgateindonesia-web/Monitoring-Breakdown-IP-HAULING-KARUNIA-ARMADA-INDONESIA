import { useMemo, useRef, useState } from 'react';
import { Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import { BD_STATUS_STYLES, formatBdStatus } from '../data/initialUnits';
import { BreakdownRecord, FleetUnit } from '../types/fleet';
import {
  ParsedBdImportRow,
  downloadBdExcelTemplate,
  parseBdExcelBuffer,
  parseBdPastedOrCsvText,
} from '../utils/bdImportUtils';
import { formatMrNumbers, formatReadableDateId } from '../utils/fleetUtils';

export type BdImportMode = 'upsert' | 'replace';

export interface BdBulkImportPayload {
  rows: ParsedBdImportRow[];
  mode: BdImportMode;
  autoRegisterUnknownUnits: boolean;
  markMissingAsRfu: boolean;
}

interface UploadBdModalProps {
  isOpen: boolean;
  isOwnerOrAdmin: boolean;
  masterUnits: FleetUnit[];
  bdRecords: BreakdownRecord[];
  onClose: () => void;
  onApplyImport: (payload: BdBulkImportPayload) =>
    | Promise<{ ok: boolean; message?: string }>
    | { ok: boolean; message?: string };
}

export function UploadBdModal({
  isOpen,
  isOwnerOrAdmin,
  masterUnits,
  bdRecords,
  onClose,
  onApplyImport,
}: UploadBdModalProps) {
  const [rawPasteText, setRawPasteText] = useState('');
  const [excelBuffer, setExcelBuffer] = useState<ArrayBuffer | null>(null);
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [selectedSheet, setSelectedSheet] = useState<string>('');
  const [fileName, setFileName] = useState<string | null>(null);

  const [importMode, setImportMode] = useState<BdImportMode>('upsert');
  const [autoRegisterUnknownUnits, setAutoRegisterUnknownUnits] = useState(true);
  const [markMissingAsRfu, setMarkMissingAsRfu] = useState(true);
  const effectiveAutoRegister = isOwnerOrAdmin && autoRegisterUnknownUnits;
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const masterCodeSet = useMemo(
    () => new Set(masterUnits.map((u) => u.code.trim().toUpperCase())),
    [masterUnits]
  );

  const activeBdCodeSet = useMemo(
    () => new Set(bdRecords.map((b) => b.unitCode.trim().toUpperCase())),
    [bdRecords]
  );

  const parsedResult = useMemo(() => {
    if (excelBuffer) {
      return parseBdExcelBuffer(excelBuffer, selectedSheet || undefined);
    }
    const textParsed = parseBdPastedOrCsvText(rawPasteText);
    return {
      sheetNames: [] as string[],
      activeSheet: '',
      ...textParsed,
    };
  }, [excelBuffer, selectedSheet, rawPasteText]);

  const previewSummary = useMemo(() => {
    let updateCount = 0;
    let newBdCount = 0;
    let newUnitCount = 0;
    let skippedCount = 0;

    const importedCodeSet = new Set<string>();

    for (const row of parsedResult.rows) {
      const code = row.unitCode.trim().toUpperCase();
      importedCodeSet.add(code);
      const inMaster = masterCodeSet.has(code);
      const inBd = activeBdCodeSet.has(code);

      if (!inMaster) {
        if (effectiveAutoRegister) {
          newUnitCount += 1;
          newBdCount += 1;
        } else {
          skippedCount += 1;
        }
      } else if (inBd) {
        updateCount += 1;
      } else {
        newBdCount += 1;
      }
    }

    const rfuOnReplaceCount =
      importMode === 'replace' && markMissingAsRfu
        ? bdRecords.filter((b) => !importedCodeSet.has(b.unitCode.trim().toUpperCase())).length
        : 0;

    const applicableCount = parsedResult.rows.length - skippedCount;

    return {
      totalParsed: parsedResult.rows.length,
      updateCount,
      newBdCount,
      newUnitCount,
      skippedCount,
      rfuOnReplaceCount,
      applicableCount,
    };
  }, [
    parsedResult.rows,
    masterCodeSet,
    activeBdCodeSet,
    effectiveAutoRegister,
    importMode,
    markMissingAsRfu,
    bdRecords,
  ]);

  if (!isOpen) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    setFeedbackError(null);

    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    const isBinaryExcel = ext === 'xlsx' || ext === 'xls';

    const reader = new FileReader();
    if (isBinaryExcel) {
      reader.onload = (ev) => {
        const result = ev.target?.result;
        if (!(result instanceof ArrayBuffer)) {
          setFeedbackError('Gagal membaca file Excel.');
          return;
        }
        try {
          const parsed = parseBdExcelBuffer(result);
          setExcelBuffer(result);
          setSheetNames(parsed.sheetNames);
          setSelectedSheet(parsed.activeSheet);
          setRawPasteText('');
          if (parsed.rows.length === 0) {
            setFeedbackError(
              'File Excel terbaca, namun belum ada baris unit BD pada sheet yang dipilih.'
            );
          }
        } catch {
          setFeedbackError('Format file Excel tidak valid atau rusak.');
        }
      };
      reader.readAsArrayBuffer(file);
    } else {
      reader.onload = (ev) => {
        const text = typeof ev.target?.result === 'string' ? ev.target.result : '';
        setExcelBuffer(null);
        setSheetNames([]);
        setSelectedSheet('');
        setRawPasteText(text);
      };
      reader.readAsText(file);
    }

    e.target.value = '';
  };

  const handleResetInput = () => {
    setRawPasteText('');
    setExcelBuffer(null);
    setSheetNames([]);
    setSelectedSheet('');
    setFileName(null);
    setFeedbackError(null);
  };

  const handleSubmit = async () => {
    if (saving) return;
    if (parsedResult.rows.length === 0) {
      setFeedbackError(
        'Belum ada data unit BD yang terbaca. Upload file Excel/CSV atau tempel data dari Excel.'
      );
      return;
    }
    if (previewSummary.applicableCount === 0 && importMode !== 'replace') {
      setFeedbackError(
        'Semua unit pada file tidak terdaftar di populasi dan opsi pendaftaran otomatis dimatikan.'
      );
      return;
    }

    setSaving(true);
    setFeedbackError(null);
    try {
      const res = await onApplyImport({
        rows: parsedResult.rows,
        mode: importMode,
        autoRegisterUnknownUnits: effectiveAutoRegister,
        markMissingAsRfu,
      });

      if (!res.ok) {
        setFeedbackError(res.message ?? 'Gagal menerapkan upload data BD.');
        return;
      }

      handleResetInput();
      onClose();
    } catch (err) {
      setFeedbackError(
        err instanceof Error
          ? err.message
          : 'Gagal menyimpan data upload BD ke Cloud. Coba lagi.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/45 dark:bg-slate-950/75 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-bd-title"
    >
      <div className="w-full max-w-4xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-2xl sm:rounded-lg shadow-xl overflow-hidden flex flex-col max-h-[92vh] sm:max-h-[90vh]">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0 flex-1">
            <h2 id="upload-bd-title" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Upload &amp; Update Breakdown (Excel / CSV)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Update banyak unit BD sekaligus dari file Excel (.xlsx, .xls, .csv) atau tempel langsung dari tabel Excel.
            </p>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-end">
            <button
              type="button"
              onClick={downloadBdExcelTemplate}
              className="min-h-[38px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
              <span>Template (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup upload breakdown"
              className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 rounded cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto ops-scroll p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            {/* Left: File Picker + Options */}
            <div className="md:col-span-5 space-y-3">
              <div className="border border-dashed border-slate-300 dark:border-slate-700 rounded-lg p-4 bg-slate-50/60 dark:bg-slate-800/40 text-center space-y-2">
                <div className="w-9 h-9 mx-auto rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300">
                  <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Upload File Excel / CSV
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Kolom: UNIT BD, JAM BD, TANGGAL BD, POSISI/LOKASI, NOMOR MR, KETERANGAN, STATUS (BS / B0–B10).
                  </p>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv,.tsv,.txt"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-md cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Pilih File Excel</span>
                  </button>
                  {fileName && (
                    <button
                      type="button"
                      onClick={handleResetInput}
                      className="px-2.5 py-1.5 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                    >
                      Reset
                    </button>
                  )}
                </div>
                {fileName && (
                  <p className="text-[11px] font-mono text-blue-700 dark:text-blue-400 truncate">
                    File: {fileName}
                  </p>
                )}

                {sheetNames.length > 1 && (
                  <div className="pt-2 text-left">
                    <label
                      htmlFor="bd-excel-sheet"
                      className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
                    >
                      Pilih Sheet Excel
                    </label>
                    <select
                      id="bd-excel-sheet"
                      value={selectedSheet}
                      onChange={(e) => {
                        setSelectedSheet(e.target.value);
                        setFeedbackError(null);
                      }}
                      className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      {sheetNames.map((name) => (
                        <option key={name} value={name} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                          {name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Update Mode */}
              <div className="border border-slate-200 dark:border-slate-700 rounded-lg p-3 space-y-2.5">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">Mode Update Board BD</p>
                <label className="flex items-start gap-2 text-xs cursor-pointer">
                  <input
                    type="radio"
                    name="bd-import-mode"
                    checked={importMode === 'upsert'}
                    onChange={() => setImportMode('upsert')}
                    className="mt-0.5 text-blue-700 focus:ring-blue-600"
                  />
                  <span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100 block">
                      Update &amp; Tambah Unit BD
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Unit BD yang sudah aktif diperbarui datanya; unit Running dipindah ke BD tanpa menghapus unit BD lain.
                    </span>
                  </span>
                </label>
                <label className="flex items-start gap-2 text-xs cursor-pointer">
                  <input
                    type="radio"
                    name="bd-import-mode"
                    checked={importMode === 'replace'}
                    onChange={() => setImportMode('replace')}
                    className="mt-0.5 text-blue-700 focus:ring-blue-600"
                  />
                  <span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100 block">
                      Sinkronisasi Penuh (Ganti Daftar BD)
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Menyamakan daftar Unit BD aktif persis sesuai data Excel yang diupload.
                    </span>
                  </span>
                </label>

                {importMode === 'replace' && (
                  <label className="flex items-start gap-2 pl-5 pt-1 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={markMissingAsRfu}
                      onChange={(e) => setMarkMissingAsRfu(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 dark:border-slate-600 text-blue-700 focus:ring-blue-600"
                    />
                    <span>
                      Catat unit BD sebelumnya yang tidak ada di Excel sebagai RFU ke Riwayat.
                    </span>
                  </label>
                )}

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                  <label
                    className={`flex items-start gap-2 text-[11px] ${
                      isOwnerOrAdmin ? 'text-slate-700 dark:text-slate-300 cursor-pointer' : 'text-slate-400 dark:text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={!isOwnerOrAdmin}
                      checked={effectiveAutoRegister}
                      onChange={(e) => setAutoRegisterUnknownUnits(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 dark:border-slate-600 text-blue-700 focus:ring-blue-600 disabled:opacity-50"
                    />
                    <span>
                      Otomatis daftarkan kode unit baru ke populasi armada jika belum terdaftar
                      {!isOwnerOrAdmin && ' (Khusus Admin)'}.
                    </span>
                  </label>
                </div>
              </div>
            </div>

            {/* Right: Direct Excel Copy-Paste */}
            <div className="md:col-span-7 flex flex-col">
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="paste-bd-excel-input"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Atau Copy-Paste Langsung dari Tabel Excel
                </label>
                {(rawPasteText || excelBuffer) && (
                  <button
                    type="button"
                    onClick={handleResetInput}
                    className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                  >
                    Bersihkan
                  </button>
                )}
              </div>
              <textarea
                id="paste-bd-excel-input"
                value={rawPasteText}
                disabled={Boolean(excelBuffer)}
                onChange={(e) => {
                  setExcelBuffer(null);
                  setSheetNames([]);
                  setSelectedSheet('');
                  setFileName(null);
                  setRawPasteText(e.target.value);
                  setFeedbackError(null);
                }}
                rows={11}
                placeholder={
                  excelBuffer
                    ? `Menggunakan file Excel: ${fileName ?? 'Workbook'}`
                    : 'Blok baris di Excel lalu Ctrl+C dan tempel di sini (dengan atau tanpa baris judul):\nUNIT BD\tJAM BD\tPOSISI / LOKASI\tNOMOR MR\tKETERANGAN\tSTATUS\nPMSC 037\t08:30\tKM 12\tMR-24011, MR-24012\tHose hidrolik bocor\tB0\nPMVV 110\t10:15\tWorkshop IP\tMR-24015\tWaiting part filter\tB1'
                }
                className="flex-1 w-full p-3 text-xs font-mono bg-white dark:bg-slate-950 disabled:bg-slate-50 dark:disabled:bg-slate-900/50 disabled:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
                Mendukung status kode (<span className="font-mono">BS, B0–B10</span>) maupun deskripsi status (misal: <span className="font-mono">Waiting Part</span>, <span className="font-mono">On Progress</span>).
              </p>
            </div>
          </div>

          {/* Preview Table */}
          {parsedResult.rows.length > 0 && (
            <div className="border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden">
              <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-800 dark:text-slate-100">
                  Preview Data Breakdown Terbaca ({previewSummary.totalParsed} unit)
                </span>
                <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
                  <span className="text-red-700 dark:text-red-400 font-medium">
                    BD Baru: {previewSummary.newBdCount}
                  </span>
                  <span>·</span>
                  <span className="text-blue-700 dark:text-blue-400 font-medium">
                    Update BD: {previewSummary.updateCount}
                  </span>
                  {previewSummary.newUnitCount > 0 && (
                    <>
                      <span>·</span>
                      <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                        Unit Baru: {previewSummary.newUnitCount}
                      </span>
                    </>
                  )}
                  {previewSummary.rfuOnReplaceCount > 0 && (
                    <>
                      <span>·</span>
                      <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                        Menjadi RFU: {previewSummary.rfuOnReplaceCount}
                      </span>
                    </>
                  )}
                  {previewSummary.skippedCount > 0 && (
                    <>
                      <span>·</span>
                      <span className="text-amber-700 dark:text-amber-400">
                        Dilewati: {previewSummary.skippedCount}
                      </span>
                    </>
                  )}
                  {parsedResult.duplicateSkipped > 0 && (
                    <>
                      <span>·</span>
                      <span className="text-amber-700 dark:text-amber-400">
                        Duplikat: {parsedResult.duplicateSkipped}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="max-h-56 overflow-auto ops-scroll">
                <table className="w-full text-left border-collapse text-xs min-w-[860px]">
                  <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="py-1.5 pl-3.5 pr-2 w-10 font-mono">NO</th>
                      <th className="py-1.5 px-2 w-28">UNIT BD</th>
                      <th className="py-1.5 px-2 w-20">JAM BD</th>
                      <th className="py-1.5 px-2 w-24">TGL BD</th>
                      <th className="py-1.5 px-2 w-32">POSISI / LOKASI</th>
                      <th className="py-1.5 px-2 w-36">NOMOR MR</th>
                      <th className="py-1.5 px-2">KETERANGAN</th>
                      <th className="py-1.5 px-2 w-44">STATUS</th>
                      <th className="py-1.5 pl-2 pr-3.5 text-right w-36">AKSI</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {parsedResult.rows.map((row, idx) => {
                      const codeUpper = row.unitCode.trim().toUpperCase();
                      const inMaster = masterCodeSet.has(codeUpper);
                      const inBd = activeBdCodeSet.has(codeUpper);
                      const stStyle = BD_STATUS_STYLES[row.status];

                      let actionLabel = 'Pindah ke BD';
                      let actionClass = 'text-red-700 dark:text-red-400 font-medium';
                      if (!inMaster) {
                        if (effectiveAutoRegister) {
                          actionLabel = 'Unit Baru + BD';
                          actionClass = 'text-blue-700 dark:text-blue-400 font-medium';
                        } else {
                          actionLabel = 'Dilewati (Tak ada)';
                          actionClass = 'text-slate-400 dark:text-slate-500';
                        }
                      } else if (inBd) {
                        actionLabel = 'Update BD Aktif';
                        actionClass = 'text-blue-700 dark:text-blue-400 font-medium';
                      }

                      return (
                        <tr key={`${row.unitCode}-${idx}`} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50">
                          <td className="py-1.5 pl-3.5 pr-2 font-mono tabular-nums text-slate-400 dark:text-slate-500">
                            {idx + 1}
                          </td>
                          <td className="py-1.5 px-2 font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            {row.unitCode}
                          </td>
                          <td className="py-1.5 px-2 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {row.jamBd}
                          </td>
                          <td className="py-1.5 px-2 font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            {formatReadableDateId(row.tanggalBd)}
                          </td>
                          <td className="py-1.5 px-2 text-slate-700 dark:text-slate-300">
                            {row.lokasi || '—'}
                          </td>
                          <td className="py-1.5 px-2 font-mono tabular-nums text-slate-800 dark:text-slate-200">
                            {formatMrNumbers(row.mrNumbers, '—')}
                          </td>
                          <td className="py-1.5 px-2 text-slate-700 dark:text-slate-300">
                            {row.keterangan || '—'}
                          </td>
                          <td className="py-1.5 px-2">
                            <span className={`font-medium ${stStyle.text}`}>
                              {formatBdStatus(row.status)}
                            </span>
                          </td>
                          <td className={`py-1.5 pl-2 pr-3.5 text-right text-[11px] whitespace-nowrap ${actionClass}`}>
                            {actionLabel}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {feedbackError && (
            <p className="text-xs font-medium text-red-600 dark:text-red-400">{feedbackError}</p>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-end gap-2 pb-safe">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="flex-1 sm:flex-initial min-h-[42px] sm:min-h-0 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={
              saving ||
              parsedResult.rows.length === 0 ||
              (previewSummary.applicableCount === 0 && importMode !== 'replace')
            }
            className="flex-1 sm:flex-initial min-h-[42px] sm:min-h-0 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
          >
            {saving
              ? 'Menyimpan ke Cloud...'
              : `Terapkan (${previewSummary.applicableCount} unit)`}
          </button>
        </div>
      </div>
    </div>
  );
}
