import { useEffect, useRef } from 'react';

import { useUpdateTask } from '../api/queries';
import type { Task, TaskInput } from '../api/types';

/**
 * Saves edits to one task strictly one after the other, each based on the newest version this
 * screen has seen. Without the queue, two quick edits by the same person carry the same version and
 * the second is refused as if somebody else had changed the task.
 */
export function useTaskSaver(task: Task) {
  const update = useUpdateTask(task.id);
  const version = useRef(task.version);
  const tail = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    version.current = Math.max(version.current, task.version);
  }, [task.version]);

  const save = (patch: TaskInput): Promise<Task> => {
    const run = tail.current.then(async () => {
      const updated = await update.mutateAsync({ ...patch, version: version.current });
      version.current = updated.version;
      return updated;
    });
    tail.current = run.catch(() => undefined);
    return run;
  };
  return { save, isSaving: update.isPending, error: update.error };
}
