import { changeProps, type Change } from '../../shared/records.ts';
import type { NotePath } from '../../shared/types.ts';
import { ApiFailure } from '../lib/api.ts';
import { editNote, type Undo } from './tidy.ts';

/** Changes properties and nothing else in the note. */
export const editProps = (path: NotePath, change: Change): Promise<Undo> =>
  editNote(path, (content) => {
    try {
      return changeProps(content, change);
    } catch (error) {
      throw new ApiFailure(0, 'props', (error as Error).message);
    }
  });
