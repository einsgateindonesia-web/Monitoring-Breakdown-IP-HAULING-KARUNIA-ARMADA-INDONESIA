import { useMemo, useState } from 'react';
import { ArrowRight, Plus, Search, Upload, X } from 'lucide-react';
import { MAX_SPREADSHEET_SLOTS } from '../data/initialUnits';
import { FleetGroup, FleetUnit } from '../types/fleet';

interface UnitRunningPanelProps {
  runningUnits: FleetUnit[];
  totalFleetCount: number;
  isOwnerOrAdmin: boolean;
  isReadOnlyViewer?: boolean;
  onSelectUnitForBd: (unitCode: string) => void;
  onAddNewUnit: (unitCode: string) => { ok: boolean; message?: string };
  onOpenPopulationManager: () => void;
}

export function UnitRunningPanel({
  runningUnits,
  totalFleetCount,
  isOwnerOrAdmin,
  isReadOnlyViewer = false,
  onSelectUnitForBd,
  onAddNewUnit,
  onOpenPopulationManager,
}: UnitRunningPanelProps) {
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState<'ALL' | FleetGroup>('ALL');
  const [showEmptySlots, setShowEmptySlots] = useState(false);
  const [isAddingUnit, setIsAddingUnit] = useState(false);
  const [newUnitCode, setNewUnitCode] = useState('');
  const [addError, setAddError] = useState('');

  const filteredUnits = useMemo(() => {
    const q = search.trim().toLowerCase();
    return runningUnits.filter((unit) => {
      const matchGroup = groupFilter === 'ALL' || unit.fleetGroup === groupFilter;
      const matchSearch = !q || unit.code.toLowerCase().includes(q);
      return matchGroup && matchSearch;
    });
  }, [runningUnits, groupFilter, search]);

  const emptySlotNumbers = useMemo(() => {
    if (!showEmptySlots || search.trim() || groupFilter !== 'ALL') return [];
    const start = runningUnits.length + 1;
    if (start > MAX_SPREADSHEET_SLOTS) return [];
    const slots: number[] = [];
    for (let n = start; n <= MAX_SPREADSHEET_SLOTS; n++) {
      slots.push(n);
    }
    return slots;
  }, [showEmptySlots, runningUnits.length, search, groupFilter]);

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = onAddNewUnit(newUnitCode);
    if (!res.ok) {
      setAddError(res.message ?? 'Kode unit tidak valid.');
      return;
    }
    setNewUnitCode('');
    setAddError('');
    setIsAddingUnit(false);
  };

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg flex flex-col min-h-[380px] xl:min-h-[560px] xl:h-[calc(100vh-245px)]">
      {/* Header */}
      <div className="px-3 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Unit Running</h2>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums truncate">
            {runningUnits.length} / {totalFleetCount} unit operasi
          </p>
        </div>
        {isOwnerOrAdmin ? (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onOpenPopulationManager}
              title="Upload file CSV/Excel atau edit seluruh populasi unit"
              className="inline-flex items-center gap-1 px-2 py-1.5 md:py-1 min-h-[36px] md:min-h-0 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-3 h-3 text-slate-500 dark:text-slate-400" aria-hidden="true" />
              <span>Populasi</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsAddingUnit((prev) => !prev);
                setAddError('');
              }}
              className="inline-flex items-center gap-1 px-2 py-1.5 md:py-1 min-h-[36px] md:min-h-0 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isAddingUnit ? (
                <>
                  <X className="w-3 h-3" aria-hidden="true" />
                  <span>Tutup</span>
                </>
              ) : (
                <>
                  <Plus className="w-3 h-3" aria-hidden="true" />
                  <span>Tambah</span>
                </>
              )}
            </button>
          </div>
        ) : (
          <span className="text-[11px] text-slate-400 dark:text-slate-500 shrink-0">
            {isReadOnlyViewer ? 'Hanya Lihat' : 'Master: Admin'}
          </span>
        )}
      </div>

      {/* Inline Add Unit Form (Admin only) */}
      {isOwnerOrAdmin && isAddingUnit && (
        <form
          onSubmit={handleAddSubmit}
          className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 space-y-1.5"
        >
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={newUnitCode}
              onChange={(e) => {
                setNewUnitCode(e.target.value.toUpperCase());
                setAddError('');
              }}
              placeholder="Contoh: PMVV 240"
              className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-transparent"
              autoFocus
            />
            <button
              type="submit"
              className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
            >
              Simpan
            </button>
          </div>
          {addError && <p className="text-[11px] text-red-600 dark:text-red-400 font-medium">{addError}</p>}
        </form>
      )}

      {/* Search & Group Filter Bar */}
      <div className="px-3 py-2.5 border-b border-slate-200 dark:border-slate-800 space-y-2">
        <div className="relative">
          <Search
            className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari unit running..."
            aria-label="Cari unit running"
            className="w-full pl-8 pr-7 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-transparent"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Hapus pencarian"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md">
            {(['ALL', 'PMSC', 'PMVV'] as const).map((grp) => (
              <button
                key={grp}
                type="button"
                onClick={() => setGroupFilter(grp)}
                className={`px-2.5 py-1.5 md:px-2 md:py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  groupFilter === grp
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {grp === 'ALL' ? 'Semua' : grp}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 cursor-pointer select-none whitespace-nowrap">
            <input
              type="checkbox"
              checked={showEmptySlots}
              onChange={(e) => setShowEmptySlots(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-600 text-blue-700 focus:ring-blue-600"
            />
            <span>Slot 114</span>
          </label>
        </div>
      </div>

      {/* Table */}
      <div className="flex-1 overflow-auto ops-scroll">
        <table className="w-full text-left border-collapse">
          <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800/90 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            <tr>
              <th className="py-2 pl-3 pr-1.5 w-9 font-mono">NO</th>
              <th className="py-2 px-1.5">UNIT</th>
              {!isReadOnlyViewer && <th className="py-2 pl-1.5 pr-3 text-right w-24">AKSI</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
            {filteredUnits.length === 0 ? (
              <tr>
                <td colSpan={isReadOnlyViewer ? 2 : 3} className="py-10 px-4 text-center text-slate-500 dark:text-slate-400">
                  {runningUnits.length === 0
                    ? 'Seluruh unit armada sedang berstatus BD.'
                    : 'Tidak ada unit running yang cocok dengan pencarian.'}
                </td>
              </tr>
            ) : (
              filteredUnits.map((unit, idx) => (
                <tr
                  key={unit.id}
                  className="hover:bg-slate-50/90 dark:hover:bg-slate-800/50 transition-colors group h-12 md:h-9"
                >
                  <td className="py-2 md:py-1.5 pl-3 pr-1.5 font-mono tabular-nums text-slate-400 dark:text-slate-500">
                    {idx + 1}
                  </td>
                  <td className="py-2 md:py-1.5 px-1.5 text-sm md:text-xs font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {unit.code}
                  </td>
                  {!isReadOnlyViewer && (
                    <td className="py-2 md:py-1.5 pl-1.5 pr-3 text-right">
                      <button
                        type="button"
                        onClick={() => onSelectUnitForBd(unit.code)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 md:px-2 md:py-1 min-h-[36px] md:min-h-0 text-xs md:text-[11px] font-medium text-red-700 dark:text-red-300 bg-red-50/70 dark:bg-red-950/50 hover:bg-red-100 dark:hover:bg-red-900/60 border border-red-200/80 dark:border-red-900/70 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <span>Input BD</span>
                        <ArrowRight className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </td>
                  )}
                </tr>
              ))
            )}

            {emptySlotNumbers.map((slotNo) => (
              <tr key={`empty-${slotNo}`} className="h-8 bg-slate-50/30 dark:bg-slate-950/30 text-slate-300 dark:text-slate-600">
                <td className="py-1 pl-3 pr-1.5 font-mono tabular-nums">{slotNo}</td>
                <td className="py-1 px-1.5 font-mono">—</td>
                {!isReadOnlyViewer && <td className="py-1 pl-1.5 pr-3 text-right text-[11px]">Kosong</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
