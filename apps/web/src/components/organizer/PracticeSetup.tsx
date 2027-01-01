import { useState, type ReactNode } from 'react';
import {
  CURRENCY_SYMBOL,
  DISPLAY_CURRENCIES,
  formatMinor,
  parseMinor,
  requiredBaseFromEntered,
  type DisplayCurrency,
} from '@keo/shared';
import {
  AMOUNT_SUGGESTIONS,
  ASSET,
  ORGANIZER,
  formatDeadline,
  parseLocalDeadline,
  practiceRate,
  settle,
  validateStep,
  type DraftInput,
  type Economics,
  type Errors,
  type StepNumber,
} from '../../lib/draft';
import { RadioCards } from '../ui/Choice';
import { TextField } from '../ui/Field';
import { Disclosure } from '../ui/Keo';
import { CoverArt } from './CoverArt';

export function PracticeAmounts({
  input,
  errors,
  update,
  changeCurrency,
  switchPrompt,
}: {
  input: DraftInput;
  errors: Errors;
  update: (patch: Partial<DraftInput>) => void;
  changeCurrency: (to: DisplayCurrency) => void;
  switchPrompt: ReactNode;
}) {
  const { currency, type, amount, goal } = input;
  // Before the headcount is known only the per-person figure is meaningful.
  const minor =
    type !== 'flexible' && !validateStep(2, input, 0).amount ? parseMinor(amount) : null;
  const [hasGoal] = useState(Boolean(goal.trim()));
  const select = (
    <select
      className="k-input"
      aria-label="Currency"
      name="currency"
      value={currency}
      onChange={(e) => changeCurrency(e.target.value as DisplayCurrency)}
    >
      {DISPLAY_CURRENCIES.map((c) => (
        <option key={c} value={c}>
          {CURRENCY_SYMBOL[c]} {c}
        </option>
      ))}
    </select>
  );
  return (
    <div className="k-stack">
      <RadioCards
        legend="What people are asked for"
        hideLegend
        name="type"
        value={type}
        onChange={(value) => update({ type: value })}
        options={[
          {
            value: 'minimum',
            label: 'A minimum',
            description: 'Everyone gives at least this much. More is welcome.',
          },
          {
            value: 'fixed',
            label: 'The same for everyone',
            description: 'Each person is asked for the same amount.',
          },
          { value: 'flexible', label: 'Any amount', description: 'Everyone chooses what to give.' },
        ]}
      />
      {type !== 'flexible' ? (
        <div className="k-field">
          <label htmlFor="setup-amount" className="k-field__label">
            {type === 'fixed' ? 'Amount for each person' : 'The least each person gives'}
          </label>
          <div className="k-setup-sum">
            {select}
            <input
              id="setup-amount"
              className="k-input k-num"
              inputMode="decimal"
              autoComplete="off"
              name="amount"
              value={amount}
              onChange={(e) => update({ amount: e.target.value })}
              aria-required="true"
              aria-invalid={!!errors.amount}
              aria-describedby="setup-conversion"
            />
          </div>
          <p
            id="setup-conversion"
            aria-live="polite"
            className={errors.amount ? 'k-field__error' : 'k-small k-muted'}
          >
            {errors.amount ??
              (minor === null
                ? 'Keo counts in test USDC.'
                : 'Keo counts this as ' +
                  settle(requiredBaseFromEntered(minor, practiceRate(currency), ASSET.decimals)) +
                  '.')}{' '}
            Local values use a practice rate.
          </p>
          <div className="k-chips" role="group" aria-label="Common amounts">
            {AMOUNT_SUGGESTIONS[currency].map((v) => (
              <button
                key={v}
                type="button"
                className="k-chip"
                aria-pressed={minor === parseMinor(v)}
                onClick={() => update({ amount: v })}
              >
                {formatMinor(parseMinor(v), currency)}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <p className="k-setup-note">
          The smallest payment is 0.01 test USDC. Nobody owes a set amount.
        </p>
      )}
      {type !== 'fixed' && (
        <Disclosure summary="Add a goal (optional)" defaultOpen={hasGoal || !!errors.goal}>
          {type === 'flexible' && select}
          <TextField
            name="goal"
            label={'Goal for the whole group (' + currency + ')'}
            inputMode="decimal"
            autoComplete="off"
            required={false}
            value={goal}
            onChange={(e) => update({ goal: e.target.value })}
            error={errors.goal}
            hint="For information only. The money can be sent whether or not you reach it."
          />
        </Disclosure>
      )}
      {switchPrompt}
    </div>
  );
}

export function PracticeReview({
  input,
  eco,
  source,
  edit,
}: {
  input: DraftInput;
  source: ReactNode;
  eco: Omit<Economics, 'rate'> | null;
  edit: (step: StepNumber) => void;
}) {
  const deadline = parseLocalDeadline(input.deadlineLocal, input.timeZone);
  const self = input.recipientKind === 'self';
  const line = (step: StepNumber, title: string, value: ReactNode, detail?: ReactNode) => (
    <div>
      <dt>{title}</dt>
      <dd>
        {step === 1 && <CoverArt data={input} />}
        <strong>{value}</strong>
        {detail && <small>{detail}</small>}
      </dd>
      <dd className="k-setup-change">
        <button
          type="button"
          onClick={() => edit(step)}
          aria-label={'Change ' + title.toLowerCase()}
        >
          Change
        </button>
      </dd>
    </div>
  );
  const asked =
    eco?.enteredMinor != null && eco.amountBase != null ? (
      <>
        {input.type === 'minimum' ? 'At least ' : ''}
        {formatMinor(eco.enteredMinor, input.currency)} each
      </>
    ) : input.type === 'flexible' ? (
      'Everyone chooses'
    ) : (
      'Check your amount'
    );
  return (
    <>
      <dl className="k-lastlook k-setup-checks">
        {line(1, 'Collection', input.title.trim(), input.description.trim())}
        {line(
          3,
          'Recipient',
          self ? 'You, ' + ORGANIZER : input.recipientName.trim(),
          self
            ? 'Accept as recipient before opening.'
            : 'They must accept before you can open the collection.',
        )}
        {line(
          2,
          'Contribution amount',
          asked,
          eco?.amountBase != null && (
            <>
              Exactly {settle(eco.amountBase)} per person
              {input.type === 'minimum' ? ' at the minimum' : ''}. Local amounts are estimates.
            </>
          ),
        )}
        {eco?.goalMinor != null &&
          eco.goalBase != null &&
          line(
            2,
            'Goal',
            formatMinor(eco.goalMinor, input.currency),
            settle(eco.goalBase) + ' for information only.',
          )}
        {line(
          3,
          'Closing date',
          deadline === null ? 'Choose a closing date' : formatDeadline(deadline, input.timeZone),
        )}
        {line(
          3,
          'Expected contributors',
          input.expectedMembers.trim() + (eco?.members === 1 ? ' person' : ' people'),
          eco?.expectedTotalMinor != null && eco.baselineBase != null && (
            <>
              {input.type === 'minimum' ? 'At the minimum' : 'Expected total'} ·{' '}
              {formatMinor(eco.expectedTotalMinor, input.currency)} ({settle(eco.baselineBase)})
            </>
          ),
        )}
      </dl>
      {source && (eco?.amountBase != null || eco?.goalBase != null) && (
        <Disclosure summary="How the estimate works">
          <p>
            {source}. Keo fixes the test USDC amount when you lock the terms. Required amounts round
            up to the nearest 0.0000001 test USDC. No money is exchanged.
          </p>
        </Disclosure>
      )}
    </>
  );
}
