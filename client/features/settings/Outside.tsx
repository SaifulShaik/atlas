import { useState } from 'react';
import { FEEDS } from '../../../shared/outside.ts';
import { api, messageOf } from '../../lib/api.ts';
import { updateSettings } from '../../store/actions.ts';
import { useSettings } from '../../store/vault.ts';
import { Button, Check, TextField } from '../../ui/index.ts';
import css from './settings.module.css';

/** Weather and news for "Start my day". Both are off until somebody names a city or picks a source. */
export function OutsideSettings() {
  const { city, news } = useSettings().talk;
  const [name, setName] = useState('');
  const [problem, setProblem] = useState<string>();
  const [isBusy, setBusy] = useState(false);
  const put = async (): Promise<void> => {
    setBusy(true);
    try {
      const { city: found } = await api.findCity(name.trim());
      setProblem(found ? undefined : 'No city has this name. Add the country, such as "Paris, France".');
      if (found && (await updateSettings({ talk: { city: found } }))) setName('');
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={css.item}>
      <h3>Weather and news</h3>
      <p>
        With a city, "Start my day" begins with the weather, and you can ask "Do I need an umbrella tomorrow?" The weather comes from Open-Meteo, which gets to know the city and nothing else. Headlines come straight from the sources you pick. Neither uses Claude.
      </p>
      {city && (
        <ul className={css.setups}>
          <li>
            <span>
              <strong>{city.name}</strong>
              <small>{city.country}</small>
            </span>
            <Button size="small" variant="quiet" aria-label={`Remove ${city.name}`} onClick={() => void updateSettings({ talk: { city: null } })}>
              Remove
            </Button>
          </li>
        </ul>
      )}
      <form
        className={css.setup}
        onSubmit={(event) => {
          event.preventDefault();
          void put();
        }}
      >
        <TextField label={city ? 'Another city' : 'Your city'} value={name} maxLength={60} placeholder="Lisbon" autoComplete="off" error={problem} onChange={({ target }) => setName(target.value)} />
        <Button type="submit" busy={isBusy} disabled={!name.trim()}>
          Use this city
        </Button>
      </form>
      <fieldset className={css.feeds}>
        <legend>Headlines for the morning</legend>
        {FEEDS.map(({ id, name: label }) => (
          <label key={id}>
            <Check label={label} checked={news.includes(id)} onChange={({ target: { checked } }) => void updateSettings({ talk: { news: checked ? [...news, id] : news.filter((one) => one !== id) } })} />
            <span aria-hidden>{label}</span>
          </label>
        ))}
      </fieldset>
    </div>
  );
}
