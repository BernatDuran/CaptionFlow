import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { normalizeSearchText } from "../../utils/formatters";
import type { HistoryFilterOption } from "./types";

type HistoryFilterComboboxProps = {
  options: HistoryFilterOption[];
  value: string;
  searchPlaceholder: string;
  onChange: (value: string) => void;
};

export function HistoryFilterCombobox({ options, value, searchPlaceholder, onChange }: HistoryFilterComboboxProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);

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
      <button className="history-filter-trigger" type="button" onClick={() => setIsOpen((current) => !current)}>
        <span>{selected?.label || "Todos"}</span>
        {selected?.value ? <span className="history-filter-count">{(selected.count || 0).toLocaleString("es")}</span> : null}
        <ChevronDown size={15} />
      </button>

      {isOpen ? (
        <div className="history-filter-popover" role="listbox">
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
