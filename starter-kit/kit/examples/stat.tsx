import { Card, CardContent, Grid, Sparkline, Stat } from '@kit';

export default function Example() {
  return (
    <Grid columns={3}>
      <Card>
        <CardContent>
          <Stat
            label="Waiting"
            value="24"
            delta="6 fewer than last week"
            trend="down"
            tone="success"
          >
            <Sparkline
              label="Waiting requests over eight weeks, falling"
              values={[41, 44, 38, 35, 36, 30, 30, 24]}
            />
          </Stat>
        </CardContent>
      </Card>
      <Card>
        <CardContent>
          <Stat
            label="Time to decide"
            value="1.8 days"
            delta="0.4 days slower"
            trend="up"
            tone="danger"
          />
        </CardContent>
      </Card>
      <Card>
        <CardContent>
          <Stat label="Approved this month" value="$48,200" delta="Same as May" trend="flat" />
        </CardContent>
      </Card>
    </Grid>
  );
}
