import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@kit';

export default function Example() {
  return (
    <Select defaultValue="lisbon" defaultOpen>
      <SelectTrigger aria-label="Office" style={{ width: 240 }}>
        <SelectValue placeholder="Choose an office" />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          <SelectLabel>Europe</SelectLabel>
          <SelectItem value="lisbon">Lisbon</SelectItem>
          <SelectItem value="oslo">Oslo</SelectItem>
        </SelectGroup>
        <SelectSeparator />
        <SelectGroup>
          <SelectLabel>Elsewhere</SelectLabel>
          <SelectItem value="nairobi">Nairobi</SelectItem>
          <SelectItem value="quito" disabled>
            Quito
          </SelectItem>
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
