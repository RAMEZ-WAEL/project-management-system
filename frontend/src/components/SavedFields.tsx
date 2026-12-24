import { useEffect, useRef, useState } from 'react';

import { MultiCheck } from './TaskForm';
import { Input } from './ui';

/**
 * A date that is saved when it is complete. A date input reports a value after every key: typing
 * the year 2031 passes through 0002, 0020 and 0203, and saving those stored nonsense and closed the
 * input before the year was finished.
 */
export function SavedDate({
  value,
  onSave,
  ...rest
}: {
  value: string;
  onSave: (value: string | null) => Promise<unknown>;
  id?: string;
  disabled?: boolean;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
}) {
  const [text, setText] = useState(value);
  const [saved, setSaved] = useState(value);
  if (value !== saved) {
    setSaved(value);
    setText(value);
  }
  const sending = useRef<string | null>(null);

  const commit = (next: string) => {
    if (next === value || next === sending.current) return;
    if (next && Number(next.slice(0, 4)) < 1900) return;
    sending.current = next;
    onSave(next || null)
      .catch(() => setText(value))
      .finally(() => (sending.current = null));
  };

  useEffect(() => {
    // Choosing a day in the calendar keeps the focus in the input, so do not wait for it to leave.
    if (!text) return;
    const timer = setTimeout(() => commit(text), 900);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  return (
    <Input
      {...rest}
      type="date"
      min="1900-01-01"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={(e) => {
        // Half a date is not the same as "no date".
        if (e.target.validity.badInput) setText(value);
        else commit(e.target.value);
      }}
    />
  );
}

/** Checkboxes that show every tick at once and save them together after a short pause. */
export function SavedMultiCheck<T extends { id: number }>({
  selected,
  onSave,
  ...rest
}: {
  legend: string;
  items: T[];
  selected: number[];
  onSave: (ids: number[]) => Promise<unknown>;
  render: (item: T) => React.ReactNode;
  empty: string;
}) {
  const [draft, setDraft] = useState<number[] | null>(null);
  const waiting = useRef<{ ids: number[]; timer: ReturnType<typeof setTimeout> } | null>(null);
  const save = useRef(onSave);
  useEffect(() => {
    save.current = onSave;
  }, [onSave]);

  const flush = () => {
    const pending = waiting.current;
    if (!pending) return;
    clearTimeout(pending.timer);
    waiting.current = null;
    // Afterwards show the server's list again, unless something else was ticked meanwhile.
    const settle = () => setDraft((current) => (current === pending.ids ? null : current));
    save.current(pending.ids).then(settle, settle);
  };
  // Leaving the page within the pause must not lose the last tick.
  useEffect(() => () => flush(), []);

  const change = (ids: number[]) => {
    setDraft(ids);
    if (waiting.current) clearTimeout(waiting.current.timer);
    waiting.current = { ids, timer: setTimeout(flush, 400) };
  };
  return <MultiCheck {...rest} selected={draft ?? selected} onChange={change} />;
}
