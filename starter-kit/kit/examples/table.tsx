import {
  Badge,
  Card,
  Checkbox,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@kit';

export default function Example() {
  return (
    <Card style={{ paddingBlock: 0 }}>
      <Table label="Requests in May">
        <TableHeader>
          <TableRow>
            <TableHead style={{ width: 48 }}>
              <Checkbox aria-label="Select all" defaultChecked="indeterminate" />
            </TableHead>
            <TableHead>Request</TableHead>
            <TableHead>State</TableHead>
            <TableHead numeric sorted="descending">
              Cost
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow selected>
            <TableCell>
              <Checkbox aria-label="Select New laptop for Sam" defaultChecked />
            </TableCell>
            <TableCell>New laptop for Sam</TableCell>
            <TableCell>
              <Badge tone="warning">Waiting</Badge>
            </TableCell>
            <TableCell numeric>$1,840.00</TableCell>
          </TableRow>
          <TableRow>
            <TableCell>
              <Checkbox aria-label="Select Conference in May" />
            </TableCell>
            <TableCell>Conference in May</TableCell>
            <TableCell>
              <Badge tone="success">Approved</Badge>
            </TableCell>
            <TableCell numeric>$960.50</TableCell>
          </TableRow>
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell />
            <TableCell>Total</TableCell>
            <TableCell />
            <TableCell numeric>$2,800.50</TableCell>
          </TableRow>
        </TableFooter>
        <TableCaption style={{ paddingBottom: 'var(--space-3)' }}>Costs include tax.</TableCaption>
      </Table>
    </Card>
  );
}
