import { Icon, Row, Toggle, ToggleGroup, ToggleGroupItem } from '@kit';

export default function Example() {
  return (
    <Row wrap gap={4}>
      <Toggle aria-label="Bold" defaultPressed>
        <Icon name="bold" />
      </Toggle>
      <Toggle aria-label="Italic">
        <Icon name="italic" />
      </Toggle>
      <ToggleGroup type="single" defaultValue="list" aria-label="View">
        <ToggleGroupItem value="list">
          <Icon name="list" />
          List
        </ToggleGroupItem>
        <ToggleGroupItem value="board">
          <Icon name="kanban" />
          Board
        </ToggleGroupItem>
      </ToggleGroup>
    </Row>
  );
}
