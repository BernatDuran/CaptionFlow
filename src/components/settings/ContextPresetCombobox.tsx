import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { formatPreset } from "./constants";

export type ContextPresetOption = {
  value: number;
  label: string;
  count: number;
  unknownCount: number;
};

type ContextPresetComboboxProps = {
  value: number;
  options: ContextPresetOption[];
  onChange: (value: number) => void;
};

function ContextCountChip({ option }: { option?: ContextPresetOption }) {
  const count = option?.count ?? 0;
  const unknownCount = option?.unknownCount ?? 0;

  return (
    <span
      className="minimum-context-count-chip"
      title={
        unknownCount > 0
          ? `${count} modelos cumplen el criterio; ${unknownCount} sin contexto informado.`
          : `${count} modelos cumplen el criterio.`
      }
    >
      <span>{count}</span>
      {unknownCount > 0 ? <span className="minimum-context-count-chip-unknown">+ {unknownCount} s/c</span> : null}
    </span>
  );
}

export function ContextPresetCombobox({ value, options, onChange }: ContextPresetComboboxProps) {
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const selected = options.find((option) => option.value === value) || options[0];

  useEffect(() => {
    function handleClick(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }

    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  return (
    <div className="context-combobox" ref={rootRef}>
      <button className="context-combobox-trigger" type="button" onClick={() => setIsOpen((current) => !current)}>
        <span>{selected?.label || formatPreset(value)}</span>
        <ContextCountChip option={selected} />
        <ChevronDown size={16} />
      </button>

      {isOpen ? (
        <div className="context-combobox-popover" role="listbox">
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              role="option"
              aria-selected={option.value === value}
              onClick={() => {
                onChange(option.value);
                setIsOpen(false);
              }}
            >
              <span>{option.label}</span>
              <ContextCountChip option={option} />
              {option.value === value ? <Check size={14} /> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
