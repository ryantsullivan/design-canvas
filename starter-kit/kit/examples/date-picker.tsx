import { DatePicker } from '@kit';

export default function Example() {
  return (
    <DatePicker
      aria-label="Needed by"
      defaultValue={new Date(2030, 4, 14)}
      defaultOpen
      style={{ width: 220 }}
    />
  );
}
