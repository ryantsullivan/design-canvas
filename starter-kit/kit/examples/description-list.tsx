import { Badge, DescriptionItem, DescriptionList, DescriptionTerm, DescriptionValue } from '@kit';

export default function Example() {
  return (
    <DescriptionList style={{ maxWidth: 420 }}>
      <DescriptionItem>
        <DescriptionTerm>Asked by</DescriptionTerm>
        <DescriptionValue>Jonas Berg</DescriptionValue>
      </DescriptionItem>
      <DescriptionItem>
        <DescriptionTerm>Cost</DescriptionTerm>
        <DescriptionValue>$1,840.00</DescriptionValue>
      </DescriptionItem>
      <DescriptionItem>
        <DescriptionTerm>State</DescriptionTerm>
        <DescriptionValue>
          <Badge tone="warning">Waiting for finance</Badge>
        </DescriptionValue>
      </DescriptionItem>
    </DescriptionList>
  );
}
