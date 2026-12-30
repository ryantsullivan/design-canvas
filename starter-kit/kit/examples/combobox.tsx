import { Combobox } from '@kit';

const people = [
  { value: 'amara', label: 'Amara Diallo' },
  { value: 'jonas', label: 'Jonas Berg' },
  { value: 'mei', label: 'Mei Tanaka' },
  { value: 'sofia', label: 'Sofia Marques' },
];

export default function Example() {
  return (
    <Combobox
      aria-label="Approver"
      options={people}
      defaultValue="mei"
      searchPlaceholder="Search people"
      defaultOpen
      style={{ width: 260 }}
    />
  );
}
