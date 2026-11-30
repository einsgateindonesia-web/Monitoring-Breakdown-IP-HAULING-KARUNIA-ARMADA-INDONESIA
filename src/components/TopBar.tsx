import { Plus } from 'lucide-react';
import { ActiveTab } from '../types/fleet';

interface TopBarProps {
  activeTab: ActiveTab;
  onChangeTab: (tab: ActiveTab) => void;
  onOpenInputModal: () => void;
  bdCount: number;
  rfuCount: number;
  waitingPartCount: number;
  scmB1Count: number;
  isScmOnly: boolean;
}

export function TopBar({
  activeTab,
  onChangeTab,
  onOpenInputModal,
  bdCount,
  rfuCount,
  waitingPartCount,
  scmB1Count,
  isScmOnly,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 no-print">
      <div className="max-w-[1680px] mx-auto px-3 sm:px-5 h-12 md:h-14 flex items-center justify-between gap-3 md:gap-6">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => onChangeTab(isScmOnly ? 'scm_role' : 'board')}
          title="Monitoring Breakdown IP HAULING KARUNIA ARMADA INDONESIA"
          className="text-xs sm:text-sm lg:text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 truncate max-w-[205px] sm:max-w-[240px] lg:max-w-[280px] xl:max-w-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
        >
          Monitoring Breakdown IP HAULING KARUNIA ARMADA INDONESIA
        </button>

        {/* Zone 2: Clean single-line navigation links (Desktop/Tablet md+; mobile uses Bottom Tab Bar) */}
        <nav className="hidden md:flex items-center gap-4 xl:gap-5 text-xs lg:text-sm font-medium overflow-x-auto">
          {!isScmOnly && (
            <>
              <button
                type="button"
                onClick={() => onChangeTab('board')}
                className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none ${
                  activeTab === 'board'
                    ? 'border-blue-700 dark:border-blue-400 text-slate-900 dark:text-white font-semibold'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Board Operasi
              </button>
              <button
                type="button"
                onClick={() => onChangeTab('waiting_part')}
                className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums focus-visible:outline-none ${
                  activeTab === 'waiting_part'
                    ? 'border-red-700 dark:border-red-400 text-red-700 dark:text-red-400 font-semibold'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Waiting Part ({waitingPartCount})
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => onChangeTab('scm_role')}
            className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums focus-visible:outline-none ${
              activeTab === 'scm_role'
                ? 'border-blue-700 dark:border-blue-400 text-blue-700 dark:text-blue-400 font-semibold'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            ROLE SCM ({scmB1Count})
          </button>

          {!isScmOnly && (
            <>
              <button
                type="button"
                onClick={() => onChangeTab('dashboard')}
                className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums focus-visible:outline-none ${
                  activeTab === 'dashboard'
                    ? 'border-blue-700 dark:border-blue-400 text-slate-900 dark:text-white font-semibold'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Area Dashboard BD ({bdCount})
              </button>
              <button
                type="button"
                onClick={() => onChangeTab('riwayat')}
                className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums focus-visible:outline-none ${
                  activeTab === 'riwayat'
                    ? 'border-blue-700 dark:border-blue-400 text-slate-900 dark:text-white font-semibold'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Riwayat RFU ({rfuCount})
              </button>
              <button
                type="button"
                onClick={() => onChangeTab('historical')}
                className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none ${
                  activeTab === 'historical'
                    ? 'border-blue-700 dark:border-blue-400 text-slate-900 dark:text-white font-semibold'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Historical BD
              </button>
            </>
          )}
        </nav>

        {/* Zone 3: 1 primary action (hidden for SCM-only users) */}
        <div className="flex items-center shrink-0">
          {!isScmOnly ? (
            <button
              type="button"
              onClick={onOpenInputModal}
              className="inline-flex items-center gap-1.5 px-3 md:px-4 py-1.5 md:py-2 min-h-[36px] md:min-h-0 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Input BD Unit</span>
            </button>
          ) : (
            <span className="px-2.5 py-1 text-xs font-semibold text-blue-800 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800/80 rounded">
              Akses Khusus SCM
            </span>
          )}
        </div>
      </div>
    </header>
  );
}
