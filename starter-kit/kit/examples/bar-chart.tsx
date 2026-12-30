import { BarChart, Card, CardContent, CardHeader, CardTitle, Grid } from '@kit';

const months = [
  { month: 'Jan', approved: 31, declined: 6 },
  { month: 'Feb', approved: 28, declined: 9 },
  { month: 'Mar', approved: 44, declined: 7 },
  { month: 'Apr', approved: 39, declined: 11 },
  { month: 'May', approved: 52, declined: 8 },
  { month: 'Jun', approved: 47, declined: 5 },
];
const series = [
  { key: 'approved', label: 'Approved' },
  { key: 'declined', label: 'Declined' },
];

export default function Example() {
  return (
    <Grid minColumn="20rem">
      <Card>
        <CardHeader>
          <CardTitle>Decisions by month</CardTitle>
        </CardHeader>
        <CardContent>
          <BarChart label="Decisions by month" data={months} x="month" series={series} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>All decisions, stacked</CardTitle>
        </CardHeader>
        <CardContent>
          <BarChart
            label="All decisions by month"
            data={months}
            x="month"
            series={series}
            stacked
          />
        </CardContent>
      </Card>
    </Grid>
  );
}
