import {
  Avatar,
  Badge,
  Card,
  Icon,
  IconButton,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from '@kit';

export default function Example() {
  return (
    <Card style={{ paddingBlock: 0, gap: 0, overflow: 'hidden', maxWidth: 520 }}>
      <ItemGroup>
        <Item selected>
          <ItemMedia>
            <Avatar name="Jonas Berg" />
          </ItemMedia>
          <ItemContent>
            <ItemTitle>New laptop for Sam</ItemTitle>
            <ItemDescription>Jonas Berg, 3 days ago</ItemDescription>
          </ItemContent>
          <ItemActions>
            <Badge>Equipment</Badge>
          </ItemActions>
        </Item>
        <Item interactive>
          <ItemMedia>
            <Icon name="file-text" size="lg" />
          </ItemMedia>
          <ItemContent>
            <ItemTitle>Conference in May</ItemTitle>
            <ItemDescription>Two tickets and travel</ItemDescription>
          </ItemContent>
          <ItemActions>
            <IconButton icon="ellipsis" label="More" size="sm" />
          </ItemActions>
        </Item>
      </ItemGroup>
    </Card>
  );
}
