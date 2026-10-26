import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';

import { ApiError } from '../api/client';
import { useAssignable, useCreateTask, useLabels } from '../api/queries';
import type { TaskPriority, TaskStatus } from '../api/types';
import { PRIORITIES, STATUSES } from '../lib/vocab';
import { Dialog } from './Dialog';
import { useToast } from './Toast';
import { Button, Field, Input, Select, Textarea } from './ui';

export function MultiCheck<T extends { id: number }>({
  legend,
  items,
  selected,
  onChange,
  render,
  empty,
}: {
  legend: string;
  items: T[];
  selected: number[];
  onChange: (ids: number[]) => void;
  render: (item: T) => React.ReactNode;
  empty: string;
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium text-slate-700">{legend}</legend>
      {items.length === 0 ? (
        <p className="mt-1 text-xs text-slate-500">{empty}</p>
      ) : (
        <div className="mt-1 flex max-h-36 flex-wrap gap-2 overflow-y-auto">
          {items.map((item) => {
            const checked = selected.includes(item.id);
            return (
              <label
                key={item.id}
                className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-sm ring-1 ${checked ? 'bg-indigo-50 ring-indigo-300' : 'bg-white ring-slate-200'}`}
              >
                <input
                  type="checkbox"
                  className="accent-indigo-600"
                  checked={checked}
                  onChange={() =>
                    onChange(checked ? selected.filter((i) => i !== item.id) : [...selected, item.id])
                  }
                />
                {render(item)}
              </label>
            );
          })}
        </div>
      )}
    </fieldset>
  );
}

const EMPTY = {
  title: '',
  description: '',
  status: 'todo' as TaskStatus,
  priority: 'medium' as TaskPriority,
  due_date: '',
};

interface CreateTaskProps {
  projectId: number;
  orgId: number;
  open: boolean;
  onClose: () => void;
  initialStatus?: TaskStatus;
}

/** The form is mounted only while open, so every opening starts from a clean state. */
export function CreateTaskDialog(props: CreateTaskProps) {
  return (
    <Dialog open={props.open} onClose={props.onClose} title="New task" size="lg">
      {props.open && <CreateTaskForm {...props} />}
    </Dialog>
  );
}

function CreateTaskForm({ projectId, orgId, onClose, initialStatus = 'todo' }: CreateTaskProps) {
  const create = useCreateTask();
  const assignable = useAssignable(projectId);
  const labels = useLabels(projectId);
  const toast = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState({ ...EMPTY, status: initialStatus });
  const [assignees, setAssignees] = useState<number[]>([]);
  const [labelIds, setLabelIds] = useState<number[]>([]);
  const errors = create.error instanceof ApiError ? create.error.fieldErrors : {};

  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate(
      {
        project: projectId,
        ...form,
        due_date: form.due_date || null,
        assignee_ids: assignees,
        label_ids: labelIds,
      },
      {
        onSuccess: (task) => {
          onClose();
          toast(`Created ${task.key}`);
          if ((e.nativeEvent as SubmitEvent).submitter?.dataset.open === 'true')
            navigate(`/o/${orgId}/tasks/${task.id}`);
        },
      },
    );
  };

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {create.error && !Object.keys(errors).length && (
        <p role="alert" className="text-sm text-rose-600">
          {create.error.message}
        </p>
      )}
      <Field label="Title" error={errors.title}>
        {(p) => (
          <Input
            {...p}
            data-autofocus
            maxLength={200}
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
          />
        )}
      </Field>
      <Field label="Description" error={errors.description}>
        {(p) => (
          <Textarea
            {...p}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />
        )}
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Status" error={errors.status}>
          {(p) => (
            <Select
              {...p}
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value as TaskStatus })}
            >
              {STATUSES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Priority" error={errors.priority}>
          {(p) => (
            <Select
              {...p}
              value={form.priority}
              onChange={(e) => setForm({ ...form, priority: e.target.value as TaskPriority })}
            >
              {PRIORITIES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Due date" error={errors.due_date}>
          {(p) => (
            <Input
              {...p}
              type="date"
              value={form.due_date}
              onChange={(e) => setForm({ ...form, due_date: e.target.value })}
            />
          )}
        </Field>
      </div>
      <MultiCheck
        legend="Assignees"
        items={assignable.data ?? []}
        selected={assignees}
        onChange={setAssignees}
        render={(u) => u.full_name}
        empty="No assignable members."
      />
      {errors.assignee_ids && <p className="text-xs text-rose-600">{errors.assignee_ids[0]}</p>}
      <MultiCheck
        legend="Labels"
        items={labels.data ?? []}
        selected={labelIds}
        onChange={setLabelIds}
        render={(l) => (
          <>
            <span className="size-2 rounded-full" style={{ backgroundColor: l.color }} aria-hidden="true" />
            {l.name}
          </>
        )}
        empty="This project has no labels yet."
      />
      <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="submit"
          variant="secondary"
          data-open="true"
          loading={create.isPending}
          disabled={!form.title.trim()}
        >
          Create and open
        </Button>
        <Button type="submit" loading={create.isPending} disabled={!form.title.trim()}>
          Create task
        </Button>
      </div>
    </form>
  );
}
