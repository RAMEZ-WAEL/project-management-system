import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { BoardColumn, Task } from '../api/types';
import { applyMove } from '../pages/BoardPage';
import { Dialog } from './Dialog';
import { Pagination } from './Pagination';
import { TaskFilters, type TaskFilterState } from './TaskFilters';

function DialogHarness({ onClose }: { onClose: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open it</button>
      <Dialog
        open={open}
        title="Edit thing"
        onClose={() => {
          onClose();
          setOpen(false);
        }}
      >
        <input aria-label="First" />
        <button>Last</button>
      </Dialog>
    </>
  );
}

describe('Dialog', () => {
  it('moves focus in, traps Tab, closes on Escape and restores focus', async () => {
    const onClose = vi.fn();
    render(<DialogHarness onClose={onClose} />);
    const opener = screen.getByRole('button', { name: 'Open it' });
    await userEvent.click(opener);
    expect(screen.getByRole('dialog', { name: 'Edit thing' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close dialog' })).toHaveFocus();
    await userEvent.tab();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Last' })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Close dialog' })).toHaveFocus(); // wrapped
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });
});

describe('Pagination', () => {
  it('shows the range and disables edges', async () => {
    const onPage = vi.fn();
    render(<Pagination page={1} pageSize={25} count={60} onPage={onPage} />);
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(onPage).toHaveBeenCalledWith(2);
  });
  it('renders nothing for empty results', () => {
    const { container } = render(<Pagination page={1} pageSize={25} count={0} onPage={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });
});

const EMPTY: TaskFilterState = {
  search: '',
  status: '',
  priority: '',
  assignee: '',
  label: '',
  project: '',
  overdue: '',
  open: '',
};

describe('TaskFilters', () => {
  it('maps the status picker onto open/status filters', async () => {
    const onChange = vi.fn();
    render(<TaskFilters value={EMPTY} onChange={onChange} />);
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'open');
    expect(onChange).toHaveBeenCalledWith({ open: 'true', status: '' });
    await userEvent.click(screen.getByLabelText('Overdue only'));
    expect(onChange).toHaveBeenCalledWith({ overdue: 'true' });
  });
  it('debounces search input', async () => {
    const onChange = vi.fn();
    render(<TaskFilters value={EMPTY} onChange={onChange} />);
    await userEvent.type(screen.getByLabelText('Search tasks'), 'WEB-1');
    expect(onChange).not.toHaveBeenCalledWith({ search: 'WEB-1' });
    await new Promise((r) => setTimeout(r, 350));
    expect(onChange).toHaveBeenCalledWith({ search: 'WEB-1' });
  });
});

const t = (id: number, status: Task['status']) => ({ id, status }) as Task;
const col = (status: Task['status'], tasks: Task[]): BoardColumn => ({
  status,
  label: status,
  count: tasks.length,
  tasks,
});

describe('applyMove (optimistic board update)', () => {
  it('moves a card across columns before a target and fixes counts', () => {
    const before = [col('todo', [t(1, 'todo'), t(2, 'todo')]), col('in_progress', [t(3, 'in_progress')])];
    const after = applyMove(before, 1, 'in_progress', 3);
    expect(after[0].tasks.map((x) => x.id)).toEqual([2]);
    expect(after[1].tasks.map((x) => x.id)).toEqual([1, 3]);
    expect(after[1].tasks[0].status).toBe('in_progress');
    expect([after[0].count, after[1].count]).toEqual([1, 2]);
  });
  it('reorders within a column', () => {
    const after = applyMove([col('todo', [t(1, 'todo'), t(2, 'todo'), t(3, 'todo')])], 3, 'todo', 1);
    expect(after[0].tasks.map((x) => x.id)).toEqual([3, 1, 2]);
    expect(after[0].count).toBe(3);
  });
});
