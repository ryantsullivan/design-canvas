import { Card, CardContent, CardHeader, CardTitle, SegmentedBar } from '@kit';

export default function Example() {
  return (
    <Card style={{ maxWidth: 520 }}>
      <CardHeader>
        <CardTitle>Where the budget goes</CardTitle>
      </CardHeader>
      <CardContent>
        <SegmentedBar
          label="Budget by type"
          parts={[
            { label: 'Equipment', value: 46 },
            { label: 'Travel', value: 28 },
            { label: 'Training', value: 17 },
            { label: 'Other', value: 9 },
          ]}
        />
      </CardContent>
    </Card>
  );
}
