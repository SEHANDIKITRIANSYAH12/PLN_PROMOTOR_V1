'use client';

import React from 'react';
import { Pencil, Trash2 } from 'lucide-react';

interface ActionButtonProps {
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  title?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  label?: string;
  className?: string;
}

const SIZE_ICON_ONLY = {
  sm: 'w-7 h-7',
  md: 'w-8 h-8',
} as const;

const SIZE_WITH_LABEL = {
  sm: 'px-2.5 py-1 text-[11px]',
  md: 'px-3 py-1.5 text-xs',
} as const;

/**
 * Standar tunggal tombol Edit di seluruh aplikasi (SRP + UI Consistency).
 */
export const EditActionButton: React.FC<ActionButtonProps> = ({
  onClick,
  title = 'Edit data',
  disabled = false,
  size = 'md',
  label,
  className = '',
}) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    title={title}
    aria-label={title}
    className={`inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-200/90 bg-amber-50 text-amber-700 font-semibold transition-colors cursor-pointer hover:bg-amber-100 hover:border-amber-300 active:scale-[0.97] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-amber-50 shrink-0 ${
      label ? SIZE_WITH_LABEL[size] : SIZE_ICON_ONLY[size]
    } ${className}`}
  >
    <Pencil className="w-3.5 h-3.5 shrink-0" />
    {label && <span>{label}</span>}
  </button>
);

/**
 * Standar tunggal tombol Hapus di seluruh aplikasi (SRP + UI Consistency).
 */
export const DeleteActionButton: React.FC<ActionButtonProps> = ({
  onClick,
  title = 'Hapus data',
  disabled = false,
  size = 'md',
  label,
  className = '',
}) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    title={title}
    aria-label={title}
    className={`inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-200/90 bg-rose-50 text-rose-600 font-semibold transition-colors cursor-pointer hover:bg-rose-100 hover:border-rose-300 active:scale-[0.97] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-rose-50 shrink-0 ${
      label ? SIZE_WITH_LABEL[size] : SIZE_ICON_ONLY[size]
    } ${className}`}
  >
    <Trash2 className="w-3.5 h-3.5 shrink-0" />
    {label && <span>{label}</span>}
  </button>
);
