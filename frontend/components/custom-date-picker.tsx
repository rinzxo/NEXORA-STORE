"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Calendar, ChevronLeft, ChevronRight, X } from "lucide-react";

const MONTH_NAMES_ID = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

const SHORT_MONTH_NAMES_ID = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
];

const WEEKDAY_LABELS = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];

function getJakartaTodayYmd() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function parseYmd(value: string): { year: number; month: number; day: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }
  const [y, m, d] = value.split("-").map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) {
    return null;
  }
  return { year: y, month: m - 1, day: d };
}

function formatDisplayDate(value: string) {
  const parsed = parseYmd(value);
  if (!parsed) {
    return "";
  }
  return `${parsed.day} ${SHORT_MONTH_NAMES_ID[parsed.month]} ${parsed.year}`;
}

function toYmd(year: number, monthIndex: number, day: number) {
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function CustomDatePicker({
  label,
  value,
  onChange,
  placeholder = "Pilih tanggal",
}: {
  label?: string;
  value: string;
  onChange: (nextValue: string) => void;
  placeholder?: string;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const todayYmd = useMemo(() => getJakartaTodayYmd(), []);
  const initialDate = parseYmd(value) ?? parseYmd(todayYmd)!;
  const [viewYear, setViewYear] = useState(initialDate.year);
  const [viewMonth, setViewMonth] = useState(initialDate.month);

  useEffect(() => {
    const parsed = parseYmd(value);
    if (parsed) {
      setViewYear(parsed.year);
      setViewMonth(parsed.month);
    }
  }, [value]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    function handlePointerDown(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [isOpen]);

  const calendarCells = useMemo(() => {
    const firstDayOfMonth = new Date(Date.UTC(viewYear, viewMonth, 1));
    // Monday-first index (0 = Mon ... 6 = Sun)
    const startOffset = (firstDayOfMonth.getUTCDay() + 6) % 7;
    const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();
    const cells: Array<{ day: number; ymd: string } | null> = [];

    for (let i = 0; i < startOffset; i += 1) {
      cells.push(null);
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      cells.push({
        day,
        ymd: toYmd(viewYear, viewMonth, day),
      });
    }
    return cells;
  }, [viewMonth, viewYear]);

  function handlePrevMonth() {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function handleNextMonth() {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  const displayValue = formatDisplayDate(value);

  return (
    <div ref={containerRef} className="relative inline-flex items-center gap-1.5">
      {label ? <span className="text-xs font-semibold text-slate-600">{label}</span> : null}
      <div className="relative inline-flex items-center">
        <button
          type="button"
          onClick={() => setIsOpen((current) => !current)}
          className={`inline-flex h-9 items-center gap-2 rounded-xl border px-3 text-xs font-semibold transition ${
            value
              ? "border-red-300 bg-red-50/70 text-red-900"
              : "border-slate-200 bg-white text-slate-600 hover:border-red-200 hover:text-slate-900"
          }`}
        >
          <Calendar className="h-3.5 w-3.5 text-red-600" />
          <span>{displayValue || placeholder}</span>
        </button>
        {value ? (
          <button
            type="button"
            onClick={() => {
              onChange("");
              setIsOpen(false);
            }}
            className="ml-1 inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700"
            aria-label="Hapus tanggal"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      {isOpen ? (
        <div className="absolute right-0 top-[calc(100%+0.5rem)] z-50 w-72 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-[0_20px_50px_rgba(15,23,42,0.16)]">
          <div className="flex items-center justify-between gap-2 pb-2.5">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
              aria-label="Bulan sebelumnya"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-sm font-bold text-slate-900">
              {MONTH_NAMES_ID[viewMonth]} {viewYear}
            </span>
            <button
              type="button"
              onClick={handleNextMonth}
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
              aria-label="Bulan berikutnya"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center">
            {WEEKDAY_LABELS.map((dayLabel) => (
              <span key={dayLabel} className="py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {dayLabel}
              </span>
            ))}
            {calendarCells.map((cell, index) => {
              if (!cell) {
                return <span key={`empty-${index}`} className="h-8" />;
              }

              const isSelected = cell.ymd === value;
              const isToday = cell.ymd === todayYmd;

              return (
                <button
                  key={cell.ymd}
                  type="button"
                  onClick={() => {
                    onChange(cell.ymd);
                    setIsOpen(false);
                  }}
                  className={`flex h-8 w-full items-center justify-center rounded-xl text-xs font-semibold transition ${
                    isSelected
                      ? "bg-red-600 font-bold text-white shadow-sm"
                      : isToday
                        ? "border border-red-300 bg-red-50 text-red-700 hover:bg-red-100"
                        : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5">
            <button
              type="button"
              onClick={() => {
                onChange(todayYmd);
                setIsOpen(false);
              }}
              className="rounded-lg px-2.5 py-1 text-xs font-bold text-red-700 transition hover:bg-red-50"
            >
              Hari Ini
            </button>
            {value ? (
              <button
                type="button"
                onClick={() => {
                  onChange("");
                  setIsOpen(false);
                }}
                className="rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
              >
                Hapus
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

