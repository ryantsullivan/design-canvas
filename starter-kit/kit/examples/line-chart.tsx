import { Card, CardContent, CardHeader, CardTitle, Grid, LineChart } from '@kit';

const weeks = [
  { week: 'W1', spent: 8200, planned: 9000 },
  { week: 'W2', spent: 12400, planned: 14000 },
  { week: 'W3', spent: 21800, planned: 20000 },
  { week: 'W4', spent: 26900, planned: 27000 },
  { week: 'W5', spent: 38400, planned: 34000 },
];

export default function Example() {
  return (
    <Grid minColumn="20rem">
      <Card>
        <CardHeader>
          <CardTitle>Spent so far</CardTitle>
        </CardHeader>
        <CardContent>
          <LineChart
            area
            label="Spent so far, by week"
            format="usd"
            data={weeks}
            x="week"
            series={[{ key: 'spent', label: 'Spent' }]}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Spent against the plan</CardTitle>
        </CardHeader>
        <CardContent>
          <LineChart
            label="Spent against the plan, by week"
            format="usd"
            data={weeks}
            x="week"
            series={[
              { key: 'spent', label: 'Spent' },
              { key: 'planned', label: 'Planned' },
            ]}
          />
        </CardContent>
      </Card>
    </Grid>
  );
}
