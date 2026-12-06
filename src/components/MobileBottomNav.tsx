import { BarChart3, ClipboardList, FileClock, Gauge, History, PackageCheck, Plus, TrendingUp, Truck } from 'lucide-react';
import { ActiveTab } from '../types/fleet';

interface MobileBottomNavProps {
  activeTab: ActiveTab;
  bdCount: number;
  rfuCount: number;
  waitingPartCount: number;
  scmB1Count: number;
  isScmOnly: boolean;
  isReadOnlyViewer?: boolean;
  onChangeTab: (tab: ActiveTab) => void;
  onOpenInputModal: () => void;
}

export function MobileBottomNav({
  activeTab,
  bdCount,
  rfuCount,
  waitingPartCount,
  scmB1Count,
  isScmOnly,
  isReadOnlyViewer = false,
  onChangeTab,
  onOpenInputModal,
}: MobileBottomNavProps) {
  if (isScmOnly) {
    return (
      <nav
        aria-label="Navigasi Mobile SCM"
        className="no-print md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe"
      >
        <div className="flex items-center justify-center h-14 px-2">
          <button
            type="button"
            onClick={() => onChangeTab('scm_role')}
            className="min-h-[44px] px-4 flex items-center justify-center gap-2 rounded-md text-blue-700 dark:text-blue-400 font-semibold cursor-pointer"
          >
            <Truck className="w-4 h-4" aria-hidden="true" />
            <span className="text-xs leading-none whitespace-nowrap tabular-nums">
              ROLE SCM ({scmB1Count} Unit B1)
            </span>
          </button>
        </div>
      </nav>
    );
  }

  return (
    <nav
      aria-label="Navigasi Mobile"
      className="no-print md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe"
    >
      <div className={`grid ${isReadOnlyViewer ? 'grid-cols-8' : 'grid-cols-9'} items-center h-14 px-0.5`}>
        <button
          type="button"
          onClick={() => onChangeTab('board')}
          className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-md cursor-pointer transition-colors ${
            activeTab === 'board'
              ? 'text-blue-700 dark:text-blue-400 font-semibold'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <ClipboardList className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="text-[9px] leading-none whitespace-nowrap">Board</span>
        </button>

        <button
          type="button"
          onClick={() => onChangeTab('waiting_part')}
          className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-md cursor-pointer transition-colors ${
            activeTab === 'waiting_part'
              ? 'text-red-700 dark:text-red-400 font-semibold'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <PackageCheck className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="text-[9px] leading-none whitespace-nowrap tabular-nums">
            Part ({waitingPartCount})
          </span>
        </button>

        <button
          type="button"
          onClick={() => onChangeTab('scm_role')}
          className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-md cursor-pointer transition-colors ${
            activeTab === 'scm_role'
              ? 'text-blue-700 dark:text-blue-400 font-semibold'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Truck className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="text-[9px] leading-none whitespace-nowrap tabular-nums">
            SCM ({scmB1Count})
          </span>
        </button>

        <button
          type="button"
          onClick={() => onChangeTab('dashboard')}
          className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-md cursor-pointer transition-colors ${
            activeTab === 'dashboard'
              ? 'text-blue-700 dark:text-blue-400 font-semibold'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="text-[9px] leading-none whitespace-nowrap tabular-nums">
            Dash ({bdCount})
          </span>
        </button>

        <button
          type="button"
          onClick={() => onChangeTab('unit_pa')}
          className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-md cursor-pointer transition-colors ${
            activeTab === 'unit_pa'
              ? 'text-blue-700 dark:text-blue-400 font-semibold'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Gauge className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="text-[9px] leading-none whitespace-nowrap">PA Unit</span>
        </button>

        <button
          type="button"
          onClick={() => onChangeTab('forecast_pa')}
          className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-md cursor-pointer transition-colors ${
            activeTab === 'forecast_pa'
              ? 'text-blue-700 dark:text-blue-400 font-semibold'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="text-[9px] leading-none whitespace-nowrap">Forecast</span>
        </button>

        <button
          type="button"
          onClick={() => onChangeTab('riwayat')}
          className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-md cursor-pointer transition-colors ${
            activeTab === 'riwayat'
              ? 'text-blue-700 dark:text-blue-400 font-semibold'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <History className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="text-[9px] leading-none whitespace-nowrap tabular-nums">
            RFU ({rfuCount})
          </span>
        </button>

        <button
          type="button"
          onClick={() => onChangeTab('historical')}
          className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-md cursor-pointer transition-colors ${
            activeTab === 'historical'
              ? 'text-blue-700 dark:text-blue-400 font-semibold'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <FileClock className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="text-[9px] leading-none whitespace-nowrap">Histori</span>
        </button>

        {!isReadOnlyViewer && (
          <button
            type="button"
            onClick={onOpenInputModal}
            className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-md text-red-700 dark:text-red-400 font-semibold cursor-pointer active:bg-red-50 dark:active:bg-red-950/60 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="text-[9px] leading-none whitespace-nowrap">Input</span>
          </button>
        )}
      </div>
    </nav>
  );
}
