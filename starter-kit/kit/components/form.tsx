import {
  createContext,
  use,
  useCallback,
  useId,
  useLayoutEffect,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import {
  Checkbox as RCheckbox,
  Label as RLabel,
  RadioGroup as RRadioGroup,
  Slider as RSlider,
  Switch as RSwitch,
} from 'radix-ui';
import { Icon } from './icon';
import { cx, part, useDirection } from './lib';

interface FieldState {
  id: string;
  /** The id of the first control on the page, which may bring its own. */
  control: string;
  /** Adds a control, and returns what removes it. */
  register: (id: string) => () => void;
  invalid: boolean;
  disabled: boolean;
}
const FieldContext = createContext<FieldState | null>(null);

/**
 * What a control inside a Field takes from it: the id its label points at, the help and error text
 * that describe it, and whether it is invalid or disabled. Props on the control itself win.
 */
export function useField(own: {
  id?: string;
  disabled?: boolean;
  'aria-invalid'?: unknown;
}): Pick<ComponentProps<'button'>, 'id' | 'disabled' | 'aria-describedby' | 'aria-invalid'> {
  const field = use(FieldContext);
  const register = field?.register;
  const id = own.id ?? field?.id;
  useLayoutEffect(() => (id ? register?.(id) : undefined), [id, register]);
  if (!field) return {};
  return {
    id,
    'aria-describedby': `${field.id}-help ${field.id}-error`,
    ...(field.invalid && own['aria-invalid'] === undefined
      ? { 'aria-invalid': true as const }
      : {}),
    ...(field.disabled && own.disabled === undefined ? { disabled: true } : {}),
  };
}

/** The id of the Field's label, for controls an HTML label cannot name, such as a group. */
export function useFieldLabel(): string | undefined {
  const field = use(FieldContext);
  return field ? `${field.id}-label` : undefined;
}

export interface FieldProps extends ComponentProps<'div'> {
  /** Vertical puts the label above; horizontal puts it beside, as for a Checkbox or Switch. @default "vertical" */
  orientation?: 'vertical' | 'horizontal';
  /** Marks the control as wrong. Say why in a FieldError. @default false */
  invalid?: boolean;
  /** @default false */
  disabled?: boolean;
}

/** One control with its label, help and error. It connects them for screen readers. */
export function Field({
  orientation = 'vertical',
  invalid = false,
  disabled = false,
  className,
  ...rest
}: FieldProps) {
  const id = useId();
  const [controls, setControls] = useState<{ id: string }[]>([]);
  const register = useCallback((control: string) => {
    const entry = { id: control };
    setControls((all) =>
      [...all, entry].sort((a, b) => {
        const [one, two] = [document.getElementById(a.id), document.getElementById(b.id)];
        const after = one && two && one.compareDocumentPosition(two);
        return after ? (after & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1) : 0;
      }),
    );
    return () => setControls((all) => all.filter((c) => c !== entry));
  }, []);
  const control = controls[0]?.id ?? id;
  return (
    <FieldContext value={{ id, control, register, invalid, disabled }}>
      <div
        className={cx('k-field', `k-field-${orientation}`, className)}
        data-invalid={invalid || undefined}
        data-disabled={disabled || undefined}
        {...rest}
      />
    </FieldContext>
  );
}

export interface FieldLabelProps extends ComponentProps<'label'> {
  /** Adds "Optional" after the label. @default false */
  optional?: boolean;
}

/** The label of a Field. */
export function FieldLabel({ optional, className, children, ...rest }: FieldLabelProps) {
  const field = use(FieldContext);
  return (
    <RLabel.Root
      id={field ? `${field.id}-label` : undefined}
      className={cx('k-label', className)}
      htmlFor={field?.control}
      {...rest}
    >
      {children}
      {optional && <span className="k-label-optional"> Optional</span>}
    </RLabel.Root>
  );
}

/** Help below a control. */
export function FieldDescription({ className, ...rest }: ComponentProps<'p'>) {
  const field = use(FieldContext);
  return (
    <p
      id={field ? `${field.id}-help` : undefined}
      className={cx('k-field-help', className)}
      {...rest}
    />
  );
}

/** What is wrong and how to fix it, below the control. Shown while the Field is invalid. */
export function FieldError({ className, children, ...rest }: ComponentProps<'p'>) {
  const field = use(FieldContext);
  if (field && !field.invalid) return null;
  return (
    <p
      id={field ? `${field.id}-error` : undefined}
      className={cx('k-field-error', className)}
      {...rest}
    >
      <Icon name="circle-alert" size="sm" />
      <span>{children}</span>
    </p>
  );
}

/** The label and help beside a Checkbox or Switch in a horizontal Field. */
export const FieldContent = part('div', 'k-field-content');

/** Several fields that belong together, under one FieldLegend. */
export function FieldSet({ className, ...rest }: ComponentProps<'fieldset'>) {
  return <fieldset className={cx('k-fieldset', className)} {...rest} />;
}
/** The title of a FieldSet. */
export function FieldLegend({ className, ...rest }: ComponentProps<'legend'>) {
  return <legend className={cx('k-legend', className)} {...rest} />;
}

/** A label on its own, for a control outside a Field. */
export function Label({ className, ...rest }: ComponentProps<'label'>) {
  return <RLabel.Root className={cx('k-label', className)} {...rest} />;
}

export interface InputProps extends Omit<ComponentProps<'input'>, 'size'> {
  /** @default "md" @token control */
  size?: 'sm' | 'md' | 'lg';
}

/** One line of text. */
export function Input({ size = 'md', className, type = 'text', ...rest }: InputProps) {
  return (
    <input
      type={type}
      className={cx('k-input', `k-control-${size}`, className)}
      {...useField(rest)}
      {...rest}
    />
  );
}

/** Several lines of text. */
export function Textarea({ className, rows = 3, ...rest }: ComponentProps<'textarea'>) {
  return (
    <textarea
      rows={rows}
      className={cx('k-input', 'k-textarea', className)}
      {...useField(rest)}
      {...rest}
    />
  );
}

/** An Input with an icon, a unit or a button inside its edge. */
export const InputGroup = part('div', 'k-input-group');
/** What sits beside the Input in an InputGroup. */
export const InputGroupAddon = part('span', 'k-input-addon');

/** A choice that is on, off or partly on. */
export function Checkbox({ className, ...rest }: ComponentProps<typeof RCheckbox.Root>) {
  return (
    <RCheckbox.Root className={cx('k-checkbox', className)} {...useField(rest)} {...rest}>
      <RCheckbox.Indicator className="k-checkbox-mark">
        <Icon name="check" className="k-mark-check" />
        <Icon name="minus" className="k-mark-minus" />
      </RCheckbox.Indicator>
    </RCheckbox.Root>
  );
}

/** A list where one choice is picked. */
export function RadioGroup({ className, ...rest }: ComponentProps<typeof RRadioGroup.Root>) {
  const labelledBy = useFieldLabel();
  const field = useField(rest);
  const [dir, mark] = useDirection(rest.dir);
  return (
    <>
      {mark}
      <RRadioGroup.Root
        className={cx('k-radio-group', className)}
        aria-labelledby={labelledBy}
        {...field}
        {...rest}
        dir={dir}
      />
    </>
  );
}

export interface RadioGroupItemProps extends Omit<ComponentProps<'label'>, 'onChange'> {
  /** What the group's value becomes when this is picked. */
  value: string;
  /** @default false */
  disabled?: boolean;
  /** Draws a border around the choice, for a few choices with more to say. @default false */
  card?: boolean;
}

/** One choice in a RadioGroup, with its label as children. */
export function RadioGroupItem({
  value,
  disabled,
  card,
  className,
  children,
  ...rest
}: RadioGroupItemProps) {
  return (
    <label className={cx('k-radio-row', card && 'k-radio-card', className)} {...rest}>
      <RRadioGroup.Item value={value} disabled={disabled} className="k-radio">
        <RRadioGroup.Indicator className="k-radio-mark" />
      </RRadioGroup.Item>
      <span className="k-radio-text">{children}</span>
    </label>
  );
}

/** Turns a setting on or off at once, with no Save. */
export function Switch({ className, ...rest }: ComponentProps<typeof RSwitch.Root>) {
  return (
    <RSwitch.Root className={cx('k-switch', className)} {...useField(rest)} {...rest}>
      <RSwitch.Thumb className="k-switch-thumb" />
    </RSwitch.Root>
  );
}

export interface SliderProps extends ComponentProps<typeof RSlider.Root> {
  /** What the slider sets, for screen readers. With two thumbs it is used for both. */
  label?: string;
}

/** Picks a number, or a range when given two values, by dragging. */
export function Slider({ className, label, ...rest }: SliderProps) {
  const labelledBy = useFieldLabel();
  const thumbs = (rest.value ?? rest.defaultValue ?? [0]).length;
  const { id, disabled, ...described } = useField(rest);
  const [dir, mark] = useDirection(rest.dir);
  return (
    <>
      {mark}
      <RSlider.Root
        id={id}
        disabled={disabled}
        className={cx('k-slider', className)}
        {...rest}
        dir={dir}
      >
        <RSlider.Track className="k-slider-track">
          <RSlider.Range className="k-slider-range" />
        </RSlider.Track>
        {Array.from({ length: thumbs }, (_, i) => (
          <RSlider.Thumb
            key={i}
            className="k-slider-thumb"
            {...described}
            aria-labelledby={label ? undefined : labelledBy}
            aria-label={
              label && thumbs > 1
                ? `${label}, ${i === 0 ? 'from' : 'to'}`
                : (label ?? (labelledBy ? undefined : 'Value'))
            }
          />
        ))}
      </RSlider.Root>
    </>
  );
}

export interface CodeInputProps extends Omit<ComponentProps<'div'>, 'defaultValue' | 'onChange'> {
  /** How many digits. @default 6 */
  length?: number;
  /** The digits already filled in. */
  defaultValue?: string;
  /** What the code is for, for screen readers. A FieldLabel does the same. */
  label?: string;
  /** @default false */
  disabled?: boolean;
  onValueChange?: (value: string) => void;
}

/** A one-time code, one box per digit. Paste and autofill work. */
export function CodeInput({
  length = 6,
  defaultValue = '',
  label,
  disabled,
  onValueChange,
  className,
  ...rest
}: CodeInputProps) {
  const [value, setValue] = useState(defaultValue.slice(0, length));
  const field = useField({ disabled });
  const labelledBy = useFieldLabel();
  const change = (next: string) => {
    setValue(next);
    onValueChange?.(next);
  };
  return (
    <div className={cx('k-code-input', className)} {...rest}>
      <input
        disabled={disabled}
        {...field}
        // The label of the Field names it when there is one; without one, this does.
        aria-label={label ?? 'Code'}
        aria-labelledby={label ? undefined : labelledBy}
        inputMode="numeric"
        autoComplete="one-time-code"
        value={value}
        onChange={(e) => {
          const next = e.target.value.replace(/\D/g, '');
          // One more digit in a full code is refused, wherever the caret is.
          if (next.length > length && value.length === length) return;
          change(next.slice(0, length));
        }}
        onPaste={(e) => {
          const digits = e.clipboardData.getData('text').replace(/\D/g, '');
          e.preventDefault();
          if (!digits) return;
          // A whole code replaces what is there; a part of one goes in at the caret.
          const { selectionStart, selectionEnd } = e.currentTarget;
          const from = value.slice(0, selectionStart ?? value.length);
          const to = value.slice(selectionEnd ?? value.length);
          change((digits.length >= length ? digits : from + digits + to).slice(0, length));
        }}
      />
      {Array.from({ length }, (_, i) => (
        <span
          key={i}
          aria-hidden="true"
          data-next={i === Math.min(value.length, length - 1) || undefined}
        >
          {value[i] ?? ''}
        </span>
      ))}
    </div>
  );
}

export interface DropzoneProps extends Omit<ComponentProps<'label'>, 'title'> {
  /** @default "Drop files here or choose from your computer" */
  title?: ReactNode;
  /** Which files, such as "PDF or PNG, up to 10 MB". */
  hint?: ReactNode;
  /** The file types it takes, such as ".pdf,image/*". */
  accept?: string;
  /** @default false */
  multiple?: boolean;
  onFiles?: (files: File[]) => void;
}

function accepts(file: File, accept?: string): boolean {
  if (!accept) return true;
  return accept
    .toLowerCase()
    .split(',')
    .map((a) => a.trim())
    .some((a) =>
      a === '*' || a === '*/*'
        ? true
        : a.startsWith('.')
          ? file.name.toLowerCase().endsWith(a)
          : a.endsWith('/*')
            ? file.type.startsWith(a.slice(0, -1))
            : file.type === a,
    );
}

/** A place to drop files, or press to choose them. */
export function Dropzone({
  title = 'Drop files here or choose from your computer',
  hint,
  accept,
  multiple,
  onFiles,
  className,
  ...rest
}: DropzoneProps) {
  const [over, setOver] = useState(false);
  const give = (list: FileList | null) => {
    // The picker follows accept and multiple by itself; a drop does not.
    const files = [...(list ?? [])].filter((f) => accepts(f, accept));
    if (files.length) onFiles?.(multiple ? files : files.slice(0, 1));
  };
  return (
    <label
      className={cx('k-dropzone', className)}
      data-over={over || undefined}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        give(e.dataTransfer.files);
      }}
      {...rest}
    >
      <input
        type="file"
        accept={accept}
        multiple={multiple}
        onChange={(e) => give(e.target.files)}
      />
      <Icon name="upload" size="lg" />
      <span className="k-dropzone-title">{title}</span>
      {hint && <span className="k-field-help">{hint}</span>}
    </label>
  );
}
