import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { normalizeSearchText } from "../../utils/formatters";
import type { HistoryFilterOption } from "./types";

type HistoryFilterComboboxProps = {
  options: HistoryFilterOption[];
  value: string;
  searchPlaceholder: string;
  ariaLabel: string;
  onChange: (value: string) => void;
};

export function HistoryFilterCombobox({ options, value, searchPlaceholder, ariaLabel, onChange }: HistoryFilterComboboxProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listboxId = useId();

  function handleListKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      setIsOpen(false);
      triggerRef.current?.focus();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const choices = [...(rootRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') || [])];
    if (!choices.length) return;
    event.preventDefault();
    const current = choices.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "ArrowDown" ? (current + 1) % choices.length : (current - 1 + choices.length) % choices.length;
    choices[next].focus();
  }

  useEffect(() => {
    function handleClick(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }

    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  const selected = options.find((option) => option.value === value) || options[0];
  const filteredOptions = useMemo(() => {
    const normalizedQuery = normalizeSearchText(query.trim());
    if (!normalizedQuery) return options;
    return options.filter((option) => normalizeSearchText(option.label).includes(normalizedQuery));
  }, [options, query]);

  return (
    <div className="history-filter-combobox" ref={rootRef}>
      <button
        ref={triggerRef}
        className="history-filter-trigger"
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={listboxId}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setIsOpen(true);
            requestAnimationFrame(() => rootRef.current?.querySelector<HTMLButtonElement>('[role="option"]')?.focus());
          }
          if (event.key === "Escape") setIsOpen(false);
        }}
        onClick={() => setIsOpen((current) => !current)}
      >
        <span>{selected?.label || "Todos"}</span>
        {selected?.value ? <span className="history-filter-count">{(selected.count || 0).toLocaleString("es")}</span> : null}
        <ChevronDown size={15} />
      </button>

      {isOpen ? (
        <div id={listboxId} className="history-filter-popover" role="listbox" aria-label={ariaLabel} onKeyDown={handleListKeyDown}>
          <label className="history-filter-search">
            <Search size={14} />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={searchPlaceholder} autoFocus />
          </label>
          <div className="history-filter-options">
            {filteredOptions.length === 0 ? (
              <div className="history-filter-empty">Sin resultados</div>
            ) : (
              filteredOptions.map((option) => (
                <button
                  key={option.value || "__all__"}
                  type="button"
                  role="option"
                  aria-selected={option.value === value}
                  tabIndex={option.value === value ? 0 : -1}
                  onClick={() => {
                    onChange(option.value);
                    setIsOpen(false);
                    setQuery("");
                  }}
                >
                  <span>{option.label}</span>
                  <span className="history-filter-count">{option.count.toLocaleString("es")}</span>
                  {option.value === value ? <Check size={14} /> : null}
                </button>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
