import { Calendar, Card, CardContent, Row } from '@kit';

export default function Example() {
  const month = new Date(2030, 4, 1);
  return (
    <Row gap={5} align="start" wrap>
      <Card>
        <CardContent>
          <Calendar mode="single" defaultMonth={month} selected={new Date(2030, 4, 14)} />
        </CardContent>
      </Card>
      <Card>
        <CardContent>
          <Calendar
            mode="range"
            defaultMonth={month}
            selected={{ from: new Date(2030, 4, 7), to: new Date(2030, 4, 16) }}
          />
        </CardContent>
      </Card>
    </Row>
  );
}
