import { Card, Item, ItemContent, ItemGroup, ItemTitle, ScrollArea } from '@kit';

const cities = ['Accra', 'Bergen', 'Cusco', 'Dakar', 'Essen', 'Fez', 'Galway', 'Hobart'];

export default function Example() {
  return (
    <Card style={{ width: 260, paddingBlock: 0 }}>
      <ScrollArea style={{ height: 180 }}>
        <ItemGroup>
          {cities.map((city) => (
            <Item key={city}>
              <ItemContent>
                <ItemTitle>{city}</ItemTitle>
              </ItemContent>
            </Item>
          ))}
        </ItemGroup>
      </ScrollArea>
    </Card>
  );
}
