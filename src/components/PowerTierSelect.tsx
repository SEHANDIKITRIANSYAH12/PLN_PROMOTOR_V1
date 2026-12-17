'use client';

import React, { useState, useMemo } from 'react';
import { ChevronDown, Search, X, Check, Zap } from 'lucide-react';
import { TANGGA_DAYA_GROUPS, PowerLimiterEntry } from '@/lib/powerLimiterStandard';

interface PowerTierSelectProps {
  value: string;
  onChange: (val: string) => void;
  placeholder: string;
  allowClear?: boolean;
  title: string;
}

export const PowerTierSelect: React.FC<PowerTierSelectProps> = ({
  value,
  onChange,
  placeholder,
  allowClear = false,
  title,
}) => {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [activeGroup, setActiveGroup] = useState<string>('ALL');

  const selectedEntry: PowerLimiterEntry | undefined = useMemo(() => {
    if (!value) return undefined;
    for (const grp of TANGGA_DAYA_GROUPS) {
      const found = grp.items.find((it) => it.dayaVA.toLocaleString('id-ID') === value);
      if (found) return found;
    }
    return undefined;
  }, [value]);

  const filteredGroups = useMemo(() => {
    const q = search.toLowerCase().trim();
    return TANGGA_DAYA_GROUPS.filter((g) => activeGroup === 'ALL' || g.label === activeGroup)
      .map((g) => ({
        ...g,
        items: g.items.filter((it) => {
          if (!q) return true;
          return (
            it.dayaLabel.toLowerCase().includes(q) ||
            String(it.dayaVA).includes(q.replace(/\./g, '')) ||
            it.breakerLabel.toLowerCase().includes(q)
          );
        }),
      }))
      .filter((g) => g.items.length > 0);
  }, [search, activeGroup]);

  return (
    <>
      <div className="relative flex items-center">
        <button
          type="button"
          onClick={() => {
            setSearch('');
            setOpen(true);
          }}
          className="w-full min-h-[38px] px-3 py-1.5 pr-9 border border-slate-300 rounded-lg text-xs text-left bg-white hover:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition flex items-center justify-between gap-2 cursor-pointer"
        >
          {value ? (
            <span className="font-mono font-bold text-slate-900 truncate">
              {selectedEntry ? selectedEntry.dayaLabel : `${value} VA`}
              {selectedEntry && (
                <span className="ml-1.5 font-sans font-medium text-[11px] text-slate-500">
                  ({selectedEntry.breakerLabel})
                </span>
              )}
            </span>
          ) : (
            <span className="text-slate-400 font-normal truncate">{placeholder}</span>
          )}
        </button>

        {allowClear && value ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
            }}
            className="absolute right-2 p-1 text-slate-400 hover:text-rose-600 rounded-md cursor-pointer"
            title="Kosongkan"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        ) : (
          <ChevronDown className="w-4 h-4 text-slate-400 absolute right-2.5 pointer-events-none" />
        )}
      </div>

      {open && (
        <div
          className="fixed inset-0 z-[80] bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[85vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-4 py-3.5 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Zap className="w-4 h-4 text-amber-400" />
                <span className="font-bold text-sm">{title}</span>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1 text-slate-400 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Search & Group Filter Pills */}
            <div className="p-3 border-b border-slate-200 bg-slate-50 space-y-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  autoFocus
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari daya (contoh: 1300, 105000, 240 kVA)..."
                  className="w-full h-9 pl-9 pr-3 rounded-xl border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setActiveGroup('ALL')}
                  className={`px-2.5 py-1 rounded-full font-bold shrink-0 cursor-pointer transition ${
                    activeGroup === 'ALL'
                      ? 'bg-blue-600 text-white'
                      : 'bg-white border border-slate-200 text-slate-600'
                  }`}
                >
                  Semua
                </button>
                {TANGGA_DAYA_GROUPS.map((g) => (
                  <button
                    key={g.label}
                    type="button"
                    onClick={() => setActiveGroup(g.label)}
                    className={`px-2.5 py-1 rounded-full font-bold shrink-0 cursor-pointer transition ${
                      activeGroup === g.label
                        ? 'bg-blue-600 text-white'
                        : 'bg-white border border-slate-200 text-slate-600'
                    }`}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Scrollable List */}
            <div className="overflow-y-auto flex-1 divide-y divide-slate-100">
              {allowClear && (
                <button
                  type="button"
                  onClick={() => {
                    onChange('');
                    setOpen(false);
                  }}
                  className="w-full px-4 py-3 text-left text-xs font-semibold text-slate-500 hover:bg-slate-50 flex items-center justify-between cursor-pointer"
                >
                  <span>Kosongkan (Pasang Baru / Tidak Ada Daya Lama)</span>
                  {!value && <Check className="w-4 h-4 text-blue-600" />}
                </button>
              )}

              {filteredGroups.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  Daya tidak ditemukan pada standar tangga daya PLN.
                </div>
              ) : (
                filteredGroups.map((grp) => (
                  <div key={grp.label}>
                    <div className="px-4 py-1.5 bg-slate-100/90 text-[10.5px] font-extrabold uppercase tracking-wider text-slate-600 sticky top-0">
                      {grp.label}
                    </div>
                    <div className="divide-y divide-slate-100">
                      {grp.items.map((item) => {
                        const val = item.dayaVA.toLocaleString('id-ID');
                        const isSelected = value === val;
                        return (
                          <button
                            key={item.dayaVA}
                            type="button"
                            onClick={() => {
                              onChange(val);
                              setOpen(false);
                            }}
                            className={`w-full px-4 py-3 text-left flex items-center justify-between gap-3 transition cursor-pointer ${
                              isSelected ? 'bg-blue-50/80' : 'hover:bg-slate-50 active:bg-blue-50/50'
                            }`}
                          >
                            <div>
                              <div className="font-mono font-bold text-xs text-slate-900">
                                {item.dayaLabel}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {item.breakerLabel} • {item.kwhMeter}
                                {item.ctRatio ? ` • CT ${item.ctRatio} (${item.faktorKali}x)` : ''}
                              </div>
                            </div>
                            {isSelected && <Check className="w-4 h-4 text-blue-600 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
