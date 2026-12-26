import { useState } from 'react';
import type { ClaudeStatus } from '../../../shared/types.ts';
import { loadSkills } from '../../store/runs.ts';
import { Button, Problem } from '../../ui/index.ts';

/** Says why skills cannot run, and how to change that. */
export function ClaudeProblem({ claude }: { claude: ClaudeStatus }) {
  const [looking, setLooking] = useState(false);
  if (!claude.problem) return null;
  return (
    <Problem
      action={
        <Button
          size="small"
          busy={looking}
          onClick={async () => {
            setLooking(true);
            await loadSkills(true);
            setLooking(false);
          }}
        >
          Look again
        </Button>
      }
    >
      {claude.problem}
      {!claude.found && (
        <>
          {' '}
          <a href="https://code.claude.com/docs" target="_blank" rel="noreferrer">
            How to get it
          </a>
        </>
      )}
    </Problem>
  );
}
