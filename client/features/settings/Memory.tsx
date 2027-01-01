import type { Fact } from '../../../shared/memory.ts';
import { dropFact, memoryOf } from '../../store/life.ts';
import { attempt } from '../../store/actions.ts';
import { useVault } from '../../store/vault.ts';
import { toast } from '../../store/ui.ts';
import { Button } from '../../ui/index.ts';
import css from './settings.module.css';

async function forget(fact: Fact): Promise<void> {
  const { message, undo } = await dropFact(fact);
  toast(message, { action: { label: 'Undo', run: undo } });
}

/** Everything Atlas was told to remember. It is a plain note, and can be changed there too. */
export function MemorySettings() {
  const facts = useVault(memoryOf);
  return (
    <div className={css.item}>
      <h3>What Atlas remembers</h3>
      <p>Say "Remember that I'm allergic to nuts", and it knows that in every conversation, and when it plans your meals. It never goes to a job on the web. Ask "What do you know about me?" or say "Forget that I'm allergic to nuts".</p>
      {facts.length > 0 && (
        <ul className={css.setups}>
          {facts.map((fact) => (
            <li key={`${fact.path} ${fact.line}`}>
              <span>{fact.text}</span>
              <Button size="small" variant="quiet" aria-label={`Forget: ${fact.text}`} onClick={() => void attempt(() => forget(fact))}>
                Forget
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
