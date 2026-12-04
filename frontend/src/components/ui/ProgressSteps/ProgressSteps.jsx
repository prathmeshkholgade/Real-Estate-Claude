import stepDoneIcon from '../../../assets/forms/icon-step-done.svg';
import { Icon } from '../Icon/Icon.jsx';
import styles from './ProgressSteps.module.css';

const STATE_CLASS = { done: styles.done, current: styles.current, upcoming: styles.upcoming };

/**
 * Figma "Progress / Steps": the steps of a long form (student registration), in a numbered list.
 * - steps: the names of the steps, always visible. current: the number (1 to steps.length) of the
 *   step on screen; it has aria-current="step". Earlier steps show a check, later ones an outlined
 *   number. The list counts for screen readers ("2 of 5").
 * - label: the accessible name of the list. doneLabel: read after the name of a finished step (the
 *   check is only a picture). Both are the page's words; there is no default.
 * - role="list" is written out: Safari with VoiceOver drops the list role of a list that CSS shows
 *   without bullets.
 * - On a narrow screen (under 640 px) the steps stand one above the other, so every name stays
 *   visible.
 */
export function ProgressSteps({ steps, current, label, doneLabel, className }) {
  return (
    <ol
      role="list"
      aria-label={label}
      className={[styles.steps, className].filter(Boolean).join(' ')}
    >
      {steps.map((name, index) => {
        const number = index + 1;
        const state = number < current ? 'done' : number === current ? 'current' : 'upcoming';
        return (
          <li
            key={name}
            className={[styles.step, STATE_CLASS[state]].join(' ')}
            aria-current={state === 'current' ? 'step' : undefined}
          >
            <span className={styles.marker} aria-hidden="true">
              {state === 'done' ? <Icon src={stepDoneIcon} className={styles.check} /> : number}
            </span>
            <span className={styles.name}>
              {name}
              {state === 'done' && doneLabel && (
                <span className="visually-hidden"> {doneLabel}</span>
              )}
            </span>
            {number < steps.length && (
              <span
                className={[styles.connector, number < current && styles.connectorDone]
                  .filter(Boolean)
                  .join(' ')}
                aria-hidden="true"
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}
