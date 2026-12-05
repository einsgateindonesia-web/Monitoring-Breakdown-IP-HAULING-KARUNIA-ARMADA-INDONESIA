import { useMemo, useState } from 'react';
import {
  getComponentNames,
  getDetailSubComponentNames,
  getSubComponentNames,
} from '../data/componentHierarchy';

export interface ComponentCascadeFieldsProps {
  idPrefix: string;
  komponen: string;
  subKomponen: string;
  detailSubKomponen: string;
  onChange: (next: {
    komponen: string;
    subKomponen: string;
    detailSubKomponen: string;
  }) => void;
  labelClassName?: string;
  inputPaddingClassName?: string;
}

const COMPONENT_NAMES = getComponentNames();
const MANUAL_OPTION_VALUE = '__MANUAL_INPUT__';

export function ComponentCascadeFields({
  idPrefix,
  komponen,
  subKomponen,
  detailSubKomponen,
  onChange,
  labelClassName = 'block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1',
  inputPaddingClassName = 'px-2.5 py-1.5',
}: ComponentCascadeFieldsProps) {
  const [manualComp, setManualComp] = useState(false);
  const [manualSub, setManualSub] = useState(false);
  const [manualDetail, setManualDetail] = useState(false);

  const subOptions = useMemo(() => getSubComponentNames(komponen), [komponen]);
  const detailOptions = useMemo(
    () => getDetailSubComponentNames(komponen, subKomponen),
    [komponen, subKomponen]
  );

  const hasCustomKomponen =
    Boolean(komponen.trim()) && !COMPONENT_NAMES.includes(komponen);
  const hasCustomSub =
    Boolean(subKomponen.trim()) && !subOptions.includes(subKomponen);
  const hasCustomDetail =
    Boolean(detailSubKomponen.trim()) &&
    !detailOptions.includes(detailSubKomponen);

  const handleKomponenSelect = (val: string) => {
    if (val === MANUAL_OPTION_VALUE) {
      setManualComp(true);
      setManualSub(true);
      setManualDetail(true);
      return;
    }
    const nextSubs = getSubComponentNames(val);
    const autoSub = nextSubs.length === 1 ? nextSubs[0] : '';
    const nextDetails = autoSub ? getDetailSubComponentNames(val, autoSub) : [];
    const autoDetail = nextDetails.length === 1 ? nextDetails[0] : '';
    setManualSub(false);
    setManualDetail(false);
    onChange({
      komponen: val,
      subKomponen: autoSub,
      detailSubKomponen: autoDetail,
    });
  };

  const handleSubSelect = (val: string) => {
    if (val === MANUAL_OPTION_VALUE) {
      setManualSub(true);
      setManualDetail(true);
      return;
    }
    const nextDetails = getDetailSubComponentNames(komponen, val);
    const autoDetail = nextDetails.length === 1 ? nextDetails[0] : '';
    setManualDetail(false);
    onChange({
      komponen,
      subKomponen: val,
      detailSubKomponen: autoDetail,
    });
  };

  const handleDetailSelect = (val: string) => {
    if (val === MANUAL_OPTION_VALUE) {
      setManualDetail(true);
      return;
    }
    onChange({
      komponen,
      subKomponen,
      detailSubKomponen: val,
    });
  };

  return (
    <>
      <div>
        <div className="flex items-center justify-between gap-2 mb-1">
          <label
            htmlFor={`${idPrefix}-komponen`}
            className={labelClassName.replace(/\bmb-\d+\b/g, '')}
          >
            KOMPONEN
          </label>
          {manualComp && (
            <button
              type="button"
              onClick={() => {
                setManualComp(false);
                setManualSub(false);
                setManualDetail(false);
              }}
              className="text-[10px] font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
            >
              Pilih daftar
            </button>
          )}
        </div>
        {manualComp ? (
          <input
            id={`${idPrefix}-komponen`}
            type="text"
            value={komponen}
            onChange={(e) =>
              onChange({
                komponen: e.target.value,
                subKomponen,
                detailSubKomponen,
              })
            }
            placeholder="Ketik komponen manual..."
            className={`w-full ${inputPaddingClassName} text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600`}
          />
        ) : (
          <select
            id={`${idPrefix}-komponen`}
            value={komponen}
            onChange={(e) => handleKomponenSelect(e.target.value)}
            className={`w-full ${inputPaddingClassName} text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600`}
          >
            <option value="" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
              -- Pilih Komponen --
            </option>
            {hasCustomKomponen && (
              <option value={komponen} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                {komponen} (Custom)
              </option>
            )}
            {COMPONENT_NAMES.map((name) => (
              <option key={name} value={name} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                {name}
              </option>
            ))}
            <option value={MANUAL_OPTION_VALUE} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
              + Ketik manual...
            </option>
          </select>
        )}
      </div>

      <div>
        <div className="flex items-center justify-between gap-2 mb-1">
          <label
            htmlFor={`${idPrefix}-subkomponen`}
            className={labelClassName.replace(/\bmb-\d+\b/g, '')}
          >
            SUB KOMPONEN
          </label>
          {manualSub && !manualComp && (
            <button
              type="button"
              onClick={() => {
                setManualSub(false);
                setManualDetail(false);
              }}
              className="text-[10px] font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
            >
              Pilih daftar
            </button>
          )}
        </div>
        {manualSub || manualComp ? (
          <input
            id={`${idPrefix}-subkomponen`}
            type="text"
            value={subKomponen}
            onChange={(e) =>
              onChange({
                komponen,
                subKomponen: e.target.value,
                detailSubKomponen,
              })
            }
            placeholder="Ketik sub komponen..."
            className={`w-full ${inputPaddingClassName} text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600`}
          />
        ) : (
          <select
            id={`${idPrefix}-subkomponen`}
            value={subKomponen}
            disabled={!komponen.trim()}
            onChange={(e) => handleSubSelect(e.target.value)}
            className={`w-full ${inputPaddingClassName} text-xs bg-white dark:bg-slate-950 disabled:bg-slate-50 dark:disabled:bg-slate-900 disabled:text-slate-400 dark:disabled:text-slate-600 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600`}
          >
            <option value="" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
              {komponen.trim()
                ? '-- Pilih Sub Komponen --'
                : '-- Pilih Komponen dulu --'}
            </option>
            {hasCustomSub && (
              <option value={subKomponen} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                {subKomponen} (Custom)
              </option>
            )}
            {subOptions.map((name) => (
              <option key={name} value={name} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                {name}
              </option>
            ))}
            {komponen.trim() && (
              <option value={MANUAL_OPTION_VALUE} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                + Ketik manual...
              </option>
            )}
          </select>
        )}
      </div>

      <div>
        <div className="flex items-center justify-between gap-2 mb-1">
          <label
            htmlFor={`${idPrefix}-detailsub`}
            className={labelClassName.replace(/\bmb-\d+\b/g, '')}
          >
            DETAIL SUB KOMPONEN
          </label>
          {manualDetail && !manualSub && !manualComp && (
            <button
              type="button"
              onClick={() => setManualDetail(false)}
              className="text-[10px] font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
            >
              Pilih daftar
            </button>
          )}
        </div>
        {manualDetail || manualSub || manualComp ? (
          <input
            id={`${idPrefix}-detailsub`}
            type="text"
            value={detailSubKomponen}
            onChange={(e) =>
              onChange({
                komponen,
                subKomponen,
                detailSubKomponen: e.target.value,
              })
            }
            placeholder="Ketik detail sub komponen..."
            className={`w-full ${inputPaddingClassName} text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600`}
          />
        ) : (
          <select
            id={`${idPrefix}-detailsub`}
            value={detailSubKomponen}
            disabled={!subKomponen.trim()}
            onChange={(e) => handleDetailSelect(e.target.value)}
            className={`w-full ${inputPaddingClassName} text-xs bg-white dark:bg-slate-950 disabled:bg-slate-50 dark:disabled:bg-slate-900 disabled:text-slate-400 dark:disabled:text-slate-600 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600`}
          >
            <option value="" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
              {subKomponen.trim()
                ? '-- Pilih Detail Sub Komponen --'
                : '-- Pilih Sub Komponen dulu --'}
            </option>
            {hasCustomDetail && (
              <option value={detailSubKomponen} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                {detailSubKomponen} (Custom)
              </option>
            )}
            {detailOptions.map((name) => (
              <option key={name} value={name} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                {name}
              </option>
            ))}
            {subKomponen.trim() && (
              <option value={MANUAL_OPTION_VALUE} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                + Ketik manual...
              </option>
            )}
          </select>
        )}
      </div>
    </>
  );
}
